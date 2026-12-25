"use client"

import { authClient } from "@/lib/auth-client"

/**
 * Shared sign-out button for all dashboards: clears the BetterAuth session
 * (httpOnly cookie), then returns to the marketing page.
 */
export function SignOutButton({ className = "btn-primary" }) {
  async function handleSignOut() {
    await authClient.signOut()
    // Full navigation (not router.replace): once the session is cleared,
    // AuthGuard on the protected page would otherwise race to /sign-in
    // before the client-side navigation to "/" lands.
    window.location.replace("/")
  }

  return (
    <button className={className} type="button" onClick={handleSignOut}>
      Sign out
    </button>
  )
}
