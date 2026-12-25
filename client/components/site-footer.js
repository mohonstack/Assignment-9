import Link from "next/link"
import { BrandMark } from "@/components/site-navbar"
import { CATEGORIES } from "@/lib/service-validation"

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container-page">
        <div className="footer-grid">
          <div className="footer-brand-col">
            <Link href="/" className="site-brand site-brand-light">
              <BrandMark size={32} />
              <span className="site-brand-text">
                Fix<strong>Mate</strong>
              </span>
            </Link>
            <p className="footer-copy">
              Precision device and appliance repair connecting homeowners with admin-reviewed
              technicians. Every booking is tracked end-to-end with verified Stripe payments.
            </p>
            <div className="footer-trust-pills">
              <span>✓ Admin-reviewed</span>
              <span>✓ Tracked lifecycle</span>
              <span>✓ Stripe secured</span>
            </div>
          </div>

          <div className="footer-col">
            <h4>Platform</h4>
            <ul>
              <li>
                <Link href="/">Home</Link>
              </li>
              <li>
                <Link href="/services">Browse services</Link>
              </li>
              <li>
                <Link href="/about">About FixMate</Link>
              </li>
              <li>
                <Link href="/sign-up">Join as technician</Link>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>Popular categories</h4>
            <ul>
              {CATEGORIES.slice(0, 5).map((cat) => (
                <li key={cat}>
                  <Link href={`/services?category=${encodeURIComponent(cat)}`}>{cat}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="footer-col">
            <h4>Account &amp; Trust</h4>
            <ul>
              <li>
                <Link href="/sign-in">Sign in</Link>
              </li>
              <li>
                <Link href="/sign-up">Create account</Link>
              </li>
              <li>
                <Link href="/dashboard">Dashboard</Link>
              </li>
              <li>
                <Link href="/about#standards">Quality standards</Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} FixMate. All rights reserved.</p>
          <p className="footer-bottom-note">
            Built for transparent, accountable repair booking.
          </p>
        </div>
      </div>
    </footer>
  )
}
