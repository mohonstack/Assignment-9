/**
 * Payments controller — Stripe Checkout (TEST mode only), server-side payment
 * verification, signed webhook handling, and read side (receipts / earnings /
 * revenue).
 *
 * Security rules (never trust the client):
 *   - `finalAmount`, `customerEmail`, `technicianEmail` are read from MongoDB,
 *     never accepted from request input.
 *   - Only `status === "completed"` and `paymentStatus === "unpaid"` bookings
 *     may create a checkout session.
 *   - A booking is NEVER marked `paid` until Stripe confirms payment either via
 *     `stripe.checkout.sessions.retrieve` (verify endpoint) or a signed Stripe
 *     webhook event (`stripe.webhooks.constructEvent`).
 *   - Both verify and webhook share the same idempotent `recordVerifiedPayment`
 *     helper backed by unique MongoDB indexes on `stripeSessionId` and
 *     `bookingId`, so duplicate payments can never be stored.
 */
import { ObjectId } from "mongodb";
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
import {
  getClientBaseUrl,
  getStripe,
  getStripeCurrency,
} from "../config/stripe.js";
import { parsePagination } from "../middleware/validate.js";

/**
 * GET /api/payments?scope=customer|technician|admin
 * Customer sees their receipts, technician their earnings, admin everything.
 * The revenue total is computed over EVERY matching payment, not just the
 * current page, so dashboard totals stay correct while paginating.
 */
