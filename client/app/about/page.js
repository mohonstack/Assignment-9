import Link from "next/link"
import { SiteShell } from "@/components/site-shell"

export const metadata = {
  title: "About — FixMate",
  description:
    "Learn how FixMate brings accountability, admin-reviewed quality, and verified payments to device and home appliance repair.",
}

const PILLARS = [
  {
    tag: "Customers",
    title: "Clear expectations from request to receipt",
    text: "Browse only approved listings, describe your problem upfront, cancel while a request is still pending, and pay strictly after the repair is completed.",
  },
  {
    tag: "Technicians",
    title: "A focused workspace for serious repair pros",
    text: "Publish repair listings with pricing and service areas, control availability anytime, accept or decline jobs cleanly, and record final amounts upon completion.",
  },
  {
    tag: "Admins",
    title: "Real oversight protecting platform quality",
    text: "Review every new and edited service before it appears publicly, manage user roles safely, monitor bookings across all stages, and track verified revenue.",
  },
]

const STANDARDS = [
  {
    title: "Approved-only public catalog",
    text: "New and edited services always enter the moderation queue as pending and stay hidden until an admin approves them.",
  },
  {
    title: "Server-enforced booking lifecycle",
    text: "Every status transition is validated server-side: requested → accepted/rejected → in-progress → completed.",
  },
  {
    title: "Ownership & role verification",
    text: "Every private action checks the authenticated caller’s live role and ownership directly in MongoDB.",
  },
  {
    title: "Verified Stripe Checkout",
    text: "Payment unlocks only after completion, bills the database finalAmount, verifies signatures and amounts server-side, and prevents duplicate charges.",
  },
]

export default function AboutPage() {
  return (
    <SiteShell>
      <section className="fm-subhero fm-about-hero">
        <div className="fm-hero-grid-bg" aria-hidden="true" />
        <div className="container-page fm-subhero-inner">
          <p className="fm-eyebrow fm-eyebrow-light">About FixMate</p>
          <h1>Built to make repairs honest, traceable, and stress-free.</h1>
          <p className="fm-sub-light">
            Repairing a phone, laptop, AC, or appliance shouldn’t feel like a gamble. FixMate
            brings structured workflows, admin moderation, and verified payments together in one
            platform.
          </p>
        </div>
      </section>

      <section className="fm-section fm-section-light">
        <div className="container-page fm-about-grid">
          <div className="fm-about-story">
            <p className="fm-eyebrow">Our mission</p>
            <h2>A repair marketplace engineered around accountability.</h2>
            <p>
              Most repair directories stop at a phone number. Once you call, pricing drifts,
              schedules vanish, and there is no record of what was agreed or paid.
            </p>
            <p>
              FixMate replaces guesswork with a transparent, role-based system. Technicians list
              their services with clear starting prices and delivery modes, admins verify every
              listing before it goes live, and customers pay only after the job is marked
              completed with a recorded final amount.
            </p>
          </div>

          <div className="fm-about-metrics">
            <div className="fm-metric-tile">
              <strong>7</strong>
              <span>Core device &amp; appliance repair categories</span>
            </div>
            <div className="fm-metric-tile">
              <strong>4</strong>
              <span>Tracked booking states enforced on the server</span>
            </div>
            <div className="fm-metric-tile">
              <strong>100%</strong>
              <span>Verified Stripe payment confirmation before marking paid</span>
            </div>
          </div>
        </div>
      </section>

      <section className="fm-section">
        <div className="container-page">
          <div className="fm-section-head fm-section-head-center">
            <p className="fm-eyebrow">Built for every role</p>
            <h2>How FixMate serves the whole ecosystem</h2>
            <p className="fm-section-sub">
              Dedicated dashboards keep every party aligned without clutter or confusion.
            </p>
          </div>

          <div className="fm-pillar-grid">
            {PILLARS.map((pillar) => (
              <article key={pillar.tag} className="fm-pillar-card">
                <span className="fm-badge-amber">{pillar.tag}</span>
                <h3>{pillar.title}</h3>
                <p>{pillar.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="standards" className="fm-section fm-section-dark">
        <div className="container-page">
          <div className="fm-section-head fm-section-head-center">
            <p className="fm-eyebrow fm-eyebrow-light">Standards &amp; safety</p>
            <h2>Non-negotiable platform safeguards</h2>
            <p className="fm-section-sub fm-sub-light">
              Every rule below is enforced on the server — never left solely to the browser.
            </p>
          </div>

          <div className="fm-standards-grid">
            {STANDARDS.map((item, idx) => (
              <article key={item.title} className="fm-standard-card">
                <span className="fm-standard-num">0{idx + 1}</span>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="fm-section fm-cta-section">
        <div className="container-page">
          <div className="fm-cta-banner">
            <div>
              <p className="fm-eyebrow fm-eyebrow-light">Start now</p>
              <h2>Need a repair or ready to offer your skills?</h2>
              <p className="fm-sub-light">
                Explore approved services today or create a free FixMate account in under a
                minute.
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
