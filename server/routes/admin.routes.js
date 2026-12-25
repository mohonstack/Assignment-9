import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";
import {
  serviceListQuerySchema,
  serviceModerationSchema,
  userListQuerySchema,
  userRoleUpdateSchema,
} from "../validators/schemas.js";
import {
  adminStats,
  listUsers,
  updateUserRole,
  listAllServices,
  moderateService,
} from "../controllers/admin.controller.js";

const router = Router();

// Admin-only: role is re-read from the database on every request, so a
// demoted admin is locked out immediately.
router.use(requireAuth, requireRole("admin"));

router.get("/stats", adminStats);
router.get("/users", validateQuery(userListQuerySchema), listUsers);
router.patch("/users/:id/role", validate(userRoleUpdateSchema), updateUserRole);

/* Service moderation — the admin half of the services system.
 *   GET   /api/admin/services          every listing (all statuses) + tab counts
 *   PATCH /api/admin/services/:id      approve | reject (only this endpoint
 *                                      writes an approved/rejected decision) */
router.get("/services", validateQuery(serviceListQuerySchema), listAllServices);
router.patch("/services/:id", validate(serviceModerationSchema), moderateService);

export default router;
