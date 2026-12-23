/**
 * Payments controller — read side (receipts / earnings / revenue).
 * (Stripe checkout, webhook and verify land in the next stage together with
 * the `stripe` package; the unique `stripeSessionId` index they depend on is
 * already created by config/db.js.)
 */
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
