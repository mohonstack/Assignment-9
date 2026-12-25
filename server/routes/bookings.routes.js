import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate, validateQuery } from "../middleware/validate.js";
import { bookingCreateSchema, listQuerySchema } from "../validators/schemas.js";
import {
  listBookings,
  createBooking,
  getBooking,
  cancelBooking,
} from "../controllers/bookings.controller.js";

const router = Router();

// Every booking route requires a signed-in caller; scope/ownership is
// enforced inside the controllers against the database identity.
// Only customers may create or cancel requests — technicians and admins are
// rejected by requireRole before the controller runs.
router.post(
  "/",
  requireAuth,
  requireRole("customer"),
  validate(bookingCreateSchema),
  createBooking,
);
router.patch("/:id/cancel", requireAuth, requireRole("customer"), cancelBooking);
router.get("/", requireAuth, validateQuery(listQuerySchema), listBookings);
router.get("/:id", requireAuth, getBooking);

export default router;
