"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { AuthGuard } from "@/components/auth-guard"
import { SignOutButton } from "@/components/sign-out-button"
import { authClient } from "@/lib/auth-client"

const NAV_ITEMS = [
  { href: "/dashboard/admin", label: "Overview", exact: true },
  { href: "/dashboard/admin/users", label: "Users" },
  { href: "/dashboard/admin/services", label: "Services" },
  { href: "/dashboard/admin/bookings", label: "Bookings" },
  { href: "/dashboard/admin/transactions", label: "Transactions" },
]

function ShellInner({ children }) {
  const pathname = usePathname()
  const { data: session } = authClient.useSession()
  const user = session?.user

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="container-page dash-topbar-inner">
          <div className="dash-brand-wrap">
            <Link href="/dashboard/admin" className="dash-brand">
              FixMate
            </Link>
            <span className="badge badge-admin">Admin</span>
          </div>

          <div className="dash-user">
            {user?.name || user?.email ? (
              <span className="dash-user-name">{user.name || user.email}</span>
            ) : null}
            <Link href="/services" className="btn-ghost btn-sm">
              Public catalog
            </Link>
            <SignOutButton className="btn-ghost btn-sm" />
          </div>
        </div>
      </header>

      <nav className="dash-nav" aria-label="Admin dashboard navigation">
        <div className="container-page dash-nav-inner">
          {NAV_ITEMS.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`dash-nav-link${active ? " dash-nav-link-active" : ""}`}
              >
                {item.label}
              </Link>
            )
          })}
        </div>
      </nav>

      <main className="section dash-main">
        <div className="container-page">{children}</div>
      </main>
    </div>
  )
}

/**
 * Shared layout + client-side role gate for all /dashboard/admin/* pages.
 * Remember: AuthGuard is UX only — the Express API enforces JWT + admin role
 * from MongoDB on every request.
 */
export function AdminShell({ children }) {
  return (
    <AuthGuard roles={["admin"]}>
      <ShellInner>{children}</ShellInner>
    </AuthGuard>
  )
}
