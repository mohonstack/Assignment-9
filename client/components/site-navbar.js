"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { authClient } from "@/lib/auth-client"
import { roleHome } from "@/lib/role-home"
import { initials } from "@/lib/format"

const NAV_LINKS = [
  { href: "/", label: "Home", exact: true },
  { href: "/services", label: "Services" },
  { href: "/about", label: "About" },
]

export function BrandMark({ size = 30 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="brand-mark"
    >
      <rect width="36" height="36" rx="10" fill="#D97706" />
      <path
        d="M23.5 11.2a5.4 5.4 0 0 0-7.2 6.8l-5.7 5.7a2.1 2.1 0 1 0 3 3l5.7-5.7a5.4 5.4 0 0 0 6.8-7.2l-2.9 2.9-2.6-2.6 2.9-2.9Z"
        fill="#FFFFFF"
      />
    </svg>
  )
}

export function SiteNavbar() {
  const pathname = usePathname()
  const { data: session, isPending } = authClient.useSession()
  const user = session?.user
  const [menuOpen, setMenuOpen] = React.useState(false)

  React.useEffect(() => {
    setMenuOpen(false)
  }, [pathname])

  const dashboardHref = roleHome(user?.role)

  return (
    <header className="site-nav">
      <div className="container-page site-nav-inner">
        <Link href="/" className="site-brand">
          <BrandMark />
          <span className="site-brand-text">
            Fix<strong>Mate</strong>
          </span>
        </Link>

        <nav className="site-nav-links" aria-label="Primary navigation">
          {NAV_LINKS.map((link) => {
            const active = link.exact
              ? pathname === link.href
              : pathname === link.href || pathname.startsWith(`${link.href}/`)
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`site-nav-link${active ? " site-nav-link-active" : ""}`}
              >
                {link.label}
              </Link>
            )
          })}
        </nav>

        <div className="site-nav-actions">
          {isPending ? (
            <span className="nav-skeleton" aria-hidden="true" />
          ) : user ? (
            <Link href={dashboardHref} className="btn-fm btn-fm-primary btn-fm-sm nav-user-btn">
              <span className="nav-avatar" aria-hidden="true">
                {initials(user.name || user.email)}
              </span>
              <span>Dashboard</span>
            </Link>
          ) : (
            <>
              <Link href="/sign-in" className="btn-fm btn-fm-ghost-dark btn-fm-sm">
                Sign in
              </Link>
              <Link href="/services" className="btn-fm btn-fm-primary btn-fm-sm">
                Book repair
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="nav-menu-toggle"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span className={`nav-burger${menuOpen ? " nav-burger-open" : ""}`} />
        </button>
      </div>

      {menuOpen ? (
        <div className="site-nav-drawer">
          <div className="container-page site-nav-drawer-inner">
            {NAV_LINKS.map((link) => {
              const active = link.exact
                ? pathname === link.href
                : pathname === link.href || pathname.startsWith(`${link.href}/`)
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`site-drawer-link${active ? " site-drawer-link-active" : ""}`}
                >
                  {link.label}
                </Link>
              )
            })}
            <div className="site-drawer-actions">
              {user ? (
                <Link href={dashboardHref} className="btn-fm btn-fm-primary btn-fm-block">
                  Go to dashboard
                </Link>
              ) : (
                <>
                  <Link href="/sign-in" className="btn-fm btn-fm-outline btn-fm-block">
                    Sign in
                  </Link>
                  <Link href="/services" className="btn-fm btn-fm-primary btn-fm-block">
                    Book a repair
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  )
}
