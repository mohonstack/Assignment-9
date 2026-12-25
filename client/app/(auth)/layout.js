/** Centered shell for the sign-in / sign-up pages. */
import Link from "next/link"

export default function AuthLayout({ children }) {
  return (
    <main className="auth-shell">
      <div className="auth-card">
        <Link href="/" className="auth-brand">
          FixMate
        </Link>
        {children}
      </div>
    </main>
  )
}
