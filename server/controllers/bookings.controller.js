/**
 * Bookings controller — read side of the job pipeline.
 * (Create + status transitions land in the next stage; the status
 * state-machine lives with them.)
 */
import { ObjectId } from "mongodb";
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
import { parsePagination } from "../middleware/validate.js";

function parseId(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(400, "Invalid booking id.");
  return new ObjectId(id);
}

/**
 * GET /api/bookings?scope=customer|technician|admin
 * Every query is pinned to the caller's own email unless they are an admin —
 * scope alone never widens access, the role check does.
 */
export async function listBookings(req, res) {
  const { scope = "customer" } = req.query;
  const { bookings } = collections();

  let filter = {};
  if (scope === "technician") {
    if (req.user.role !== "technician" && req.user.role !== "admin") {
      throw new ApiError(403, "Only technicians can view incoming jobs.");
    }
    filter = { technicianEmail: req.user.email };
  } else if (scope === "admin") {
    if (req.user.role !== "admin") throw new ApiError(403, "Admins only.");
    filter = {};
  } else {
    filter = { customerEmail: req.user.email };
  }

  const { page, limit, skip } = parsePagination(req.query);

  const [items, total] = await Promise.all([
    bookings
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    bookings.countDocuments(filter),
  ]);

  res.json({
    success: true,
    bookings: items,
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
