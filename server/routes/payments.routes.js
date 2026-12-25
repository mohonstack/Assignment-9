import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";
import { listQuerySchema, paymentCheckoutSchema } from "../validators/schemas.js";
import {
  listPayments,
  createCheckoutSession,
} from "../controllers/payments.controller.js";

const router = Router();

// Receipts / earnings / revenue. Customer checkout verifies ownership and
// eligibility (completed + unpaid + finalAmount > 0) before Stripe integration.
router.get("/", requireAuth, validateQuery(listQuerySchema), listPayments);
router.post(
  "/checkout",
  requireAuth,
  requireRole("customer"),
  validate(paymentCheckoutSchema),
  createCheckoutSession,
);

export default router;
