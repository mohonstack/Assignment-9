import Link from "next/link"

/** Branded 404 shown when a service does not exist, is pending or is hidden. */
export default function ServiceNotFound() {
  return (
    <main className="section">
      <div className="container-page">
        <div className="state not-found">
          <p className="section-eyebrow">404</p>
          <h1>Service not available</h1>
          <p>
            This listing may have been removed, hidden by its technician, or is
            still waiting for admin approval.
          </p>
          <Link href="/services" className="btn-primary">
            Browse all services
          </Link>
        </div>
      </div>
    </main>
  )
}
