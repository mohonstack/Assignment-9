import Link from "next/link"

import { formatPrice } from "@/lib/format"

/**
 * Equal-height catalog card used by /, /services, and related services.
 * Fixed 16:10 image container + flex-column body + clamped 2-line title keep
 * every card and bottom price/action row aligned horizontally across grids.
 */
export function ServiceCard({ service }) {
  return (
    <Link href={`/services/${service._id}`} className="fm-service-card">
      <div className="fm-card-media">
        {service.image ? (
          <img src={service.image} alt={service.title} loading="lazy" />
        ) : (
          <span className="fm-card-fallback">FixMate Verified Service</span>
        )}
        <span className="fm-card-category">{service.category}</span>
        <span className="fm-card-mode">{service.serviceMode}</span>
      </div>

      <div className="fm-card-body">
        <h3 className="fm-card-title">{service.title}</h3>
        <p className="fm-card-meta">
          <span aria-hidden="true">◷</span> {service.estimatedDuration || "Flexible timing"}
          <span className="fm-dot">·</span>
          <span className="fm-card-area">{service.serviceArea}</span>
        </p>

        <div className="fm-card-footer">
          <div className="fm-card-price-wrap">
            <span className="fm-card-price-label">Starting at</span>
            <span className="fm-card-price">{formatPrice(service.basePrice)}</span>
          </div>
          <div className="fm-card-tech-wrap">
            <span className="fm-card-tech">{service.technicianName}</span>
            <span className="fm-card-cta">
              View <span aria-hidden="true">→</span>
            </span>
          </div>
        </div>
      </div>
    </Link>
  )
}
