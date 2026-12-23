/**
 * Profile controller — every role reads and edits its own record.
 * BetterAuth owns the `user` documents; this API only ever updates the
 * profile fields (name/phone/area/bio/image), never role or email.
 */
import { ApiError } from "../middleware/error.js";
import { collections } from "../config/db.js";

/** Fields returned to the caller — never password hashes or auth internals. */
const PUBLIC_FIELDS = {
  email: 1,
  name: 1,
  image: 1,
  role: 1,
  phone: 1,
  area: 1,
  bio: 1,
  createdAt: 1,
};

/** Fields a user may edit on their own profile. `role` is never accepted here. */
const EDITABLE = ["name", "phone", "area", "bio", "image"];

/**
 * GET /api/profile — the signed-in user's own record (phone/area/bio are not
 * always carried by the session cookie, so the dashboard reads them here).
 */
export async function getProfile(req, res) {
  const { users } = collections();
  const user = await users.findOne(
    { email: req.user.email },
    { projection: PUBLIC_FIELDS },
  );
  if (!user) throw new ApiError(404, "Account not found.");

  res.json({
    success: true,
    user: { ...user, role: user.role || "customer" },
  });
}

/**
 * PATCH /api/profile — profile editing for every role.
 * Only EDITABLE keys survive the Zod schema AND this allow-list (belt and
 * braces): roles only ever change through the admin endpoint, never here.
 */
export async function updateProfile(req, res) {
  const { users } = collections();

  const patch = Object.fromEntries(
    Object.entries(req.body).filter(([key]) => EDITABLE.includes(key)),
  );
  if (Object.keys(patch).length === 0) {
    throw new ApiError(400, "No valid profile fields to update.");
  }

  const existing = await users.findOne({ email: req.user.email });
  if (!existing) throw new ApiError(404, "Account not found.");

  await users.updateOne(
    { email: req.user.email },
    { $set: { ...patch, updatedAt: new Date() } },
  );

  const user = await users.findOne(
    { email: req.user.email },
    { projection: PUBLIC_FIELDS },
  );
  res.json({ success: true, message: "Profile updated.", user });
}
