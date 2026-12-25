import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { customerStats } from "../controllers/customer.controller.js";

const router = Router();

// Every route here is customer-only and pinned to req.user.email from MongoDB.
router.use(requireAuth, requireRole("customer"));
router.get("/stats", customerStats);

export default router;
