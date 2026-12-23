/**
 * Route mounting — one module per resource, all under /api.
 * Mounted by index.js as app.use("/api", apiRoutes).
 */
import { Router } from "express";
import authRoutes from "./auth.routes.js";
import servicesRoutes from "./services.routes.js";
import bookingsRoutes from "./bookings.routes.js";
import paymentsRoutes from "./payments.routes.js";
import adminRoutes from "./admin.routes.js";
import profileRoutes from "./profile.routes.js";

const router = Router();

router.use("/auth", authRoutes);
router.use("/services", servicesRoutes);
router.use("/bookings", bookingsRoutes);
router.use("/payments", paymentsRoutes);
router.use("/admin", adminRoutes);
router.use("/profile", profileRoutes);

export default router;
