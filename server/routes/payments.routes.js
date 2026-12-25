import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";
import {
  listQuerySchema,
  paymentCheckoutSchema,
  paymentVerifySchema,
} from "../validators/schemas.js";
import {
  listPayments,
  createCheckoutSession,
  verifyPayment,
} from "../controllers/payments.controller.js";

const router = Router();

// Receipts / earnings / revenue.
// NOTE: POST /api/payments/webhook is mounted directly in server/index.js
// BEFORE express.json() so Stripe receives the exact raw body.
router.get("/", requireAuth, validateQuery(listQuerySchema), listPayments);
router.post(
  "/checkout",
  requireAuth,
  requireRole("customer"),
  validate(paymentCheckoutSchema),
  createCheckoutSession,
);
router.post(
  "/verify",
  requireAuth,
  requireRole("customer"),
  validate(paymentVerifySchema),
  verifyPayment,
);

export default router;
