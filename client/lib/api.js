/**
 * API base URL + fetch helper for the FixMate Express backend.
 *
 * The fallback points at the API's own default port (5000) — deliberately
 * NOT at the Next.js dev server itself, so a missing env var produces a
 * visible connection error instead of the client silently 404-ing against
 * its own routes.
 */
const API_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:5000";

export { API_URL };

/**
 * JSON request against the API.
 * `token` (JWT from POST /api/token) is attached as a Bearer header when
 * given; auth wiring arrives with the auth stage.
 */
export async function api(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }

  if (!res.ok) {
    const message = data?.message || `Request failed (${res.status})`;
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  return data;
}

/**
 * Mints a short-lived JWT for the Express API from the current BetterAuth
 * session (POST /api/token is server-only and holds JWT_SECRET — the browser
 * never sees it). Called before every authenticated API request.
 */
export async function getToken() {
  const res = await fetch("/api/token", { method: "POST", cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.token) {
    const error = new Error(data?.error || "Could not verify your session.");
    error.status = res.status;
    throw error;
  }
  return data.token;
}

/**
 * `api()` for private endpoints: mints a fresh Bearer token from the session
 * cookie first. The Express API re-reads the caller + role from MongoDB on
 * every call, so the token only proves who is asking — never what they may do.
 */
export async function authedApi(path, options = {}) {
  const token = await getToken();
  return api(path, { ...options, token });
}
