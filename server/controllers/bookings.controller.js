/**
 * Bookings controller — customer requests + the read side of the job pipeline.
 *
 * Security model (never trust the client):
 *   - only customers can create/cancel (route-level `requireRole("customer")`)
 *   - `customerName` / `customerEmail` come from `req.user` (re-read from
 *     MongoDB by requireAuth), never from the request body
 *   - service + technician details are copied from the live service document,
 *     never accepted from the client
 *   - `status`, `paymentStatus` and `finalAmount` are written by the server:
 *     a new booking always starts `requested` / `unpaid` / `null`
 *   - every read / cancel is scoped to the caller's own email
 *
 * Lifecycle (assignment state machine):
 *   requested -> accepted -> in-progress -> completed
 *   requested -> rejected | cancelled
 * A customer can cancel only while the booking is still `requested`.
 */
import { ObjectId } from "mongodb";
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
import { parsePagination } from "../middleware/validate.js";
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_STATUSES,
  BOOKING_TRANSITIONS,
} from "../validators/schemas.js";

function parseId(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(400, "Invalid booking id.");
  return new ObjectId(id);
}

const DUPLICATE_BOOKING_MESSAGE =
  "You already have an active request for this service.";

/**
 * POST /api/bookings — a customer requests an approved + available service.
 *
 * Body (validated by bookingCreateSchema): serviceId, phone, address,
 * preferredDate, problemDescription. Everything else on the document is a
 * server-side snapshot of the service + technician or the caller's identity.
 */
export async function createBooking(req, res) {
  const { serviceId, phone, address, preferredDate, problemDescription } = req.body;
  const { services, bookings } = collections();

  const service = await services.findOne({ _id: new ObjectId(serviceId) });
  if (!service) throw new ApiError(404, "Service not found.");
  if (service.approvalStatus !== "approved" || service.isAvailable !== true) {
    throw new ApiError(400, "This service is not available for booking right now.");
  }

  // One active request per customer + service. Completed / cancelled /
  // rejected requests are terminal and do not block a new request.
  const activeDuplicate = await bookings.findOne({
    customerEmail: req.user.email,
    serviceId: String(service._id),
    status: { $in: ACTIVE_BOOKING_STATUSES },
  });
  if (activeDuplicate) throw new ApiError(409, DUPLICATE_BOOKING_MESSAGE);

  const now = new Date();
  const booking = {
    // --- service snapshot (copied from the service document) ---
    serviceId: String(service._id),
    serviceTitle: service.title,
    serviceImage: service.image,
    category: service.category,
    basePrice: service.basePrice,
    // --- technician snapshot ---
    technicianName: service.technicianName,
    technicianEmail: service.technicianEmail,
    // --- customer identity (from the database-backed session) + request ---
    customerName: req.user.name || "",
    customerEmail: req.user.email,
    customerPhone: phone,
    address,
    preferredDate,
    problemDescription,
    // --- workflow defaults (never taken from the body) ---
    status: "requested",
    finalAmount: null,
    paymentStatus: "unpaid",
    createdAt: now,
    updatedAt: now,
  };

  try {
    await bookings.insertOne(booking);
  } catch (err) {
    // Unique partial index on (customerEmail, serviceId) for active statuses
    // closes the race between two simultaneous submissions.
    if (err?.code === 11000) throw new ApiError(409, DUPLICATE_BOOKING_MESSAGE);
    throw err;
  }

  res.status(201).json({
    success: true,
    message: "Repair request submitted. The technician will review it shortly.",
    booking,
  });
}

/**
 * PATCH /api/bookings/:id/cancel — customers cancel their own booking, and
 * ONLY while its status is still `requested` (409 otherwise).
 * The update is conditional on the same status so two concurrent requests
 * cannot both "succeed".
 */
