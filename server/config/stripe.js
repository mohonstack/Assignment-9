/**
 * Stripe client helper — TEST MODE ONLY.
 *
 * Security rules:
 *   - All credentials come from environment variables (never hardcoded).
 *   - Missing STRIPE_SECRET_KEY -> 503 so the server still boots cleanly in
 *     environments where payments aren't configured yet.
 *   - Live keys (anything not starting with `sk_test_`) are refused so this
 *     demo platform can never accidentally charge real cards.
 */
import Stripe from "stripe";
import { ApiError } from "../middleware/error.js";

let cachedKey = null;
let cachedClient = null;

/** Default currency used for Checkout sessions (lowercase ISO 4217). */
export function getStripeCurrency() {
  const raw = (process.env.STRIPE_CURRENCY || "usd").trim().toLowerCase();
  return /^[a-z]{3}$/.test(raw) ? raw : "usd";
}

/**
 * Returns a lazily constructed Stripe SDK client pinned to TEST mode.
 * Throws 503 if unconfigured, or 500 if a non-test key is supplied.
 */
export function getStripe() {
  const key = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!key) {
    throw new ApiError(
      503,
      "Online payments are not configured yet (STRIPE_SECRET_KEY is missing on the server).",
    );
  }
  if (!key.startsWith("sk_test_")) {
    throw new ApiError(
      500,
      "Stripe must run in TEST mode only (STRIPE_SECRET_KEY must start with sk_test_).",
    );
  }

  if (cachedClient && cachedKey === key) return cachedClient;
  cachedKey = key;
  cachedClient = new Stripe(key);
  return cachedClient;
}

/**
 * Safe client base URL used for Stripe success_url / cancel_url redirects.
 * Comes strictly from server environment variables (never from client input).
 */
export function getClientBaseUrl() {
  const explicit = (process.env.CLIENT_APP_URL || "").trim();
  if (explicit && /^https?:\/\//i.test(explicit)) {
    return explicit.replace(/\/+$/, "");
  }
  const firstAllowed = (process.env.CLIENT_URL || "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .find((origin) => /^https?:\/\//i.test(origin));
  return (firstAllowed || "http://localhost:3000").replace(/\/+$/, "");
}
