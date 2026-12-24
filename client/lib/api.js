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
