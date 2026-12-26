import Link from "next/link"

import { API_URL } from "@/lib/api"
import { SiteShell } from "@/components/site-shell"
import { ServiceCard } from "@/components/service-card"

export const metadata = {
  title: "FixMate — Trusted repairs, at your door",
  description:
    "Book admin-approved technicians for smartphone, laptop, AC, refrigerator, TV, washing machine, and electrical repairs.",
}

async function loadLatestServices() {
  try {
    const res = await fetch(`${API_URL}/api/services?limit=6&sort=newest`, {
      cache: "no-store",
    })
    if (!res.ok) return { services: [], error: `API responded ${res.status}` }
    const data = await res.json()
    return {
      services: Array.isArray(data.services) ? data.services : [],
      error: "",
    }
  } catch {
    return {
      services: [],
      error: `Could not reach the API at ${API_URL}. Start the server to load live services.`,
    }
  }
}

const POPULAR_CATEGORIES = [
  {
    name: "Smartphone",
    note: "Screens, batteries & ports",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
        <path d="M11 18.5h2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    name: "Laptop & PC",
    note: "Boards, SSDs & cooling",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4.5" width="18" height="12" rx="2" />
        <path d="M2 19.5h20" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    name: "AC",
    note: "Gas refill, coils & tuning",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="2.5" y="5" width="19" height="8" rx="2" />
        <path d="M6 13v2m6-2v4m6-4v2" strokeLinecap="round" />
        <path d="M6.5 9h11" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    name: "Refrigerator",
    note: "Compressors & thermostats",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="5" y="2.5" width="14" height="19" rx="2" />
        <path d="M5 10h14M9 6.5v1.5M9 13v2.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    name: "TV",
    note: "Panels, backlight & power",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="2.5" y="4.5" width="19" height="12.5" rx="2" />
        <path d="M8.5 20.5h7M12 17v3.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    name: "Washing Machine",
    note: "Drums, pumps & motors",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="4" y="2.5" width="16" height="19" rx="2" />
        <circle cx="12" cy="13.5" r="4.5" />
        <path d="M7.5 6h2M15.5 6h1" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    name: "Electrical",
    note: "Wiring, breakers & fixtures",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M13 2.5 5 13h6l-1 8.5L19 11h-6l0-8.5Z" strokeLinejoin="round" />
      </svg>
    ),
  },
]

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Browse & request",
    text: "Pick an admin-approved service, describe the issue, and choose your preferred repair date.",
  },
  {
    step: "02",
    title: "Technician confirms",
    text: "The owning technician reviews your request and accepts it before any work starts.",
  },
  {
    step: "03",
    title: "Track job progress",
    text: "Follow every stage live in your dashboard: Requested, Accepted, In progress, and Completed.",
  },
  {
    step: "04",
    title: "Verify & pay securely",
    text: "Pay only after completion via Stripe Checkout using the final agreed amount.",
  },
]

const WHY_CHOOSE = [
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M12 2.5 4.5 6v5.5c0 5 3.3 9.2 7.5 10.5 4.2-1.3 7.5-5.5 7.5-10.5V6L12 2.5Z" />
        <path d="m8.8 12 2.2 2.2 4.5-4.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    title: "Admin-reviewed listings",
    text: "Every new and edited technician service stays pending until reviewed and approved by an admin.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 12h16M4 6h16M4 18h10" strokeLinecap="round" />
        <circle cx="18" cy="18" r="2.2" />
      </svg>
    ),
    title: "Strict repair lifecycle",
    text: "No surprise jumps or lost requests. Every booking follows a server-enforced workflow you can trust.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
        <path d="M2.5 10h19M7 14.5h4" strokeLinecap="round" />
      </svg>
    ),
    title: "Pay only after completion",
    text: "Checkout unlocks strictly after the technician finishes the repair and logs the final amount.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    title: "Home visit or drop-off",
    text: "Filter services by delivery mode and neighborhood to match your schedule and appliance size.",
  },
]

