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

/* ====================================================================== *
 * Bookings
 * ====================================================================== */

/**
 * Booking lifecycle from the assignment state machine:
 *   requested -> accepted -> in-progress -> completed
 *   requested -> rejected   (technician declines)
 *   requested -> cancelled  (customer cancels — only while requested)
 * `completed`, `cancelled` and `rejected` are terminal.
 */
export const BOOKING_STATUSES = [
  "requested",
  "accepted",
  "in-progress",
  "completed",
  "cancelled",
  "rejected",
];

/**
 * Valid technician-driven status transitions (single source of truth).
 * Terminal states (`completed`, `cancelled`, `rejected`) allow no actions.
 */
export const BOOKING_TRANSITIONS = {
  requested: ["accepted", "rejected"],
  accepted: ["in-progress"],
  "in-progress": ["completed"],
  completed: [],
  cancelled: [],
  rejected: [],
};

/**
 * "Active" = still in the pipeline. A customer may hold only ONE active
 * request per service; once a request is completed/cancelled/rejected a new
 * request for the same service is allowed again.
 */
export const ACTIVE_BOOKING_STATUSES = ["requested", "accepted", "in-progress"];

/**
 * Query strings for GET /api/bookings — supports optional status filtering
 * alongside the standard scope/pagination parameters.
 */
export const bookingListQuerySchema = listQuerySchema.extend({
  status: z
    .enum(["all", ...BOOKING_STATUSES], {
      message: "Invalid status filter",
    })
    .optional(),
});

/**
 * PATCH /api/bookings/:id/status — technician advances or rejects a booking.
 * Only technician target statuses are accepted. When moving to `completed`,
 * `finalAmount` is required and must be a finite number greater than 0.
 */
export const bookingStatusUpdateSchema = z
  .object({
    status: z.enum(["accepted", "rejected", "in-progress", "completed"], {
      message: "Status must be accepted, rejected, in-progress, or completed.",
    }),
    finalAmount: z
      .union([z.number(), z.string(), z.null()])
      .optional()
      .superRefine((val, ctx) => {
        if (val === undefined || val === null) return;
        if (typeof val === "string" && val.trim() === "") {
          ctx.addIssue({
            code: "custom",
            message: "Enter a valid final amount.",
          });
          return;
        }
        const num = Number(val);
        if (!Number.isFinite(num)) {
          ctx.addIssue({
            code: "custom",
            message: "Enter a valid final amount.",
          });
          return;
        }
        if (num <= 0) {
          ctx.addIssue({
            code: "custom",
            message: "Final amount must be greater than 0.",
          });
          return;
        }
        if (num > 1000000) {
          ctx.addIssue({
            code: "custom",
            message: "Final amount must be 1000000 or less.",
          });
        }
      })
      .transform((val) => {
        if (val === undefined || val === null) return undefined;
        return Math.round(Number(val) * 100) / 100;
      }),
  })
  .superRefine((data, ctx) => {
    if (data.status === "completed") {
      if (
        data.finalAmount === undefined ||
        !Number.isFinite(data.finalAmount) ||
        data.finalAmount <= 0
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["finalAmount"],
          message: "Final amount greater than 0 is required when completing a job.",
        });
      }
    }
  });

/**
 * POST /api/payments/checkout — customer initiates payment for their own
 * completed + unpaid booking. Only `bookingId` is accepted; customer identity
 * comes from `req.user` and the billed amount comes from the booking document.
 */
export const paymentCheckoutSchema = z.object({
  bookingId: z
    .string({ message: "Invalid booking id." })
    .trim()
    .regex(/^[a-f\d]{24}$/i, "Invalid booking id."),
});

/**
 * POST /api/payments/verify — customer verifies a Stripe TEST checkout session
 * after returning to /payment/success. Rejects live session ids outright.
 */
export const paymentVerifySchema = z.object({
  sessionId: z
    .string({ message: "Stripe session id is required." })
    .trim()
    .min(10, "Invalid Stripe session id.")
    .max(255, "Invalid Stripe session id.")
    .refine(
      (value) => value.startsWith("cs_test_"),
      "Only Stripe TEST mode checkout sessions (cs_test_…) are accepted.",
    ),
});

/* ====================================================================== *
 * Admin — user role management
 * ====================================================================== */

export const KNOWN_ROLES = ["customer", "technician", "admin"];

/** Query strings for GET /api/admin/users — optional role filter + search. */
export const userListQuerySchema = listQuerySchema.extend({
  role: z
    .enum(["all", ...KNOWN_ROLES], {
      message: "Invalid role filter",
    })
    .optional(),
});

/** PATCH /api/admin/users/:id/role — the ONLY way a user's role is updated. */
export const userRoleUpdateSchema = z.object({
  role: z.enum(KNOWN_ROLES, {
    message: "Role must be customer, technician, or admin.",
  }),
});

/** ISO date ("YYYY-MM-DD") or full ISO timestamp (optional zone). */
const PREFERRED_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Parses a preferred date in a timezone-independent way:
 *   - date-only values  -> UTC midnight
 *   - timestamps without an explicit zone -> treated as UTC
 * Returns null for malformed or impossible calendar dates (e.g. 2026-02-31).
 */
function parsePreferredDate(value) {
  if (!PREFERRED_DATE_RE.test(value)) return null;
  const [y, mo, day] = value.slice(0, 10).split("-").map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, day));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== mo - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  const hasTime = value.includes("T");
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value);
  const normalized = hasTime
    ? hasZone
      ? value
      : `${value}Z`
    : `${value}T00:00:00.000Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Start of today in UTC — a preferred date may be today or later. */
function startOfTodayUtc() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * POST /api/bookings — a customer requests an approved + available service.
 *
 * Only the customer's own input is accepted here. Everything else on the
 * booking document (service + technician snapshot, customer identity,
 * status "requested", paymentStatus "unpaid", finalAmount null, timestamps)
 * is written by the controller — Zod strips any extra keys a client sends.
 */
export const bookingCreateSchema = z.object({
  serviceId: z
    .string({ message: "Invalid service id." })
    .trim()
    .regex(/^[a-f\d]{24}$/i, "Invalid service id."),
  phone: z
    .string({ message: "Phone number is required." })
    .trim()
    .regex(/^[+(\d][\d\s().-]{4,24}$/, "Enter a valid phone number."),
  address: z
    .string({ message: "Address is required." })
    .trim()
    .min(5, "Address must be at least 5 characters.")
    .max(300, "Address must be 300 characters or fewer."),
  preferredDate: z
    .string({ message: "Preferred date is required." })
    .trim()
    .min(1, "Preferred date is required.")
    .refine((value) => parsePreferredDate(value) !== null, "Enter a valid preferred date.")
    .refine(
      (value) => (parsePreferredDate(value)?.getTime() ?? 0) >= startOfTodayUtc(),
      "Preferred date cannot be in the past.",
    )
    .transform((value) => parsePreferredDate(value)),
  problemDescription: z
    .string({ message: "Problem description is required." })
    .trim()
    .min(20, "Describe the problem in at least 20 characters.")
    .max(2000, "Problem description must be 2000 characters or fewer."),
});
