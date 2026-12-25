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
import customerRoutes from "./customer.routes.js";
import technicianRoutes from "./technician.routes.js";
import profileRoutes from "./profile.routes.js";
import uploadRoutes from "./upload.routes.js";

const router = Router();

router.use("/auth", authRoutes);
router.use("/services", servicesRoutes);
router.use("/bookings", bookingsRoutes);
router.use("/payments", paymentsRoutes);
router.use("/admin", adminRoutes);
router.use("/customer", customerRoutes);
router.use("/technician", technicianRoutes);
router.use("/profile", profileRoutes);
router.use("/upload", uploadRoutes);

export default router;
