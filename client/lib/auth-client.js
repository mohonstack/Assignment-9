/**
 * BetterAuth browser client.
 *
 * No `baseURL` on purpose: better-auth then uses the current origin
 * (`window.location.origin`), so the same build works on localhost and any
 * deployed domain. Never hardcode localhost here — NEXT_PUBLIC_* values are
 * inlined at build time.
 */
import { createAuthClient } from "better-auth/react"

export const authClient = createAuthClient()
