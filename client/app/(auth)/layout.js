/** Centered shell for the sign-in / sign-up pages. */
export default function AuthLayout({ children }) {
  return (
    <main className="auth-shell">
      <div className="auth-card">
        <a href="/" className="auth-brand">
          FixMate
        </a>
        {children}
      </div>
    </main>
  )
}
