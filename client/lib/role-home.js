/**
 * Role-based landing pages for the client router.
 *
 * These are navigation targets only — NEVER authorization. The Express API
 * independently re-reads the role from MongoDB on every request, so a user
 * who edits these values in the browser gains nothing.
 */
export const ROLE_HOME = {
  customer: "/dashboard/customer",
  technician: "/dashboard/technician",
  admin: "/dashboard/admin",
}

/** Where a signed-in user with the given role belongs. */
export function roleHome(role) {
  return ROLE_HOME[role] || ROLE_HOME.customer
}

/**
 * Sanitises a ?redirectTo= value: only same-origin absolute paths
 * ("/bookings/42") are honoured — never "//evil.com" (protocol-relative)
 * or "https://evil.com" (open redirect). Returns null when absent/invalid.
 */
export function safeRedirectPath(raw) {
  return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : null
}
