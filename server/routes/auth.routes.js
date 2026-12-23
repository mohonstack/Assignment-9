import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { getCurrentIdentity } from "../controllers/auth.controller.js";

const router = Router();

// GET /api/auth/me — Bearer-token introspection (sign-in stays in BetterAuth).
router.get("/me", requireAuth, getCurrentIdentity);

export default router;
