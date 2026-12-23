import { Router } from "express";
import { optionalAuth } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { listQuerySchema } from "../validators/schemas.js";
import {
  listServices,
  listCategories,
  getService,
} from "../controllers/services.controller.js";

const router = Router();

// ORDER MATTERS: static paths before /:id.
router.get("/", validateQuery(listQuerySchema), listServices);
router.get("/categories", listCategories);
router.get("/:id", optionalAuth, getService);

export default router;
