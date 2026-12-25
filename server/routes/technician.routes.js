import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { technicianStats } from "../controllers/technician.controller.js";

const router = Router();

// Every route here is technician-only and pinned to req.user.email from MongoDB.
router.use(requireAuth, requireRole("technician"));
router.get("/stats", technicianStats);

export default router;
