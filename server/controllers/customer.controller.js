/**
 * Customer controller — overview statistics pinned to the signed-in
 * customer's database identity (`req.user.email`).
 *
 * Security rule: never trust an email or user ID supplied by the client.
 * Every aggregation filters strictly on `req.user.email`, which requireAuth
 * re-reads from MongoDB on every request.
 */
import { collections } from "../config/db.js";
import { ACTIVE_BOOKING_STATUSES } from "../validators/schemas.js";

/**
 * GET /api/customer/stats — dashboard summary numbers for the customer:
 *   - bookings: total, active (requested/accepted/in-progress), completed,
 *               requested, accepted, inProgress, cancelled, rejected
 *   - payments: count, totalPaid, unpaidCompleted
 */
export async function customerStats(req, res) {
  const { bookings, payments } = collections();
  const email = req.user.email;

  const [bookingStatus, paymentTotals, unpaidCompleted] = await Promise.all([
    bookings
      .aggregate([
        { $match: { customerEmail: email } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { customerEmail: email } },
        {
          $group: {
            _id: null,
            totalPaid: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    bookings.countDocuments({
      customerEmail: email,
      status: "completed",
      paymentStatus: "unpaid",
    }),
  ]);

  const byStatus = Object.fromEntries(bookingStatus.map((row) => [row._id, row.count]));
  const totalBookings = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const activeBookings = ACTIVE_BOOKING_STATUSES.reduce(
    (sum, status) => sum + (byStatus[status] || 0),
    0,
  );

  res.json({
    success: true,
    stats: {
      bookings: {
        total: totalBookings,
        active: activeBookings,
        completed: byStatus.completed || 0,
        requested: byStatus.requested || 0,
        accepted: byStatus.accepted || 0,
        inProgress: byStatus["in-progress"] || 0,
        cancelled: byStatus.cancelled || 0,
        rejected: byStatus.rejected || 0,
      },
      payments: {
        count: paymentTotals[0]?.count || 0,
        totalPaid: Math.round((paymentTotals[0]?.totalPaid || 0) * 100) / 100,
        unpaidCompleted,
      },
    },
  });
}
