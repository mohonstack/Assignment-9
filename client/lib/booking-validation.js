/**
 * Shared booking rules for the browser (request form + bookings list) —
 * mirrors server/validators/schemas.js so customers get instant inline
 * errors. The server ALWAYS re-validates and writes status/payment fields;
 * this copy is UX only.
 */
import { z } from "zod"

/** Lifecycle states of a booking (keep in sync with the server). */
export const BOOKING_STATUSES = [
  "requested",
  "accepted",
  "in-progress",
  "completed",
  "cancelled",
  "rejected",
]

/** Human labels for the status badges. */
export const BOOKING_STATUS_LABEL = {
  requested: "Requested",
  accepted: "Accepted",
  "in-progress": "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
  rejected: "Rejected",
}

/** Still in the pipeline — a customer may hold only ONE per service. */
export const ACTIVE_BOOKING_STATUSES = ["requested", "accepted", "in-progress"]

/** Problem description must be at least this many characters (assignment rule). */
export const MIN_PROBLEM_LENGTH = 20
export const MAX_PROBLEM_LENGTH = 2000

/** Blank request-form values. */
export const EMPTY_BOOKING = {
  phone: "",
  address: "",
  preferredDate: "",
  problemDescription: "",
}

/** True while a booking is still active (requested / accepted / in-progress). */
export function isActiveBooking(booking) {
  return ACTIVE_BOOKING_STATUSES.includes(booking?.status)
}

/** Label for a booking status, falling back to the raw value. */
export function bookingStatusLabel(status) {
  return BOOKING_STATUS_LABEL[status] || status || "Unknown"
}

/** Today as "YYYY-MM-DD" in the visitor's local timezone (for <input type="date" min>). */
export function todayInputValue() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** How many characters the description still needs (0 when long enough). */
export function problemCharsNeeded(text) {
  const length = String(text || "").trim().length
  return Math.max(0, MIN_PROBLEM_LENGTH - length)
}

/** ISO date ("YYYY-MM-DD") or full ISO timestamp (optional zone). */
const PREFERRED_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/

/**
 * Parses a preferred date the same way the server does:
 *   - date-only values  -> UTC midnight
 *   - timestamps without an explicit zone -> treated as UTC
 * Returns null for malformed or impossible calendar dates.
 */
function parsePreferredDate(value) {
  if (!PREFERRED_DATE_RE.test(value)) return null
  const [y, mo, day] = value.slice(0, 10).split("-").map(Number)
  const probe = new Date(Date.UTC(y, mo - 1, day))
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== mo - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null
  }
  const hasTime = value.includes("T")
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value)
  const normalized = hasTime ? (hasZone ? value : `${value}Z`) : `${value}T00:00:00.000Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

function startOfTodayUtc() {
  const now = new Date()
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
}

/**
 * Customer-supplied request fields only. Everything else on the booking
 * document (customer identity, service/technician snapshot, status,
 * paymentStatus, finalAmount) is written by the server.
 */
const bookingSchema = z.object({
  serviceId: z
    .string()
    .trim()
    .regex(/^[a-f\d]{24}$/i, "Invalid service id."),
  phone: z
    .string()
    .trim()
    .regex(/^[+(\d][\d\s().-]{4,24}$/, "Enter a valid phone number."),
  address: z
    .string()
    .trim()
    .min(5, "Address must be at least 5 characters.")
    .max(300, "Address must be 300 characters or fewer."),
  preferredDate: z
    .string()
    .trim()
    .min(1, "Preferred date is required.")
    .refine((value) => parsePreferredDate(value) !== null, "Enter a valid preferred date.")
    .refine(
      (value) => (parsePreferredDate(value)?.getTime() ?? 0) >= startOfTodayUtc(),
      "Preferred date cannot be in the past.",
    ),
  problemDescription: z
    .string()
    .trim()
    .min(MIN_PROBLEM_LENGTH, `Describe the problem in at least ${MIN_PROBLEM_LENGTH} characters.`)
    .max(MAX_PROBLEM_LENGTH, `Problem description must be ${MAX_PROBLEM_LENGTH} characters or fewer.`),
})

/** Validates a request-form payload → { ok, data } | { ok:false, fields, message }. */
export function validateBooking(input) {
  const body = input && typeof input === "object" ? input : {}
  const parsed = bookingSchema.safeParse(body)
  if (parsed.success) return { ok: true, data: parsed.data }

  const fields = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? "_")
    if (!(key in fields)) fields[key] = issue.message
  }
  return {
    ok: false,
    fields,
    message: Object.values(fields)[0] || "Please check the highlighted fields.",
  }
}
