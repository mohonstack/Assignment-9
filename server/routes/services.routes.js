import { Router } from "express";
import { requireAuth, requireRole, optionalAuth } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";
import {
  listQuerySchema,
  serviceCreateSchema,
  serviceUpdateSchema,
  serviceListQuerySchema,
} from "../validators/schemas.js";
import {
  listServices,
  listCategories,
  getService,
  listMyServices,
  createService,
  updateService,
  toggleAvailability,
  deleteService,
} from "../controllers/services.controller.js";

const router = Router();

/* Public reads + technician writes. ORDER MATTERS: static paths before /:id.

 * Every mutating route is guarded by JWT (requireAuth) AND a role check
 * (requireRole) — `requireAuth` re-reads the caller from MongoDB, so the
 * role in the token is never trusted. Ownership inside the controllers is
 * then compared against the same database identity. */
router.get("/", validateQuery(listQuerySchema), listServices);
router.get("/categories", listCategories);

// "My services" — pinned to the signed-in technician's own email server-side.
router.get(
  "/mine",
  requireAuth,
  requireRole("technician"),
  validateQuery(serviceListQuerySchema),
  listMyServices,
);

router.post(
  "/",
  requireAuth,
  requireRole("technician"),
  validate(serviceCreateSchema),
  createService,
);

router.get("/:id", optionalAuth, getService);

router.patch(
  "/:id",
  requireAuth,
  requireRole("technician", "admin"),
  validate(serviceUpdateSchema),
  updateService,
);

router.patch(
  "/:id/availability",
  requireAuth,
  requireRole("technician", "admin"),
  toggleAvailability,
);

router.delete(
  "/:id",
  requireAuth,
  requireRole("technician", "admin"),
  deleteService,
);

export default router;
