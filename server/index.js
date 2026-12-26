/**
 * ===========================================================================
 * FixMate API — application entry point.
 * ===========================================================================
 *
 * Express 5 (ESM) + MongoDB (shares BetterAuth's `user` collection).
 * The app is assembled here; logic lives in modules:
 *
 *   config/db.js            MongoDB connection, indexes, collections()
 *   middleware/error.js     ApiError, notFoundHandler, errorHandler
 *   middleware/auth.js      requireAuth / requireRole / optionalAuth (JWT)
 *   middleware/validate.js  Zod validate/validateQuery, parsePagination, assertEnv
 *   validators/schemas.js   Zod schemas for every incoming payload/query
 *   controllers/*.js        One file per resource
 *   routes/*.js             Router wiring (order matters: static paths before /:id)
 *
 * Run:  npm start       → node index.js
 * Dev:  npm run dev     → node --watch index.js
 * Test: npm run test:api
 *
 * Deployment: vercel.json mounts this file as a service (see README).
 */
import "dotenv/config";
import express from "express";
import cors from "cors";
import {
  ApiError,
  notFoundHandler,
  errorHandler,
} from "./middleware/error.js";
import { assertEnv } from "./middleware/validate.js";
import { connectDB } from "./config/db.js";
import { handleStripeWebhook } from "./controllers/payments.controller.js";
import apiRoutes from "./routes/index.js";

const app = express();

/* ---- CORS: allow-list from environment variables ------------------------- *
 * CLIENT_URL is a comma separated list of permitted client origins.
 * No Origin header = server-to-server / curl / Stripe webhook → allowed.
 * credentials:false — the API authenticates with a Bearer token, not cookies.
 *
 * Outside production, any loopback origin (http://localhost:<any port>,
 * http://127.0.0.1:<any port>, http://[::1]:<any port>) is allowed too: Next
 * picks 3001/3002… when 3000 is already taken by another dev server, and a
 * stale CLIENT_URL then turns every browser call into a CORS 403 that the
 * client can only surface as "Failed to fetch". Production stays strict. */
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowLoopbackDev = process.env.NODE_ENV !== "production";

function isLoopbackOrigin(origin) {
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin))
        return callback(null, true);
      if (allowLoopbackDev && isLoopbackOrigin(origin))
        return callback(null, true);
      callback(new ApiError(403, `Origin ${origin} is not allowed by CORS`));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: false,
  }),
);

/* ---- Lightweight access log --------------------------------------------- */
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    console.log(
      `${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`,
    );
  });
  next();
});

/* ---- Stripe webhook (raw body BEFORE express.json) ----------------------- *
 * Signature verification requires the exact unparsed request bytes. */
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook,
);

/* ---- JSON body parsing ---------------------------------------------------- */
app.use(express.json({ limit: "10mb" }));

/* ---- System routes -------------------------------------------------------- */
app.get("/health", (req, res) => {
  res.json({
    success: true,
    service: "fixmate-server",
    uptime: process.uptime(),
  });
});

// So GET / on the deployed domain isn't a 404.
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "FixMate API is running.",
    endpoints: { health: "/health", api: "/api" },
  });
});

app.get("/api", (req, res) => {
  res.json({
    success: true,
    message: "FixMate API",
    docs: [
      "GET /health",
      "GET /api/auth/me",
      "GET /api/services",
      "POST /api/services (technician)",
      "GET /api/admin/services (admin)",
      "POST /api/upload/imgbb (technician|admin)",
      "GET /api/bookings",
      "POST /api/bookings (customer)",
      "PATCH /api/bookings/:id/cancel (customer)",
      "PATCH /api/bookings/:id/status (technician)",
      "GET /api/technician/stats (technician)",
      "GET /api/customer/stats (customer)",
      "GET /api/payments",
      "POST /api/payments/checkout (customer)",
      "POST /api/payments/verify (customer)",
      "POST /api/payments/webhook (Stripe signature)",
      "GET /api/admin/stats",
      "GET /api/admin/users (admin)",
      "PATCH /api/admin/users/:id/role (admin)",
      "GET /api/profile",
    ],
  });
});

/* ---- Resource routes ------------------------------------------------------ */
app.use("/api", apiRoutes);

/* ---- Fallbacks: JSON 404 + central error handler -------------------------- */
app.use(notFoundHandler);
app.use(errorHandler);

/* ---- Boot: validate credentials → connect → listen ------------------------ */
const port = process.env.PORT || 5000;

async function boot() {
  assertEnv("MONGODB_URI", "JWT_SECRET");
  await connectDB();
  app.listen(port, () => {
    console.log(`FixMate API listening on http://localhost:${port}`);
  });
}

boot().catch((err) => {
  console.error("Failed to start server:", err.message);
  process.exit(1);
});
