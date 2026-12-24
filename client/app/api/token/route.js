import { NextResponse } from "next/server"
import { headers } from "next/headers"
import jwt from "jsonwebtoken"

import { auth } from "@/lib/auth"

/** Token lifetime: long enough to browse, short enough to rotate quickly. */
const EXPIRES_IN_SECONDS = 60 * 60 * 12 // 12 hours

/**
 * POST /api/token
 *
 * Exchanges the BetterAuth session cookie for a short-lived JWT that the
 * Express API verifies with the shared JWT_SECRET.
 *
 * The browser never sees JWT_SECRET — this route is server-only. Note that
 * the Express API does NOT trust the `role` claim: it re-reads the user from
 * MongoDB on every request (its middleware/auth.js), so a stale or tampered
 * token can never escalate privileges.
 */
export async function POST() {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: "You must be signed in." }, { status: 401 })
    }

    const secret = process.env.JWT_SECRET
    if (!secret) {
      return NextResponse.json({ error: "JWT_SECRET is not configured." }, { status: 500 })
    }

    const { user } = session
    // role comes from additionalFields in lib/auth.js (DB value, not client input)
    const role = user.role || "customer"

    const token = jwt.sign(
      { email: user.email, name: user.name, role },
      secret,
      { expiresIn: EXPIRES_IN_SECONDS },
    )

    return NextResponse.json({ token, expiresInSeconds: EXPIRES_IN_SECONDS })
  } catch (error) {
    console.error("token mint failed:", error)
    return NextResponse.json({ error: "Could not create an API token." }, { status: 500 })
  }
}
