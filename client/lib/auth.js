/**
 * BetterAuth server configuration (MongoDB adapter).
 *
 * Security model — roles are NEVER taken on trust:
 *   - sign-up may only ever produce `customer` or `technician`
 *     (`additionalFields.role` type has no `admin` entry, so admins cannot be
 *      registered — they are seeded directly in the DB via scripts/seed-admin.mjs)
 *   - BetterAuth does not runtime-validate additionalFields against their
 *     declared type, so a crafted sign-up request claiming role=admin is
 *     forced back to the least privileged role in `databaseHooks.user.create`
 *   - `databaseHooks.user.update` strips `role` entirely: the profile update
 *     endpoint can never change a role (only the admin API does, writing to
 *     MongoDB directly)
 *
 * The Express API independently re-reads the role from MongoDB on every
 * request (server middleware/auth.js) — even a forged JWT cannot escalate.
 */
import { betterAuth } from "better-auth"
import { MongoClient } from "mongodb"
import { mongodbAdapter } from "@better-auth/mongo-adapter"
import { ensureSrvResolvable } from "./dns-fix"

// Backup self-heal: instrumentation.js already runs this at server boot (the
// context where switching resolvers actually takes effect); running it again
// at module load costs nothing on healthy machines and covers boots that
// skip instrumentation.
await ensureSrvResolvable(process.env.MONGODB_URI || "")

const client = new MongoClient(process.env.MONGODB_URI)
// DB name from env — same database the Express API uses (never hardcoded).
const db = client.db(process.env.MONGODB_DB_NAME || "fixmate")

/**
 * Extra origins BetterAuth may receive requests from (production domain,
 * preview deploys). Comma separated in .env — never hardcoded.
 */
const trustedOrigins = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)

export const auth = betterAuth({
  emailAndPassword: {
    enabled: true,
    // Assignment policy: minimum 6 characters — the route gate in
    // app/api/auth/[...all]/route.js additionally requires one uppercase and
    // one lowercase letter before any sign-up reaches BetterAuth.
    minPasswordLength: 6,
  },
  user: {
    additionalFields: {
      // 'admin' is intentionally NOT part of the sign-up input: admins are
      // seeded directly in the database (scripts/seed-admin.mjs), so nobody
      // can register themselves as an admin.
      role: {
        type: ["customer", "technician"],
        input: true,
        defaultValue: "customer",
        returned: true,
      },
      phone: {
        type: "string",
        input: true,
        defaultValue: "",
        returned: true,
      },
      area: {
        type: "string",
        input: true,
        defaultValue: "",
        returned: true,
      },
      bio: {
        type: "string",
        input: true,
        defaultValue: "",
        returned: true,
      },
    },
  },
  trustedOrigins: [
    ...new Set(
      [...trustedOrigins, process.env.BETTER_AUTH_URL].filter(Boolean),
    ),
  ],
  databaseHooks: {
    user: {
      create: {
        // Belt and braces: whatever the client sent, the stored role is
        // either technician or customer — never anything else.
        before: async (user) => ({
          data: {
            ...user,
            role: user.role === "technician" ? "technician" : "customer",
            phone: typeof user.phone === "string" ? user.phone : "",
            area: typeof user.area === "string" ? user.area : "",
            bio: typeof user.bio === "string" ? user.bio : "",
          },
        }),
      },
      update: {
        // Role changes only happen through the admin endpoint.
        before: async (user) => {
          const data = { ...user }
          delete data.role
          for (const field of ["phone", "area", "bio"]) {
            if (field in data && typeof data[field] !== "string") delete data[field]
          }
          return { data }
        },
      },
    },
  },
  database: mongodbAdapter(db, { client }),
})
