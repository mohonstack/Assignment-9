/**
 * Services controller — public catalog reads + technician writes.
 *
 * Security model (never trust the client):
 *   - `technicianName` / `technicianEmail` always come from `req.user`, which
 *     requireAuth re-reads from MongoDB — a body claiming someone else's
 *     identity is ignored
 *   - ownership is compared against the database email, so a forged JWT or a
 *     hand-edited request cannot touch another technician's listing
 *   - `approvalStatus` is written by exactly two places: create/edit (always
 *     "pending") and the admin moderation endpoint (approved | rejected)
 */
import { ObjectId } from "mongodb";
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";
import { parsePagination } from "../middleware/validate.js";

/** Escapes user input before building a RegExp for safe partial search. */
function escapeRegex(value = "") {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parses & validates an ObjectId-looking service id. */
function parseId(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(400, "Invalid service id.");
  return new ObjectId(id);
}

/**
 * Loads a service for a write (edit / toggle / delete) and enforces
 * ownership: the owning technician or an admin. 404 for a missing id so the
 * endpoint never confirms the existence of someone else's listing.
 */
async function loadOwnedService(req) {
  const { services } = collections();
  const service = await services.findOne({ _id: parseId(req.params.id) });
  if (!service) throw new ApiError(404, "Service not found.");

  const isOwner = service.technicianEmail === req.user.email;
  const isAdmin = req.user.role === "admin";
  if (!isOwner && !isAdmin)
    throw new ApiError(403, "You can only manage your own services.");
  return service;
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
 *
 * Response also carries a public `technician` profile (name, avatar, area,
 * bio, email) read from the user collection so the details page can show who
 * does the work — no auth internals are ever exposed.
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

  // Public technician card + how many live listings they currently have.
  const { users } = collections();
  const [profile, liveCount] = await Promise.all([
    users.findOne(
      { email: service.technicianEmail },
      { projection: { email: 1, name: 1, image: 1, area: 1, bio: 1, createdAt: 1 } },
    ),
    services.countDocuments({
      technicianEmail: service.technicianEmail,
      approvalStatus: "approved",
      isAvailable: true,
    }),
  ]);

  const technician = profile
    ? {
        name: profile.name || service.technicianName,
        email: profile.email,
        image: profile.image || "",
        area: profile.area || "",
        bio: profile.bio || "",
        liveServices: liveCount,
      }
    : {
        name: service.technicianName,
        email: service.technicianEmail,
        image: "",
        area: "",
        bio: "",
        liveServices: liveCount,
      };

  res.json({ success: true, service, technician });
}

/**
 * GET /api/services/mine — the signed-in technician's own listings ONLY.
 *
 * The filter is pinned to `req.user.email` (database identity): there is no
 * query parameter that can widen it, so a technician can never see — or be
 * shown — another technician's pending work. Every status is returned
 * (pending / approved / rejected) because the dashboard must show the
 * moderation state of its own services.
 */
export async function listMyServices(req, res) {
  const { status = "all", q } = req.query;
  const { services } = collections();

  const filter = { technicianEmail: req.user.email };
  if (status && status !== "all") filter.approvalStatus = status;
  if (q && q.trim()) filter.title = new RegExp(escapeRegex(q.trim()), "i");

  const { page, limit, skip } = parsePagination(req.query, 50);

  const [items, total] = await Promise.all([
    services
      .find(filter)
      .sort({ createdAt: -1 })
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

/**
 * POST /api/services — technician creates a listing.
 *
 * Every new listing starts life as `approvalStatus: "pending"` with
 * `isAvailable: true`: it only reaches the public catalog after an admin
 * approves it. Ownership and display name come from the caller's database
 * record — the body cannot attribute a service to anyone else.
 */
export async function createService(req, res) {
  const body = req.body;
  const { services } = collections();

  const service = {
    title: body.title,
    category: body.category,
    description: body.description,
    image: body.image,
    basePrice: body.basePrice,
    estimatedDuration: body.estimatedDuration,
    serviceMode: body.serviceMode,
    serviceArea: body.serviceArea,
    technicianName: req.user.name || req.user.email,
    technicianEmail: req.user.email,
    approvalStatus: "pending", // assignment rule: new services await approval
    isAvailable: true,
    createdAt: new Date(),
  };

  const result = await services.insertOne(service);
  res.status(201).json({
    success: true,
    message: "Service submitted for admin approval.",
    service: { ...service, _id: result.insertedId },
  });
}

/**
 * PATCH /api/services/:id — owner (or admin) edits the listing content.
 *
 * The assignment rule "edited services must be pending" is applied here: any
 * content change pushes the listing back into the moderation queue, so a
 * technician can never sneak an unreviewed edit past an admin decision.
 * Zod has already stripped every non-content field (role, ownership,
 * approvalStatus, isAvailable…) from `req.body`.
 */
export async function updateService(req, res) {
  const service = await loadOwnedService(req);
  const { services } = collections();

  const $set = {};
  for (const key of [
    "title",
    "category",
    "description",
    "image",
    "basePrice",
    "estimatedDuration",
    "serviceMode",
    "serviceArea",
  ]) {
    if (req.body[key] !== undefined) $set[key] = req.body[key];
  }

  if (Object.keys($set).length === 0)
    throw new ApiError(400, "Nothing to update.");

  $set.approvalStatus = "pending"; // edits re-enter the moderation queue

  await services.updateOne({ _id: service._id }, { $set });
  res.json({
    success: true,
    message: "Service updated — it is pending approval again.",
    service: { ...service, ...$set },
  });
}

/**
 * PATCH /api/services/:id/availability — flip `isAvailable`.
 *
 * Operational on/off switch only: it never touches `approvalStatus`, so an
 * approved listing taken offline by its technician can come straight back
 * without waiting for re-moderation. Visibility is always the AND of both
 * flags, so a pending/rejected listing stays hidden no matter what.
 */
export async function toggleAvailability(req, res) {
  const service = await loadOwnedService(req);
  const { services } = collections();

  const isAvailable = !service.isAvailable;
  await services.updateOne({ _id: service._id }, { $set: { isAvailable } });

  res.json({
    success: true,
    message: isAvailable ? "Service is live." : "Service hidden.",
    service: { ...service, isAvailable },
  });
}

/** DELETE /api/services/:id — owner (or admin) removes a listing. */
export async function deleteService(req, res) {
  const service = await loadOwnedService(req);
  const { services } = collections();

  await services.deleteOne({ _id: service._id });
  res.json({ success: true, message: "Service deleted.", id: service._id });
}
