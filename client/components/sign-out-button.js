"use client"

import { useRouter } from "next/navigation"

import { authClient } from "@/lib/auth-client"

/**
 * Shared sign-out button for all dashboards: clears the BetterAuth session
 * (httpOnly cookie), then returns to the marketing page.
 */
export function SignOutButton({ className = "btn-primary" }) {
  const router = useRouter()

  async function handleSignOut() {
    await authClient.signOut()
    router.replace("/")
    router.refresh()
  }

  return (
    <button className={className} type="button" onClick={handleSignOut}>
      Sign out
    </button>
  )
}
