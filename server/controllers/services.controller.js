/**
 * Services controller — public catalog reads.
 * (Create/edit/delete/moderation endpoints land in the next stage; the
 * ownership and moderation fields they rely on are already part of the
 * services collection schema.)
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
 * GET /api/services
 * Public catalog: only approved + available services.
 * Query: q, category, mode (serviceMode), sort, page, limit — all validated
 * by listQuerySchema before this runs.
 */
export async function listServices(req, res) {
  const { q, category, mode, sort } = req.query;

  const filter = { approvalStatus: "approved", isAvailable: true };

  if (category && category !== "all") filter.category = category;
  if (mode && mode !== "all") filter.serviceMode = mode;

  if (q && q.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), "i");
    filter.$or = [
      { title: rx },
      { description: rx },
      { technicianName: rx },
      { serviceArea: rx },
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
  const sortSpec = sortMap[sort] || sortMap.newest;

  const { services } = collections();
  const { page, limit, skip } = parsePagination(req.query, 12);

  const [items, total] = await Promise.all([
    services
      .find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .toArray(),
    services.countDocuments(filter),
  ]);

  res.json({
    success: true,
    services: items,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
}

/** GET /api/services/categories — distinct approved categories for filter chips. */
export async function listCategories(req, res) {
  const { services } = collections();
  const categories = await services.distinct("category", {
    approvalStatus: "approved",
    isAvailable: true,
  });
  res.json({ success: true, categories: categories.filter(Boolean).sort() });
}

/**
 * GET /api/services/:id
 * Public when approved; the owning technician or an admin can always fetch it
 * (so an edit form still works while pending/rejected). Ownership is checked
 * against the caller's database identity, never against anything the client
 * sends.
 */
export async function getService(req, res) {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) throw new ApiError(400, "Invalid service id.");

  const { services } = collections();
  const service = await services.findOne({ _id: new ObjectId(id) });
  if (!service) throw new ApiError(404, "Service not found.");

  const isOwner = req.user && service.technicianEmail === req.user.email;
  const isAdmin = req.user && req.user.role === "admin";
  const isPublic = service.approvalStatus === "approved" && service.isAvailable;

  if (!isPublic && !isOwner && !isAdmin)
    throw new ApiError(404, "Service not found.");

  res.json({ success: true, service });
}
