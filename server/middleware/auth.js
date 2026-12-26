/**
 * Authentication + authorization middleware.
 *
 * The client mints a short-lived JWT (BetterAuth session -> POST /api/token)
 * signed with the shared JWT_SECRET and sends it as `Authorization: Bearer …`.
 *
 * Security rules enforced here:
 *   - the token only proves *who* the caller is; identity and role are
 *     re-read from MongoDB on every request, so a deleted account or a
 *     demoted admin loses access immediately instead of when the token expires
 *   - a role value this API does not recognise is normalised to the least
 *     privileged role, so a stray/legacy value can never satisfy
 *     `requireRole("…")`
 */
import jwt from "jsonwebtoken";
import { ApiError } from "./error.js";
import { collections } from "../config/db.js";

/** Roles this API recognises. */
const KNOWN_ROLES = ["customer", "technician", "admin"];

/**
 * Verifies the Bearer JWT and attaches `req.user` from the database.
 * Throws 401 for missing/invalid/expired tokens or deleted accounts.
 */
export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) throw new ApiError(401, "You must be signed in.");

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      throw new ApiError(
        401,
        err.name === "TokenExpiredError"
          ? "Session expired. Please sign in again."
          : "Invalid session.",
      );
    }

    const { users } = collections();
    // The database — never the token — is the source of truth for identity.
    const user = await users.findOne({ email: payload.email });
    if (!user) {
      throw new ApiError(
        401,
        "This account no longer exists. Please sign in again.",
      );
    }

    req.user = {
      email: user.email,
      name: user.name || "",
      image: user.image || "",
      // Never trust a role we do not recognise: default unknown/legacy values
      // to the least privileged role instead of letting them through.
      role: KNOWN_ROLES.includes(user.role) ? user.role : "customer",
      phone: user.phone || "",
      area: user.area || "",
      bio: user.bio || "",
    };

    next();
  } catch (err) {
    next(err);
  }
}

/** Guards a route to specific roles, e.g. requireRole("technician", "admin"). */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, "You must be signed in."));
    if (!roles.includes(req.user.role)) {
      return next(
        new ApiError(403, "You do not have permission to perform this action."),
      );
    }
    next();
  };
}

/**
 * Attaches req.user when a valid token is present, but never rejects the
 * request. Used by GET /api/services/:id so anonymous visitors see public
 * services while the owning technician still sees their pending ones.
 */
export async function optionalAuth(req, res, next) {
  await requireAuth(req, res, (err) => {
    if (err) req.user = undefined;
    next();
  });
}

/**
 * Verifies the Bearer JWT and attaches `req.user` from the database.
 * Throws 401 for missing/invalid/expired tokens or deleted accounts.
 * This is the low-level primitive; the role-specific verifiers below build on it.
 */
export async function verifyToken(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) throw new ApiError(401, "You must be signed in.");

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      throw new ApiError(
        401,
        err.name === "TokenExpiredError"
          ? "Session expired. Please sign in again."
          : "Invalid session.",
      );
    }

    const { users } = collections();
    const user = await users.findOne({ email: payload.email });
    if (!user) {
      throw new ApiError(
        401,
        "This account no longer exists. Please sign in again.",
      );
    }

    req.user = {
      email: user.email,
      name: user.name || "",
      image: user.image || "",
      role: KNOWN_ROLES.includes(user.role) ? user.role : "customer",
      phone: user.phone || "",
      area: user.area || "",
      bio: user.bio || "",
    };

    next();
  } catch (err) {
    next(err);
  }
}

/** Guards a route to a single customer role. */
export function verifyCustomer(req, res, next) {
  if (!req.user || req.user.role !== "customer") {
    return next(new ApiError(403, "Customers only."));
  }
  next();
}

/** Guards a route to a single technician role. */
export function verifyTechnician(req, res, next) {
  if (!req.user || req.user.role !== "technician") {
    return next(new ApiError(403, "Technicians only."));
  }
  next();
}

/** Guards a route to a single admin role. */
export function verifyAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return next(new ApiError(403, "Admins only."));
  }
  next();
}
