/**
 * Shared auth input validation — imported by BOTH the browser forms
 * (components/auth-forms.js) and the server route gate
 * (app/api/auth/[...all]/route.js), so client and server enforce the exact
 * same rules. The client copy is UX only: the server ALWAYS re-validates,
 * never trusting anything the browser sends.
 *
 * Policy (assignment requirement):
 *   password >= 6 characters, at least one uppercase + one lowercase letter
 *   full name >= 2 characters (trimmed), email must be well-formed
 *   role: customer | technician only — anything else is coerced to
 *   "customer" (admins are seeded directly in the DB and can never sign up)
 */
import { z } from "zod"

/** Live checklist rendered under the sign-up password field. */
export const PASSWORD_RULES = [
  { id: "length", label: "At least 6 characters", test: (v) => v.length >= 6 },
  { id: "upper", label: "One uppercase letter (A–Z)", test: (v) => /[A-Z]/.test(v) },
  { id: "lower", label: "One lowercase letter (a–z)", test: (v) => /[a-z]/.test(v) },
]

const signUpSchema = z.object({
  name: z
    .string()
    .min(2, "Please enter your full name (at least 2 characters).")
    .max(100, "Name must be 100 characters or fewer."),
  email: z.email("Please enter a valid email address."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
    .max(128, "Password must be 128 characters or fewer."),
  // Never trust a client-sent role: an unknown value (e.g. a crafted
  // "admin") collapses to the least privileged role instead of erroring —
  // the create-hook in lib/auth.js coerces a second time as belt and braces.
  role: z.enum(["customer", "technician"]).catch("customer"),
})

const signInSchema = z.object({
  email: z.email("Please enter a valid email address."),
  // No strength policy on sign-in: existing accounts predate it — the
  // server only requires a non-empty password and BetterAuth verifies the
  // credentials themselves.
  password: z.string().min(1, "Password is required.").max(128, "Password must be 128 characters or fewer."),
})

/** Turns a failed zod parse into { fields, message } keyed by form field. */
function toResult(schema, input) {
  const parsed = schema.safeParse(input)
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

/** Validates a sign-up payload (name / email / password / role). */
export function validateSignUp(input) {
  const body = input && typeof input === "object" ? input : {}
  return toResult(signUpSchema, {
    name: typeof body.name === "string" ? body.name.trim() : body.name,
    email: typeof body.email === "string" ? body.email.trim() : body.email,
    password: body.password,
    role: body.role,
  })
}

/** Validates a sign-in payload (email / password presence + format). */
export function validateSignIn(input) {
  const body = input && typeof input === "object" ? input : {}
  return toResult(signInSchema, {
    email: typeof body.email === "string" ? body.email.trim() : body.email,
    password: body.password,
  })
}
