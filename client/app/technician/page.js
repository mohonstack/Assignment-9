import Link from "next/link"

import { AuthGuard } from "@/components/auth-guard"
import { SignOutButton } from "@/components/sign-out-button"

export const metadata = { title: "Technician dashboard — FixMate" }

/**
 * Technician landing page — the destination after a technician signs in
 * (lib/role-home.js). Gated client-side for UX; the Express API is the
 * authority on roles. Full job/service/earnings views arrive with the
 * dashboards stage.
 */
export default function TechnicianPage() {
  return (
    <AuthGuard roles={["technician"]}>
      <main className="section">
        <div className="container-page">
          <p className="section-eyebrow">Technician dashboard</p>
          <h2>Your work</h2>

          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))" }}>
            <section className="card">
              <h3>Assigned jobs</h3>
              <p className="meta">
                Repair requests matched to your skills and area will appear
                here — accept, schedule and complete them.
              </p>
            </section>

            <section className="card">
              <h3>Services &amp; earnings</h3>
              <p className="meta">
                Create, edit and manage the services you offer. New and edited
                listings go live after admin approval — you can also hide or
                remove a listing at any time.
              </p>
              <Link href="/technician/services" className="btn-primary card-action">
                Manage my services
              </Link>
            </section>

            <section className="card">
              <h3>Account</h3>
              <p className="meta">Signed in as a technician.</p>
              <SignOutButton />
            </section>
          </div>
        </div>
      </main>
    </AuthGuard>
  )
}
