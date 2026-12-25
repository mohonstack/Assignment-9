/** Small display formatters shared by the service pages. */

/** "$45" or "$45.50" — matches the price style used on the home page. */
export function formatPrice(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? `$${value.toFixed(value % 1 ? 2 : 0)}`
    : "—"
}

/** "26 Nov 2026" — stable across locales (no hydration drift). */
export function formatDate(value) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return "—"
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

/** "TA" from "Tanvir Ahmed" — avatar fallback initials. */
export function initials(name = "") {
  return (
    String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?"
  )
}