const TESTIMONIALS = [
  {
    initials: "SR",
    name: "Sadia Rahman",
    role: "Homeowner · Dhanmondi",
    category: "AC",
    quote:
      "I loved seeing the exact job stage from my dashboard. The technician arrived on time, fixed our AC cooling issue, and I only paid after everything was tested.",
  },
  {
    initials: "MH",
    name: "Mahmudul Hasan",
    role: "Product Designer · Uttara",
    category: "Laptop & PC",
    quote:
      "Clear base pricing before requesting and a clean Stripe receipt afterwards. Easily the most organized repair booking experience I've used.",
  },
  {
    initials: "NA",
    name: "Nusrat Ahmed",
    role: "Architect · Banani",
    category: "Smartphone",
    quote:
      "No guessing whether a listing is legitimate. Knowing every service is reviewed and backed by a strict workflow gave me total peace of mind.",
  },
]

export default async function HomePage() {
  const { services, error } = await loadLatestServices()

  return (
    <SiteShell>
      {/* ---- Hero ---- */}
      <section className="fm-hero">
        <div className="fm-hero-grid-bg" aria-hidden="true" />
        <div className="container-page fm-hero-inner">
          <div className="fm-hero-copy">
            <span className="fm-hero-eyebrow">
              <span className="fm-status-dot" aria-hidden="true" />
              Verified technicians · Pay after completion
            </span>
            <h1 className="fm-hero-title">
              Precision repairs,
              <br />
              tracked from <em>request</em> to finish.
            </h1>
            <p className="fm-hero-sub">
              Book admin-reviewed technicians for smartphones, laptops, ACs, and home appliances.
              Transparent starting prices, live booking stages, and Stripe-verified checkout.
            </p>
            <div className="fm-hero-actions">
              <Link href="/services" className="btn-fm btn-fm-primary btn-fm-lg">
                Browse services <span aria-hidden="true">→</span>
              </Link>
              <a href="#how-it-works" className="btn-fm btn-fm-ghost-dark btn-fm-lg">
                How it works
              </a>
            </div>
            <div className="fm-hero-metrics">
              <div>
                <strong>100%</strong>
                <span>Admin-reviewed catalog</span>
              </div>
              <div>
                <strong>4-step</strong>
                <span>Tracked repair workflow</span>
              </div>
              <div>
                <strong>Stripe</strong>
                <span>Verified checkout</span>
              </div>
            </div>
          </div>

          <div className="fm-hero-visual" aria-hidden="true">
            <div className="fm-dispatch-card">
              <div className="fm-dispatch-head">
                <span className="fm-dispatch-tag">Live booking flow</span>
                <span className="fm-dispatch-ref">Ref #FM-482</span>
              </div>
              <p className="fm-dispatch-title">Inverter AC Cooling Tune-Up</p>
              <p className="fm-dispatch-meta">Home Visit · Approved Technician</p>
              <div className="fm-timeline">
                <div className="fm-tl-step fm-tl-done">
                  <span className="fm-tl-dot">✓</span>
                  <div>
                    <strong>Requested</strong>
                    <small>Problem logged with preferred date</small>
                  </div>
                </div>
                <div className="fm-tl-step fm-tl-done">
                  <span className="fm-tl-dot">✓</span>
                  <div>
                    <strong>Accepted &amp; in progress</strong>
                    <small>Technician assigned &amp; diagnosing</small>
                  </div>
                </div>
                <div className="fm-tl-step fm-tl-active">
                  <span className="fm-tl-dot">3</span>
                  <div>
                    <strong>Completed &amp; verified payment</strong>
                    <small>Pay final amount securely via Stripe</small>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---- Popular categories ---- */}
      <section className="fm-section fm-section-light">
        <div className="container-page">
          <div className="fm-section-head">
            <div>
              <p className="fm-eyebrow">Categories</p>
              <h2>Popular repair categories</h2>
            </div>
            <Link href="/services" className="fm-inline-link">
              View all categories <span aria-hidden="true">→</span>
            </Link>
          </div>

          <div className="fm-cat-grid">
            {POPULAR_CATEGORIES.map((cat) => (
              <Link
                key={cat.name}
                href={`/services?category=${encodeURIComponent(cat.name)}`}
                className="fm-cat-card"
              >
                <span className="fm-cat-icon">{cat.icon}</span>
                <strong>{cat.name}</strong>
                <span>{cat.note}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ---- Latest 6 approved & available services ---- */}
      <section className="fm-section">
        <div className="container-page">
          <div className="fm-section-head">
            <div>
              <p className="fm-eyebrow">Fresh in catalog</p>
              <h2>Latest approved services</h2>
              <p className="fm-section-sub">
                Six most recent services reviewed by FixMate admins and ready to book right now.
              </p>
            </div>
            <Link href="/services" className="btn-fm btn-fm-outline btn-fm-sm">
              Explore full catalog <span aria-hidden="true">→</span>
            </Link>
          </div>

          {error ? (
            <div className="state error">{error}</div>
          ) : services.length === 0 ? (
            <div className="state">
              <p>No services are approved yet — check back soon.</p>
              <Link href="/sign-up" className="btn-fm btn-fm-primary btn-fm-sm">
                Become a technician
              </Link>
            </div>
          ) : (
            <div className="fm-service-grid">
              {services.slice(0, 6).map((service) => (
                <ServiceCard key={service._id} service={service} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ---- How FixMate Works (4 steps) ---- */}
      <section id="how-it-works" className="fm-section fm-section-dark">
        <div className="container-page">
          <div className="fm-section-head fm-section-head-center">
            <p className="fm-eyebrow fm-eyebrow-light">Process</p>
            <h2>How FixMate works</h2>
            <p className="fm-section-sub fm-sub-light">
              Four accountable steps from broken device to verified receipt.
            </p>
          </div>

          <div className="fm-steps-grid">
            {HOW_IT_WORKS.map((item) => (
              <article key={item.step} className="fm-step-card">
                <span className="fm-step-num">{item.step}</span>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ---- Why Choose FixMate ---- */}
      <section className="fm-section fm-section-light">
        <div className="container-page">
          <div className="fm-section-head">
            <div>
              <p className="fm-eyebrow">Built on trust</p>
              <h2>Why choose FixMate</h2>
              <p className="fm-section-sub">
                Every workflow rule is enforced on the server so customers and technicians stay
                protected.
              </p>
            </div>
            <Link href="/about" className="fm-inline-link">
              Read our story <span aria-hidden="true">→</span>
            </Link>
          </div>

          <div className="fm-why-grid">
            {WHY_CHOOSE.map((feature) => (
              <article key={feature.title} className="fm-why-card">
                <span className="fm-why-icon">{feature.icon}</span>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ---- Testimonials ---- */}
      <section className="fm-section">
        <div className="container-page">
          <div className="fm-section-head fm-section-head-center">
            <p className="fm-eyebrow">Testimonials</p>
            <h2>Trusted by homeowners &amp; pros</h2>
            <p className="fm-section-sub">
              Clear estimates, accountable technicians, and verified payment receipts.
            </p>
          </div>

          <div className="fm-testimonial-grid">
            {TESTIMONIALS.map((item) => (
              <article key={item.name} className="fm-testimonial-card">
                <div className="fm-testimonial-top">
                  <span className="fm-stars" aria-label="5 out of 5 stars">
                    ★★★★★
                  </span>
                  <span className="chip chip-soft">{item.category}</span>
                </div>
                <blockquote>“{item.quote}”</blockquote>
                <div className="fm-testimonial-author">
                  <span className="fm-author-avatar" aria-hidden="true">
                    {item.initials}
                  </span>
                  <div>
                    <strong>{item.name}</strong>
                    <span>{item.role}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ---- Closing CTA ---- */}
      <section className="fm-section fm-cta-section">
        <div className="container-page">
          <div className="fm-cta-banner">
            <div>
              <p className="fm-eyebrow fm-eyebrow-light">Ready to get it fixed?</p>
              <h2>Book a verified technician today.</h2>
              <p className="fm-sub-light">
                Browse approved services near you or register your repair business on FixMate.
              </p>
            </div>
            <div className="fm-cta-actions">
              <Link href="/services" className="btn-fm btn-fm-primary btn-fm-lg">
                Browse services
              </Link>
              <Link href="/sign-up" className="btn-fm btn-fm-ghost-dark btn-fm-lg">
                Create account
              </Link>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  )
}