export async function cancelBooking(req, res) {
  const { bookings } = collections();
  const _id = parseId(req.params.id);

  const booking = await bookings.findOne({ _id });
  if (!booking) throw new ApiError(404, "Booking not found.");
  if (booking.customerEmail !== req.user.email) {
    throw new ApiError(403, "Not your booking.");
  }
  if (booking.status !== "requested") {
    throw new ApiError(
      409,
      `Only requested bookings can be cancelled (this booking is ${booking.status}).`,
    );
  }

  const updated = await bookings.findOneAndUpdate(
    { _id, customerEmail: req.user.email, status: "requested" },
    { $set: { status: "cancelled", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw new ApiError(409, "Only requested bookings can be cancelled.");
  }

  res.json({
    success: true,
    message: "Booking cancelled.",
    booking: updated,
  });
}

/**
 * PATCH /api/bookings/:id/status — the service-owning technician advances
 * or rejects a booking according to the strict state machine:
 *   requested   -> accepted | rejected
 *   accepted    -> in-progress
 *   in-progress -> completed (requires finalAmount > 0)
 * Terminal states (rejected, cancelled, completed) allow no further actions.
 *
 * Security (never trust the client):
 *   - route-level `requireRole("technician")` rejects customers and admins
 *   - ownership is checked against BOTH `booking.technicianEmail` AND the
 *     live owning service document's `technicianEmail` (when it still exists)
 *   - the MongoDB update is conditional on the previous status so concurrent
 *     requests (e.g. customer cancel racing technician accept) cannot conflict
 */
export async function updateBookingStatus(req, res) {
  const { bookings, services } = collections();
  const _id = parseId(req.params.id);
  const { status: nextStatus, finalAmount } = req.body;

  const booking = await bookings.findOne({ _id });
  if (!booking) throw new ApiError(404, "Booking not found.");

  // Check both the booking snapshot and the live owning service document.
  const service = ObjectId.isValid(booking.serviceId)
    ? await services.findOne({ _id: new ObjectId(booking.serviceId) })
    : null;
  const ownsBooking = booking.technicianEmail === req.user.email;
  const ownsService = !service || service.technicianEmail === req.user.email;
  if (!ownsBooking || !ownsService) {
    throw new ApiError(403, "Only the service-owning technician can update this booking.");
  }

  const allowed = BOOKING_TRANSITIONS[booking.status] || [];
  if (allowed.length === 0) {
    throw new ApiError(
      409,
      `No actions are allowed for ${booking.status} bookings.`,
    );
  }
  if (!allowed.includes(nextStatus)) {
    throw new ApiError(
      409,
      `Cannot change booking from ${booking.status} to ${nextStatus}. Allowed transition: ${allowed.join(" or ")}.`,
    );
  }

  const $set = {
    status: nextStatus,
    updatedAt: new Date(),
  };

  if (nextStatus === "completed") {
    if (typeof finalAmount !== "number" || !Number.isFinite(finalAmount) || finalAmount <= 0) {
      throw new ApiError(400, "Final amount greater than 0 is required when completing a job.");
    }
    $set.finalAmount = Math.round(finalAmount * 100) / 100;
  }

  const updated = await bookings.findOneAndUpdate(
    { _id, technicianEmail: req.user.email, status: booking.status },
    { $set },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw new ApiError(
      409,
      "Booking status changed before this update could be applied. Refresh and try again.",
    );
  }

  const messages = {
    accepted: "Request accepted.",
    rejected: "Request rejected.",
    "in-progress": "Job marked as in progress.",
    completed: "Job completed.",
  };

  res.json({
    success: true,
    message: messages[nextStatus] || "Booking updated.",
    booking: updated,
  });
}

/**
 * GET /api/bookings?scope=customer|technician|admin&status=all|...
 * Every query is pinned to the caller's own email unless they are an admin —
 * scope alone never widens access, the role check does.
 */
export async function listBookings(req, res) {
  const { scope = "customer", status = "all" } = req.query;
  const { bookings } = collections();

  let baseFilter = {};
  if (scope === "technician") {
    if (req.user.role !== "technician" && req.user.role !== "admin") {
      throw new ApiError(403, "Only technicians can view incoming jobs.");
    }
    baseFilter = { technicianEmail: req.user.email };
  } else if (scope === "admin") {
    if (req.user.role !== "admin") throw new ApiError(403, "Admins only.");
    baseFilter = {};
  } else {
    baseFilter = { customerEmail: req.user.email };
  }

  const filter = { ...baseFilter };
  if (status && status !== "all") {
    filter.status = status;
  }

  const { page, limit, skip } = parsePagination(req.query);

  const [items, total, byStatus] = await Promise.all([
    bookings
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    bookings.countDocuments(filter),
    bookings
      .aggregate([
        { $match: baseFilter },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const counts = { all: 0 };
  for (const s of BOOKING_STATUSES) counts[s] = 0;
  for (const row of byStatus) {
    if (row._id in counts) counts[row._id] += row.count;
    counts.all += row.count;
  }

  res.json({
    success: true,
    bookings: items,
    counts,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
}

/**
 * GET /api/bookings/:id — customer, assigned technician or admin only.
 * Access is decided by comparing the booking's stored emails against the
 * caller's database identity.
 */
export async function getBooking(req, res) {
  const { bookings } = collections();
  const booking = await bookings.findOne({ _id: parseId(req.params.id) });
  if (!booking) throw new ApiError(404, "Booking not found.");

  const isCustomer = booking.customerEmail === req.user.email;
  const isTechnician = booking.technicianEmail === req.user.email;
  const isAdmin = req.user.role === "admin";
  if (!isCustomer && !isTechnician && !isAdmin)
    throw new ApiError(403, "Not your booking.");

  res.json({ success: true, booking });
}
