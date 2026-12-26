import { cache } from "react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { API_URL } from "@/lib/api"
import { formatPrice, formatDate, initials } from "@/lib/format"
import { SiteShell } from "@/components/site-shell"
import { ServiceCard } from "@/components/service-card"
import { BookingRequest } from "@/components/booking-request"

/**
 * Public service details page.
 *
 * Fetches the Express API anonymously: the API only returns a listing when it
 * is approved + available (pending/rejected/hidden listings 404 for the
 * public), so this page can never leak an unreviewed service.
 *
 * `cache()` de-duplicates the fetch between generateMetadata() and the page.
 */
const getService = cache(async (id) => {
  try {
    const res = await fetch(`${API_URL}/api/services/${encodeURIComponent(id)}`, {
      cache: "no-store",
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
})

async function loadRelated(category, excludeId) {
  try {
    const res = await fetch(
      `${API_URL}/api/services?category=${encodeURIComponent(category)}&limit=4`,
      { cache: "no-store" },
    )
    if (!res.ok) return []
    const data = await res.json()
    return (data.services || []).filter((s) => s._id !== excludeId).slice(0, 3)
  } catch {
    return []
  }
}

export async function generateMetadata({ params }) {
  const { id } = await params
  const data = await getService(id)
  if (!data?.service) return { title: "Service not found — FixMate" }
  const { service } = data
  return {
    title: `${service.title} — FixMate`,
    description: service.description?.slice(0, 160),
  }
}

export default async function ServiceDetailPage({ params }) {
  const { id } = await params
  const data = await getService(id)
  if (!data?.service) notFound()

  const { service, technician } = data
  const related = await loadRelated(service.category, service._id)

  return (
    <SiteShell>
      <section className="fm-section fm-detail-section">
        <div className="container-page">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <span aria-hidden="true">/</span>
            <Link href="/services">Services</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/services?category=${encodeURIComponent(service.category)}`}>
              {service.category}
            </Link>
            <span aria-hidden="true">/</span>
            <span className="breadcrumb-current">{service.title}</span>
          </nav>

          <div className="detail-grid">
            <div className="detail-main">
              <div className="detail-media fm-detail-media">
                {service.image ? (
                  <img src={service.image} alt={service.title} />
                ) : (
                  <span className="img-fallback">No image</span>
                )}
                <span className="fm-detail-verified">✓ Admin approved</span>
              </div>

              <article className="detail-card fm-detail-card">
                <div className="detail-chips">
                  <span className="fm-badge-amber">{service.category}</span>
                  <span className="chip chip-soft">{service.serviceMode}</span>
                </div>
                <h1>{service.title}</h1>
                <p className="fm-detail-price">
                  {formatPrice(service.basePrice)} <span>starting price</span>
                </p>

                <div className="fm-detail-highlights">
                  <div>
                    <span className="meta">Duration</span>
                    <strong>{service.estimatedDuration}</strong>
                  </div>
                  <div>
                    <span className="meta">Delivery</span>
                    <strong>{service.serviceMode}</strong>
                  </div>
                  <div>
                    <span className="meta">Area</span>
                    <strong>{service.serviceArea}</strong>
                  </div>
                </div>

                <h2 className="detail-heading">About this service</h2>
                <p className="detail-desc">{service.description}</p>
              </article>
            </div>

            <aside className="detail-side" aria-label="Request, service and technician details">
              <BookingRequest service={service} />

              <section className="detail-card fm-detail-card">
                <h2 className="detail-heading">Service specifications</h2>
                <dl className="facts">
                  <div>
                    <dt>Base price</dt>
                    <dd>{formatPrice(service.basePrice)}</dd>
                  </div>
                  <div>
                    <dt>Estimated duration</dt>
                    <dd>{service.estimatedDuration}</dd>
                  </div>
                  <div>
                    <dt>Service mode</dt>
                    <dd>{service.serviceMode}</dd>
                  </div>
                  <div>
                    <dt>Service area</dt>
                    <dd>{service.serviceArea}</dd>
                  </div>
                  <div>
                    <dt>Category</dt>
                    <dd>{service.category}</dd>
                  </div>
                  <div>
                    <dt>Listed on</dt>
                    <dd>{formatDate(service.createdAt)}</dd>
                  </div>
                </dl>
              </section>

              <section className="detail-card fm-detail-card tech-card">
                <h2 className="detail-heading">Your technician</h2>
                <div className="tech-head">
                  {technician.image ? (
                    <img className="avatar avatar-lg" src={technician.image} alt="" />
                  ) : (
                    <span className="avatar avatar-lg fm-tech-avatar" aria-hidden="true">
                      {initials(technician.name || service.technicianName)}
                    </span>
                  )}
                  <div>
                    <p className="tech-name">{technician.name || service.technicianName}</p>
                    {technician.area ? <p className="meta">{technician.area}</p> : null}
                    <p className="meta">
                      {technician.liveServices} live service
                      {technician.liveServices === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                {technician.bio ? <p className="tech-bio">{technician.bio}</p> : null}
                {technician.email ? (
                  <a className="btn-fm btn-fm-outline btn-fm-sm btn-fm-block" href={`mailto:${technician.email}`}>
                    Contact technician
                  </a>
                ) : null}
              </section>
            </aside>
          </div>

          {related.length > 0 ? (
            <section className="related">
              <div className="fm-section-head">
                <div>
                  <p className="fm-eyebrow">More options</p>
                  <h2>More in {service.category}</h2>
                </div>
                <Link
                  href={`/services?category=${encodeURIComponent(service.category)}`}
                  className="fm-inline-link"
                >
                  View all {service.category} <span aria-hidden="true">→</span>
                </Link>
              </div>
              <div className="fm-service-grid">
                {related.map((item) => (
                  <ServiceCard key={item._id} service={item} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </section>
    </SiteShell>
  )
}
