/**
 * Reusable validation utilities (Zod) + boot-time environment checks.
 *
 * Two entry points:
 *   validate(schema)       -> validates req.body (or another `source`)
 *   validateQuery(schema)  -> rejects malformed query strings with 400
 *
 * Express 5 exposes `req.query` as a getter that re-parses on every read, so
 * the validated result CANNOT be written back — validateQuery therefore only
 * rejects bad input. Handlers keep reading `req.query` and apply their own
 * defaults via `parsePagination`.
 */
import { ApiError } from "./error.js";

/** Upper bound a client may request for one page of results. */
export const MAX_PAGE_SIZE = 100;

/**
 * Validates req[source] (body by default) against a zod schema.
 * Invalid input -> 400 with a readable message, never reaches the controller.
 * On success the parsed (coerced/trimmed) data replaces the original.
 */
export function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue.path.join(".") || source;
      return next(new ApiError(400, `${field}: ${issue.message}`));
    }
    req[source] = result.data;
    next();
  };
}

/** Zod-validates the query string; rejects junk with 400 (see file header). */
export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue.path.join(".") || "query";
      return next(new ApiError(400, `${field}: ${issue.message}`));
    }
    next();
  };
}

/** Parses & validates an ObjectId-looking param, returns false otherwise. */
export function validObjectId(value) {
  return typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
}

/**
 * Reads `page` / `limit` from a query object with safe bounds.
 * `defaultLimit` lets a dense list (e.g. the public catalog) start smaller
 * than a dashboard list without every caller repeating the clamping logic.
 */
export function parsePagination(query = {}, defaultLimit = 50) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, parseInt(query.limit, 10) || defaultLimit),
  );
  return { page, limit, skip: (page - 1) * limit };
}

/**
 * Fails fast at boot when a required environment variable is missing/blank.
 * Credentials must come from the environment — this turns a cryptic
 * "secretOrPublicKey must be provided" during the first request into a clear
 * startup error. Optional integrations (Stripe, ImgBB) are checked lazily by
 * their own helpers instead, so the server still boots without them.
 */
export function assertEnv(...names) {
  const missing = names.filter(
    (name) => !process.env[name] || !String(process.env[name]).trim(),
  );
  if (missing.length) {
    throw new Error(
      `Missing required environment variable${missing.length > 1 ? "s" : ""}: ` +
        `${missing.join(", ")}. Add them to the server .env file.`,
    );
  }
}
