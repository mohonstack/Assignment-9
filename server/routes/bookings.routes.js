import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { listQuerySchema } from "../validators/schemas.js";
import { listBookings, getBooking } from "../controllers/bookings.controller.js";

const router = Router();

// Every booking route requires a signed-in caller; scope/ownership is
// enforced inside the controllers against the database identity.
router.get("/", requireAuth, validateQuery(listQuerySchema), listBookings);
router.get("/:id", requireAuth, getBooking);

export default router;
