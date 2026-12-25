/**
 * Admin controller — platform statistics, user management and service
 * moderation reads/writes.
 */
import { ObjectId } from "mongodb";
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
import { parsePagination } from "../middleware/validate.js";

/** Escapes user input before building a RegExp for safe partial search. */
function escapeRegex(value = "") {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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
  const { role = "all", q } = req.query;
  const { users } = collections();

  const filter = {};
  if (role && role !== "all") {
    if (role === "customer") {
      filter.$or = [
        { role: "customer" },
        { role: { $exists: false } },
        { role: null },
        { role: { $nin: ["customer", "technician", "admin"] } },
      ];
    } else {
      filter.role = role;
    }
  }
  if (q && q.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), "i");
    const searchClause = [{ name: rx }, { email: rx }, { area: rx }];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchClause }];
      delete filter.$or;
    } else {
      filter.$or = searchClause;
    }
  }

  const { page, limit, skip } = parsePagination(req.query, 20);

  const [rawItems, total, byRole] = await Promise.all([
    users
      .find(filter, {
        projection: {
          email: 1,
          name: 1,
          image: 1,
          role: 1,
          phone: 1,
          area: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    users.countDocuments(filter),
    users
      .aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }])
      .toArray(),
  ]);

  const knownRoles = ["customer", "technician", "admin"];
  const items = rawItems.map((u) => ({
    ...u,
    role: knownRoles.includes(u.role) ? u.role : "customer",
  }));

  const counts = { all: 0, customer: 0, technician: 0, admin: 0 };
  for (const row of byRole) {
    const key = knownRoles.includes(row._id) ? row._id : "customer";
    counts[key] += row.count;
    counts.all += row.count;
  }

  res.json({
    success: true,
    users: items,
    counts,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
}

/**
 * PATCH /api/admin/users/:id/role — updates a user's role.
 *
 * Security rules (enforced server-side):
 *   - route-level `requireAuth` + `requireRole("admin")` (role re-read from DB)
 *   - an admin CANNOT change their own role (403)
 *   - role is validated by Zod to one of customer | technician | admin
 *   - response never exposes auth internals
 */
export async function updateUserRole(req, res) {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new ApiError(400, "Invalid user id.");

  const { role } = req.body;
  const { users } = collections();
  const _id = new ObjectId(id);

  const target = await users.findOne(
    { _id },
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
  );
  if (!target) throw new ApiError(404, "User not found.");

  if (target.email === req.user.email) {
    throw new ApiError(403, "You cannot change your own role.");
  }

  await users.updateOne({ _id }, { $set: { role } });

  res.json({
    success: true,
    message: `Updated ${target.name || target.email}'s role to ${role}.`,
    user: { ...target, role },
  });
}

/**
 * GET /api/admin/services — every listing in the platform (all statuses).
 *
 * This is the moderation queue + full inventory: unlike the public catalog
 * there is no `approvalStatus`/`isAvailable` filter baked in, so admins see
 * pending, approved, rejected, hidden — everything.
 * Query: status (all|pending|approved|rejected), q, sort, page, limit.
 */
export async function listAllServices(req, res) {
  const { status = "all", q, sort } = req.query;
  const { services } = collections();

  const filter = {};
  if (status && status !== "all") filter.approvalStatus = status;
  if (q && q.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), "i");
    filter.$or = [
      { title: rx },
      { technicianName: rx },
      { technicianEmail: rx },
      { category: rx },
    ];
  }

  const sortMap = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    "price-asc": { basePrice: 1 },
    "price-desc": { basePrice: -1 },
    title: { title: 1 },
  };

  const { page, limit, skip } = parsePagination(req.query, 20);

  const [items, total] = await Promise.all([
    services
      .find(filter)
      .sort(sortMap[sort] || sortMap.newest)
      .skip(skip)
      .limit(limit)
      .toArray(),
    services.countDocuments(filter),
  ]);

  // Queue counts for the status tabs (always over the whole collection).
  const byStatus = await services
    .aggregate([{ $group: { _id: "$approvalStatus", count: { $sum: 1 } } }])
    .toArray();
  const counts = { all: 0, pending: 0, approved: 0, rejected: 0 };
  for (const row of byStatus) {
    const key = row._id || "pending";
    if (key in counts) counts[key] += row.count;
    counts.all += row.count;
  }

  res.json({
    success: true,
    services: items,
    counts,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
}

/**
 * PATCH /api/admin/services/:id — the ONLY endpoint that writes an
 * approved/rejected decision (technician create/edit always write "pending").
 *
 * Admin-only (requireRole) and the role is re-read from MongoDB per request,
 * so a demoted admin loses moderation power immediately.
 */
export async function moderateService(req, res) {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new ApiError(400, "Invalid service id.");

  const { services } = collections();
  const _id = new ObjectId(id);
  const existing = await services.findOne({ _id });
  if (!existing) throw new ApiError(404, "Service not found.");

  const { approvalStatus } = req.body;
  await services.updateOne({ _id }, { $set: { approvalStatus } });

  res.json({
    success: true,
    message:
      approvalStatus === "approved"
        ? "Service approved — it is now visible in the catalog."
        : "Service rejected.",
    service: { ...existing, approvalStatus },
  });
}
