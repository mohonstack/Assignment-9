import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { profileSchema } from "../validators/schemas.js";
import { getProfile, updateProfile } from "../controllers/profile.controller.js";

const router = Router();

// Available to every role: users edit their own record only (req.user.email
// comes from the verified token + database, never from the payload body).
router.get("/", requireAuth, getProfile);
router.patch("/", requireAuth, validate(profileSchema), updateProfile);

export default router;
