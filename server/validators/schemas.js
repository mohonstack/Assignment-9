/**
 * Zod validation schemas — every piece of incoming data is validated here
 * before a controller runs (requirement: validate all incoming data with Zod).
 *
 * The assignment's data domains for service listings:
 *   category    -> one of CATEGORIES
 *   serviceMode -> one of SERVICE_MODES
 * Role values are only ever accepted through the admin role-update endpoint
 * (next stage); nothing else may set a role.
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
