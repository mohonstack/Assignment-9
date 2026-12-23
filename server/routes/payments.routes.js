import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { listQuerySchema } from "../validators/schemas.js";
import { listPayments } from "../controllers/payments.controller.js";

const router = Router();

// Receipts / earnings / revenue. Checkout, verify and the Stripe webhook
// are added in the payments stage (webhook must be registered BEFORE
// express.json — see README).
router.get("/", requireAuth, validateQuery(listQuerySchema), listPayments);

export default router;
