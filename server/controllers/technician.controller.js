/**
 * Technician controller — overview statistics pinned to the signed-in
 * technician's database identity (`req.user.email`).
 */
import { collections } from "../config/db.js";

/**
 * GET /api/technician/stats — dashboard summary numbers for the technician:
 *   - services: total, approved, pending, rejected (own listings only)
 *   - requests: total, pending (requested), accepted, inProgress, completed,
 *               cancelled, rejected (assigned to this technician only)
 */
export async function technicianStats(req, res) {
  const { services, bookings } = collections();
  const email = req.user.email;

  const [serviceStatus, bookingStatus] = await Promise.all([
    services
      .aggregate([
        { $match: { technicianEmail: email } },
        { $group: { _id: "$approvalStatus", count: { $sum: 1 } } },
      ])
      .toArray(),
    bookings
      .aggregate([
        { $match: { technicianEmail: email } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const byService = Object.fromEntries(serviceStatus.map((row) => [row._id, row.count]));
  const byBooking = Object.fromEntries(bookingStatus.map((row) => [row._id, row.count]));

  const totalServices = Object.values(byService).reduce((a, b) => a + b, 0);
  const totalRequests = Object.values(byBooking).reduce((a, b) => a + b, 0);

  res.json({
    success: true,
    stats: {
      services: {
        total: totalServices,
        approved: byService.approved || 0,
        pending: byService.pending || 0,
        rejected: byService.rejected || 0,
      },
      requests: {
        total: totalRequests,
        pending: byBooking.requested || 0,
        accepted: byBooking.accepted || 0,
        inProgress: byBooking["in-progress"] || 0,
        completed: byBooking.completed || 0,
        cancelled: byBooking.cancelled || 0,
        rejected: byBooking.rejected || 0,
      },
    },
  });
}
