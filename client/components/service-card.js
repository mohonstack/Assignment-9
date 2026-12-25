import Link from "next/link"

import { formatPrice } from "@/lib/format"

/**
 * Catalog card used by /services and the "more in this category" strip on the
 * details page. Pure presentational (no hooks) so both server components can
 * render it directly.
 */
export function ServiceCard({ service }) {
  return (
    <Link href={`/services/${service._id}`} className="service-card">
      <div className="service-card-media">
        {service.image ? (
          <img src={service.image} alt={service.title} loading="lazy" />
        ) : (
          <span className="img-fallback">No image</span>
        )}
        <span className="chip service-card-chip">{service.category}</span>
      </div>
      <div className="service-card-body">
        <h3>{service.title}</h3>
        <p className="meta">
          {service.serviceMode} · {service.estimatedDuration}
        </p>
        <p className="meta service-card-area">{service.serviceArea}</p>
        <div className="service-card-foot">
          <span className="price">
            {formatPrice(service.basePrice)} <small>starting</small>
          </span>
          <span className="service-card-tech">{service.technicianName}</span>
        </div>
      </div>
    </Link>
  )
}
