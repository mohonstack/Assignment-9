"use client"

import { authClient } from "@/lib/auth-client"

/**
 * Session-aware call to action for the marketing pages:
 * signed out -> "Sign in", signed in -> "Dashboard".
 */
export function SessionLink() {
  const { data: session, isPending } = authClient.useSession()

  if (isPending) return <span className="session-link-placeholder" aria-hidden="true" />

  return session?.user ? (
    <a className="btn-primary" href="/dashboard">
      Dashboard
    </a>
  ) : (
    <a className="btn-primary" href="/sign-in">
      Sign in
    </a>
  )
}