export async function listPayments(req, res) {
  const { scope = "customer" } = req.query;
  const { payments } = collections();

  let filter = {};
  if (scope === "admin") {
    if (req.user.role !== "admin") throw new ApiError(403, "Admins only.");
    filter = {};
  } else if (scope === "technician") {
    if (req.user.role !== "technician" && req.user.role !== "admin") {
      throw new ApiError(403, "Only technicians can view earnings.");
    }
    filter = { technicianEmail: req.user.email };
  } else {
    filter = { customerEmail: req.user.email };
  }

  const { page, limit, skip } = parsePagination(req.query);

  const [items, total, totals] = await Promise.all([
    payments
      .find(filter)
      .sort({ paidAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    payments.countDocuments(filter),
    payments
      .aggregate([
        { $match: filter },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
  ]);

  const revenue = Math.round((totals[0]?.total || 0) * 100) / 100;

  res.json({
    success: true,
    payments: items,
    // `count` is kept for the existing admin/earnings UI and equals the total.
    count: total,
    total,
    page,
    pages: Math.ceil(total / limit),
    revenue,
  });
}

/**
 * Idempotent helper shared by POST /api/payments/verify and the Stripe
 * webhook. Validates payment state, booking ownership, status, amount and
 * currency against MongoDB before saving exactly one payment document and
 * marking the booking `paid`.
 */
export async function recordVerifiedPayment(session) {
  if (!session || typeof session.id !== "string" || !session.id.startsWith("cs_test_")) {
    throw new ApiError(400, "Only Stripe TEST mode checkout sessions are accepted.");
  }
  if (session.livemode === true) {
    throw new ApiError(400, "Live mode Stripe sessions are not accepted.");
  }
  if (session.payment_status !== "paid") {
    throw new ApiError(
      409,
      `Payment has not been completed yet (status: ${session.payment_status || "unknown"}).`,
    );
  }

  const bookingId = session.metadata?.bookingId;
  const metaCustomerEmail = session.metadata?.customerEmail;
  if (!bookingId || !ObjectId.isValid(bookingId)) {
    throw new ApiError(400, "Checkout session is missing a valid bookingId metadata field.");
  }

  const { bookings, payments } = collections();
  const bookingObjectId = new ObjectId(bookingId);
  const booking = await bookings.findOne({ _id: bookingObjectId });
  if (!booking) throw new ApiError(404, "Booking not found.");

  // Ownership check: metadata email must match the booking's customer email.
  if (metaCustomerEmail && metaCustomerEmail !== booking.customerEmail) {
    throw new ApiError(403, "Checkout session does not belong to this booking's customer.");
  }

  // Must be a completed booking with a positive final amount.
  if (booking.status !== "completed") {
    throw new ApiError(
      409,
      `Only completed bookings can be paid (this booking is ${booking.status}).`,
    );
  }
  if (
    typeof booking.finalAmount !== "number" ||
    !Number.isFinite(booking.finalAmount) ||
    booking.finalAmount <= 0
  ) {
    throw new ApiError(409, "Booking does not have a valid final amount.");
  }

  // Validate billed amount and currency against MongoDB (never trust client).
  const expectedAmount = Math.round(booking.finalAmount * 100) / 100;
  const expectedCents = Math.round(expectedAmount * 100);
  const expectedCurrency = getStripeCurrency();

  if (session.amount_total !== expectedCents) {
    throw new ApiError(
      409,
      "Verified payment amount does not match the booking final amount.",
    );
  }
  if ((session.currency || "").toLowerCase() !== expectedCurrency) {
    throw new ApiError(
      409,
      `Verified payment currency does not match expected currency (${expectedCurrency.toUpperCase()}).`,
    );
  }

  const bookingIdStr = String(booking._id);

  // Fast-path idempotency check (handles webhook + verify firing in any order).
  const existing = await payments.findOne({
    $or: [{ stripeSessionId: session.id }, { bookingId: bookingIdStr }],
  });
  if (existing) {
    const updatedBooking =
      booking.paymentStatus === "paid"
        ? booking
        : await bookings.findOneAndUpdate(
            { _id: bookingObjectId, status: "completed", paymentStatus: { $ne: "paid" } },
            { $set: { paymentStatus: "paid", updatedAt: new Date() } },
            { returnDocument: "after" },
          );
    return {
      payment: existing,
      booking: updatedBooking || booking,
      alreadyProcessed: true,
    };
  }

  const transactionId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id || session.id;

  const now = new Date();
  const paymentDoc = {
    bookingId: bookingIdStr,
    serviceId: booking.serviceId,
    serviceTitle: booking.serviceTitle,
    stripeSessionId: session.id,
    transactionId,
    amount: expectedAmount,
    currency: expectedCurrency,
    customer: {
      name: booking.customerName || "",
      email: booking.customerEmail,
    },
    technician: {
      name: booking.technicianName || "",
      email: booking.technicianEmail,
    },
    // Flat email fields preserve compatibility with existing indexes & queries.
    customerEmail: booking.customerEmail,
    technicianEmail: booking.technicianEmail,
    paidAt: now,
    createdAt: now,
  };

  let savedPayment = paymentDoc;
  let alreadyProcessed = false;
  try {
    const insertRes = await payments.insertOne(paymentDoc);
    savedPayment = { ...paymentDoc, _id: insertRes.insertedId };
  } catch (err) {
    // Unique index on stripeSessionId or bookingId caught a concurrent insert.
    if (err?.code === 11000) {
      const raced = await payments.findOne({
        $or: [{ stripeSessionId: session.id }, { bookingId: bookingIdStr }],
      });
      if (raced) {
        savedPayment = raced;
        alreadyProcessed = true;
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  const updatedBooking = await bookings.findOneAndUpdate(
    { _id: bookingObjectId, status: "completed", paymentStatus: { $ne: "paid" } },
    { $set: { paymentStatus: "paid", updatedAt: now } },
    { returnDocument: "after" },
  );

  return {
    payment: savedPayment,
    booking: updatedBooking || { ...booking, paymentStatus: "paid" },
    alreadyProcessed,
  };
}

/**
 * POST /api/payments/checkout — customer initiates Stripe TEST Checkout for
 * their own completed + unpaid booking.
 *
 * Only `bookingId` is read from `req.body`; customer identity comes from
 * `req.user` and `finalAmount` is always loaded from MongoDB.
 */
export async function createCheckoutSession(req, res) {
  const { bookingId } = req.body;
  const { bookings, payments } = collections();

  const booking = await bookings.findOne({ _id: new ObjectId(bookingId) });
  if (!booking) throw new ApiError(404, "Booking not found.");

  if (booking.customerEmail !== req.user.email) {
    throw new ApiError(403, "You can only pay for your own bookings.");
  }
  if (booking.status !== "completed") {
    throw new ApiError(
      409,
      `Only completed bookings can be paid (this booking is ${booking.status}).`,
    );
  }
  if (booking.paymentStatus !== "unpaid") {
    throw new ApiError(409, "This booking has already been paid.");
  }

  const existingPayment = await payments.findOne({ bookingId: String(booking._id) });
  if (existingPayment) {
    throw new ApiError(409, "A payment has already been recorded for this booking.");
  }

  if (
    typeof booking.finalAmount !== "number" ||
    !Number.isFinite(booking.finalAmount) ||
    booking.finalAmount <= 0
  ) {
    throw new ApiError(409, "This booking does not have a valid final amount yet.");
  }

  const stripe = getStripe();
  const currency = getStripeCurrency();
  const amountCents = Math.round(Math.round(booking.finalAmount * 100));
  if (amountCents < 1) {
    throw new ApiError(409, "Booking final amount is too small to charge.");
  }

  const clientUrl = getClientBaseUrl();
  const ref = String(booking._id).slice(-6).toUpperCase();

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    allowed_payment_method_types: ["card"],
    customer_email: booking.customerEmail,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency,
          unit_amount: amountCents,
          product_data: {
            name: booking.serviceTitle || "FixMate Repair Service",
            description: `Booking Ref ${ref} · Technician: ${booking.technicianName || booking.technicianEmail}`,
          },
        },
      },
    ],
    metadata: {
      bookingId: String(booking._id),
      customerEmail: booking.customerEmail,
    },
    payment_intent_data: {
      metadata: {
        bookingId: String(booking._id),
        customerEmail: booking.customerEmail,
      },
    },
    success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/payment/cancel?booking_id=${encodeURIComponent(String(booking._id))}`,
  });

  res.status(201).json({
    success: true,
    sessionId: session.id,
    url: session.url,
  });
}

/**
 * POST /api/payments/verify — called by /payment/success after Stripe redirects
 * back. Never trusts frontend query params: retrieves the session directly
 * from Stripe and verifies ownership, payment status, amount, and currency.
 */
export async function verifyPayment(req, res) {
  const { sessionId } = req.body;
  const stripe = getStripe();

  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent"],
    });
  } catch (err) {
    throw new ApiError(400, err?.message || "Could not retrieve Stripe checkout session.");
  }

  if (session.livemode === true || !String(session.id || "").startsWith("cs_test_")) {
    throw new ApiError(400, "Only Stripe TEST mode checkout sessions are accepted.");
  }

  // Ownership check against the caller's database identity before recording.
  const metaEmail = session.metadata?.customerEmail;
  if (!metaEmail || metaEmail !== req.user.email) {
    throw new ApiError(403, "This payment session does not belong to your account.");
  }

  const result = await recordVerifiedPayment(session);

  res.json({
    success: true,
    message: result.alreadyProcessed
      ? "Payment was already verified and recorded."
      : "Payment verified successfully.",
    alreadyProcessed: result.alreadyProcessed,
    payment: result.payment,
    booking: result.booking,
  });
}

/**
 * POST /api/payments/webhook — Stripe webhook endpoint.
 *
 * IMPORTANT: Mounted in server/index.js BEFORE express.json() using
 * `express.raw({ type: "application/json" })` so signature verification runs
 * against the exact raw request bytes.
 */
export async function handleStripeWebhook(req, res) {
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!webhookSecret) {
    throw new ApiError(
      503,
      "Stripe webhook secret is not configured (STRIPE_WEBHOOK_SECRET is missing).",
    );
  }

  const signature = req.headers["stripe-signature"];
  if (!signature || typeof signature !== "string") {
    throw new ApiError(400, "Missing stripe-signature header.");
  }

  const stripe = getStripe();
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
  } catch (err) {
    throw new ApiError(400, `Webhook signature verification failed: ${err.message}`);
  }

  if (event.livemode === true) {
    throw new ApiError(400, "Live mode Stripe webhook events are not accepted.");
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data?.object;
    if (session?.payment_status === "paid") {
      const result = await recordVerifiedPayment(session);
      return res.json({
        success: true,
        received: true,
        alreadyProcessed: result.alreadyProcessed,
        paymentId: result.payment?._id || null,
      });
    }
    return res.json({
      success: true,
      received: true,
      ignored: true,
      reason: "payment_status_not_paid",
    });
  }

  res.json({ success: true, received: true, ignored: true, type: event.type });
}
