/**
 * Shared service-listing rules for the browser (forms) — mirrors
 * server/validators/schemas.js so the technician gets instant inline errors.
 * The server ALWAYS re-validates; this copy is UX only.
 */
import { z } from "zod"

/** Categories the assignment recognises (keep in sync with the server). */
export const CATEGORIES = [
  "Smartphone",
  "Laptop & PC",
  "AC",
  "Refrigerator",
  "TV",
  "Washing Machine",
  "Electrical",
]

/** How a service is delivered (keep in sync with the server). */
export const SERVICE_MODES = ["Home Visit", "Shop Drop-off"]

/** Moderation states + labels/badges used across dashboards. */
export const STATUS_LABEL = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
}

/** Blank create-form values (category/mode default to the first option). */
export const EMPTY_SERVICE = {
  title: "",
  category: CATEGORIES[0],
  description: "",
  image: "",
  basePrice: "",
  estimatedDuration: "",
  serviceMode: SERVICE_MODES[0],
  serviceArea: "",
}

/** Copies an existing service document into editable form values. */
export function serviceToForm(service) {
  return {
    title: service?.title ?? "",
    category: service?.category ?? CATEGORIES[0],
    description: service?.description ?? "",
    image: service?.image ?? "",
    basePrice: service?.basePrice ?? "",
    estimatedDuration: service?.estimatedDuration ?? "",
    serviceMode: service?.serviceMode ?? SERVICE_MODES[0],
    serviceArea: service?.serviceArea ?? "",
  }
}

const serviceSchema = z.object({
  title: z
    .string()
    .trim()
    .min(4, "Title must be at least 4 characters.")
    .max(120, "Title must be 120 characters or fewer."),
  category: z.enum(CATEGORIES, { message: "Pick one of the listed categories." }),
  description: z
    .string()
    .trim()
    .min(20, "Describe the service in at least 20 characters.")
    .max(2000, "Description must be 2000 characters or fewer."),
  image: z
    .string()
    .trim()
    .min(1, "Upload an image for the service.")
    .max(500, "Image URL must be 500 characters or fewer.")
    .refine((v) => /^https?:\/\/\S+$/.test(v), "Image must be an http(s) URL (upload it first)."),
  // Empty input must read as "missing", not as 0 — hence the NaN preprocess.
  basePrice: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? NaN : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: "Enter a valid base price." })
      .min(0, "Base price cannot be negative.")
      .max(100000, "Base price must be 100000 or less."),
  ),
  estimatedDuration: z
    .string()
    .trim()
    .min(1, "Estimated duration is required (e.g. “1–2 hours”).")
    .max(60, "Estimated duration must be 60 characters or fewer."),
  serviceMode: z.enum(SERVICE_MODES, { message: "Pick one of the listed service modes." }),
  serviceArea: z
    .string()
    .trim()
    .min(2, "Service area is required.")
    .max(200, "Service area must be 200 characters or fewer."),
})

/** Validates a create/edit form payload → { ok, data } | { ok:false, fields, message }. */
export function validateService(input) {
  const body = input && typeof input === "object" ? input : {}
  const parsed = serviceSchema.safeParse(body)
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
