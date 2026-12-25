import Link from "next/link"

import { AuthGuard } from "@/components/auth-guard"
import { SignOutButton } from "@/components/sign-out-button"

export const metadata = { title: "Admin dashboard — FixMate" }

/**
 * Admin landing page — the destination after a seeded admin signs in
 * (lib/role-home.js). Admins cannot register: they exist only via
 * `npm run seed:admin`. Gated client-side for UX; the Express API is the
 * authority on roles. Moderation/stats views arrive with the dashboards
 * stage.
 */
export default function AdminPage() {
  return (
    <AuthGuard roles={["admin"]}>
      <main className="section">
        <div className="container-page">
          <p className="section-eyebrow">Admin dashboard</p>
          <h2>Platform overview</h2>

          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))" }}>
            <section className="card">
              <h3>Service moderation</h3>
              <p className="meta">
                Review, approve and reject technician service listings before
                they go live.
              </p>
              <Link href="/admin/services" className="btn-primary card-action">
                Open moderation queue
              </Link>
            </section>

            <section className="card">
              <h3>Users &amp; statistics</h3>
              <p className="meta">
                Manage user roles and watch booking/payment statistics. Full
                views arrive with the dashboards stage.
              </p>
            </section>

            <section className="card">
              <h3>Account</h3>
              <p className="meta">Signed in as an admin (seeded account).</p>
              <SignOutButton />
            </section>
          </div>
        </div>
      </main>
    </AuthGuard>
  )
}
