/**
 * Payments controller — read side (receipts / earnings / revenue).
 * (Stripe checkout, webhook and verify land in the next stage together with
 * the `stripe` package; the unique `stripeSessionId` index they depend on is
 * already created by config/db.js.)
 */
import { ObjectId } from "mongodb";
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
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
 * POST /api/payments/checkout — validates ownership and payment eligibility
 * for a customer's booking before Stripe checkout.
 *
 * Security rules:
 *   - route-level `requireRole("customer")`
 *   - ownership is checked against `req.user.email` (never from request body)
 *   - allowed ONLY when `status === "completed"`, `paymentStatus === "unpaid"`,
 *     and `finalAmount > 0`
 *   - responds 503 with a clear message until STRIPE_SECRET_KEY is configured
 */
export async function createCheckoutSession(req, res) {
  const { bookingId } = req.body;
  const { bookings } = collections();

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
  if (
    typeof booking.finalAmount !== "number" ||
    !Number.isFinite(booking.finalAmount) ||
    booking.finalAmount <= 0
  ) {
    throw new ApiError(409, "This booking does not have a valid final amount yet.");
  }

  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_SECRET_KEY.trim()) {
    throw new ApiError(
      503,
      "Online payments are not configured yet (STRIPE_SECRET_KEY is missing on the server).",
    );
  }

  // Stripe SDK integration lands with the payments stage.
  throw new ApiError(
    503,
    "Stripe checkout integration is not enabled on this server yet.",
  );
}
