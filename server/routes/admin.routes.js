import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";
import {
  listQuerySchema,
  serviceListQuerySchema,
  serviceModerationSchema,
} from "../validators/schemas.js";
import {
  adminStats,
  listUsers,
  listAllServices,
  moderateService,
} from "../controllers/admin.controller.js";

const router = Router();

// Admin-only: role is re-read from the database on every request, so a
// demoted admin is locked out immediately.
router.get("/stats", requireAuth, requireRole("admin"), adminStats);
router.get(
  "/users",
  requireAuth,
  requireRole("admin"),
  validateQuery(listQuerySchema),
  listUsers,
);

/* Service moderation — the admin half of the services system.
 *   GET   /api/admin/services          every listing (all statuses) + tab counts
 *   PATCH /api/admin/services/:id      approve | reject (only this endpoint
 *                                      writes an approved/rejected decision) */
router.get(
  "/services",
  requireAuth,
  requireRole("admin"),
  validateQuery(serviceListQuerySchema),
  listAllServices,
);
router.patch(
  "/services/:id",
  requireAuth,
  requireRole("admin"),
  validate(serviceModerationSchema),
  moderateService,
);

export default router;
