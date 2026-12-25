"use client"

import { useEffect } from "react"
import { useRouter, usePathname } from "next/navigation"

import { authClient } from "@/lib/auth-client"
import { roleHome } from "@/lib/role-home"

/**
 * Client-side session gate for dashboard pages.
 *
 * - waits for the session request (`isPending`) before deciding, so a page
 *   reload keeps you signed in instead of bouncing to /sign-in (the session
 *   cookie persists — BetterAuth re-reads it on every load)
 * - unauthenticated  -> /sign-in?redirectTo=<current path>
 *   (the intended destination is preserved through sign-in/sign-up and
 *   restored after login)
 * - wrong role       -> the user's own dashboard (UX only)
 *
 * IMPORTANT: this is convenience, not security. The Express API re-validates
 * every request against MongoDB (JWT + requireRole) — never trust the role
 * shown here.
 */
export function AuthGuard({ children, roles }) {
  const router = useRouter()
  const pathname = usePathname()
  const { data: session, isPending } = authClient.useSession()

  const role = session?.user?.role || "customer"
  const roleList = roles ? JSON.stringify(roles) : null
  const allowed = !roleList || JSON.parse(roleList).includes(role)

  useEffect(() => {
    if (isPending) return
    if (!session?.user) {
      router.replace(`/sign-in?redirectTo=${encodeURIComponent(pathname)}`)
    } else if (roleList && !JSON.parse(roleList).includes(session.user.role || "customer")) {
      router.replace(roleHome(session.user.role))
    }
  }, [isPending, session, pathname, roleList, router])

  if (isPending || !session?.user) {
    return <div className="state">Checking your session…</div>
  }
  if (!allowed) {
    return <div className="state">You don’t have permission to view this page.</div>
  }
  return children
}
