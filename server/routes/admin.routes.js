import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { listQuerySchema } from "../validators/schemas.js";
import { adminStats, listUsers } from "../controllers/admin.controller.js";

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

export default router;
