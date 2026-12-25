import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { uploadSchema } from "../validators/schemas.js";
import { uploadImage } from "../controllers/upload.controller.js";

const router = Router();

/* ImgBB proxy — JWT + role protected so anonymous visitors cannot spend the
 * API quota. Technicians upload service pictures; admins may upload too. */
router.post(
  "/imgbb",
  requireAuth,
  requireRole("technician", "admin"),
  validate(uploadSchema),
  uploadImage,
);

export default router;
