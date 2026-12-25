/**
 * Zod validation schemas — every piece of incoming data is validated here
 * before a controller runs (requirement: validate all incoming data with Zod).
 *
 * The assignment's data domains for service listings:
 *   category    -> one of CATEGORIES
 *   serviceMode -> one of SERVICE_MODES
 *   approvalStatus -> pending | approved | rejected (admin only)
 * Role values are only ever accepted through the admin role-update endpoint
 * (next stage); nothing else may set a role.
 *
 * NOTE: ownership fields (technicianName / technicianEmail) are NEVER part of
 * these schemas — the controllers fill them from `req.user`, which
 * requireAuth re-reads from MongoDB. A body that tries to claim another
 * technician's identity is simply stripped by Zod's default object parsing.
 */
import { z } from "zod";
import { MAX_PAGE_SIZE } from "../middleware/validate.js";

/** Service categories the assignment recognises. */
export const CATEGORIES = [
  "Smartphone",
  "Laptop & PC",
  "AC",
  "Refrigerator",
  "TV",
  "Washing Machine",
  "Electrical",
];

/** How a service is delivered. */
export const SERVICE_MODES = ["Home Visit", "Shop Drop-off"];

/**
 * Query strings for every list endpoint. All fields optional so existing
 * client calls keep working; the schema's job is to reject junk (bad
 * scope/sort values, huge or zero pages) with a readable 400.
 */
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1, "page must be at least 1").optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1, "limit must be at least 1")
    .max(MAX_PAGE_SIZE, `limit must be ${MAX_PAGE_SIZE} or fewer`)
    .optional(),
  scope: z
    .enum(["customer", "technician", "admin"], { message: "Invalid scope" })
    .optional(),
  sort: z
    .enum(["newest", "oldest", "price-asc", "price-desc", "title"], {
      message: "Invalid sort",
    })
    .optional(),
  q: z.string().trim().max(200, "Search term is too long").optional(),
  category: z.string().trim().max(60).optional(),
  mode: z.string().trim().max(60).optional(),
});

/**
 * PATCH /api/profile — the fields a user may edit on their own record.
 * `role` and `email` are deliberately absent: roles only ever change through
 * the admin role-update endpoint, and emails are immutable identity keys.
 */
export const profileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(80)
      .optional(),
    phone: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || /^[+\d][\d\s-]{5,19}$/.test(v),
        "Enter a valid phone number",
      )
      .optional(),
    area: z.string().trim().max(120).optional(),
    bio: z
      .string()
      .trim()
      .max(500, "Bio must be 500 characters or fewer")
      .optional(),
    image: z.string().trim().max(500).optional(),
  })
  .refine(
    (value) => Object.keys(value).some((key) => value[key] !== undefined),
    { message: "No valid profile fields to update." },
  );

/**
 * An image on a service listing must be an http(s) URL — in practice the
 * permanent link the ImgBB upload endpoint returned (POST /api/upload/imgbb).
 * `data:` URLs are rejected on purpose: they would bloat every catalog
 * response and are not how this platform stores images.
 */
const imageField = (requiredMessage) =>
  z
    .string({ message: requiredMessage })
    .trim()
    .min(1, requiredMessage)
    .max(500, "Image URL must be 500 characters or fewer.")
    .refine(
      (value) => /^https?:\/\/\S+$/.test(value),
      "Image must be an http(s) URL (upload it first).",
    );

/** The editable content of a service listing — exactly the assignment schema. */
const serviceContentFields = {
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
  image: imageField("Upload an image for the service."),
  basePrice: z
    .coerce.number()
    .min(0, "Base price cannot be negative.")
    .max(100000, "Base price must be 100000 or less."),
  estimatedDuration: z
    .string()
    .trim()
    .min(1, "Estimated duration is required.")
    .max(60, "Estimated duration must be 60 characters or fewer."),
  serviceMode: z.enum(SERVICE_MODES, { message: "Pick one of the listed service modes." }),
  serviceArea: z
    .string()
    .trim()
    .min(2, "Service area is required.")
    .max(200, "Service area must be 200 characters or fewer."),
};

/** POST /api/services — technician creates a listing (stored as pending). */
export const serviceCreateSchema = z.object(serviceContentFields);

/**
 * PATCH /api/services/:id — partial content edit. At least one editable field
 * must be present; unknown keys (role, technicianEmail, approvalStatus…)
 * are stripped by Zod, so a body can never smuggle ownership or moderation
 * state through the update path.
 */
export const serviceUpdateSchema = z
  .object(serviceContentFields)
  .partial()
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    { message: "Nothing to update." },
  );

/** PATCH /api/admin/services/:id — the only way approvalStatus is written. */
export const serviceModerationSchema = z.object({
  approvalStatus: z.enum(["approved", "rejected"], {
    message: "approvalStatus must be approved or rejected.",
  }),
});

/**
 * Query strings for technician ("my services") and admin (moderation queue)
 * service lists — the public catalog keeps using plain `listQuerySchema`.
 */
export const serviceListQuerySchema = listQuerySchema.extend({
  status: z
    .enum(["all", "pending", "approved", "rejected"], {
      message: "Invalid status filter",
    })
    .optional(),
});

/** POST /api/upload/imgbb — a base64 data URL (or an existing image URL). */
export const uploadSchema = z.object({
  image: z
    .string({ message: "image: an image is required." })
    .trim()
    .min(1, "image: an image is required.")
    // 10 MB JSON body cap ~= 13.9M base64 chars; leave headroom for the
    // envelope so oversized files fail here with a clear 400 instead of a
    // body-parser 413.
    .max(13000000, "image: that file is too large (max ~9 MB)."),
  name: z.string().trim().max(100, "name: 100 characters or fewer.").optional(),
});
