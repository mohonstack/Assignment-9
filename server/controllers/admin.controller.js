/**
 * Admin controller — platform statistics and user management reads.
 * (The role-update action lands in the next stage.)
 */
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
import { parsePagination } from "../middleware/validate.js";

/**
 * GET /api/admin/stats — dashboard numbers for the admin overview.
 * Aggregations run against all four application collections.
 */
export async function adminStats(req, res) {
  const { users, services, bookings, payments } = collections();

  const [
    roleCounts,
    serviceStatus,
    bookingStatus,
    revenue,
    paidCount,
    activeJobs,
  ] = await Promise.all([
    users
      .aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }])
      .toArray(),
    services
      .aggregate([{ $group: { _id: "$approvalStatus", count: { $sum: 1 } } }])
      .toArray(),
    bookings
      .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    payments
      .aggregate([
        {
          $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } },
        },
      ])
      .toArray(),
    bookings.countDocuments({ paymentStatus: "paid" }),
    bookings.countDocuments({
      status: { $in: ["requested", "accepted", "in-progress"] },
    }),
  ]);

  const byRole = Object.fromEntries(
    roleCounts.map((r) => [r._id || "customer", r.count]),
  );
  const byService = Object.fromEntries(
    serviceStatus.map((s) => [s._id, s.count]),
  );
  const byBooking = Object.fromEntries(
    bookingStatus.map((b) => [b._id, b.count]),
  );

  res.json({
    success: true,
    stats: {
      users: {
        total: Object.values(byRole).reduce((a, b) => a + b, 0),
        customers: byRole.customer || 0,
        technicians: byRole.technician || 0,
        admins: byRole.admin || 0,
      },
      services: {
        total: Object.values(byService).reduce((a, b) => a + b, 0),
        pending: byService.pending || 0,
        approved: byService.approved || 0,
        rejected: byService.rejected || 0,
      },
      bookings: {
        total: Object.values(byBooking).reduce((a, b) => a + b, 0),
        active: activeJobs,
        byStatus: byBooking,
        paid: paidCount,
      },
      revenue: {
        total: Math.round((revenue[0]?.total || 0) * 100) / 100,
        transactions: revenue[0]?.count || 0,
      },
    },
  });
}

/** GET /api/admin/users — every account with its role (sensitive fields excluded). */
export async function listUsers(req, res) {
  const { users } = collections();
  const { page, limit, skip } = parsePagination(req.query);

  const [items, total] = await Promise.all([
    users
      .find(
        {},
        {
          projection: {
            email: 1,
            name: 1,
            image: 1,
            role: 1,
            phone: 1,
            area: 1,
            createdAt: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    users.countDocuments({}),
  ]);

  res.json({
    success: true,
    users: items,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
}
