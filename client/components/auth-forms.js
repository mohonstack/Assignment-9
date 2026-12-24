"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"

import { authClient } from "@/lib/auth-client"

/* ------------------------------------------------------------------ *
 * Shared email/password form used by both /sign-in and /sign-up.
 * The role picker only offers customer | technician — 'admin' does not
 * exist client-side at all (admins are seeded straight into MongoDB).
 * ------------------------------------------------------------------ */

function Fields({ mode, form, setRole, role }) {
  return (
    <>
      {mode === "signup" && (
        <label className="field">
          <span>I am a</span>
          <div className="role-pills" role="radiogroup" aria-label="Account type">
            {["customer", "technician"].map((r) => (
              <button
                type="button"
                key={r}
                role="radio"
                aria-checked={role === r}
                className={`pill${role === r ? " pill-active" : ""}`}
                onClick={() => setRole(r)}
              >
                {r === "customer" ? "Customer (book repairs)" : "Technician (do repairs)"}
              </button>
            ))}
          </div>
        </label>
      )}

      {mode === "signup" && (
        <label className="field">
          <span>Full name</span>
          <input
            className="input"
            type="text"
            name="name"
            autoComplete="name"
            required
            minLength={2}
            placeholder="Your name"
          />
        </label>
      )}

      <label className="field">
        <span>Email</span>
        <input
          className="input"
          type="email"
          name="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
        />
      </label>

      <label className="field">
        <span>Password</span>
        <input
          className="input"
          type="password"
          name="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          required
          minLength={8}
          placeholder="At least 8 characters"
        />
      </label>

      {/* lets the server component reflect state without extra props */}
      <input type="hidden" name="_mode" value={mode} />
      <input type="hidden" name="_role" value={role} />
    </>
  )
}

export function SignInForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [error, setError] = React.useState(null)
  const [pending, setPending] = React.useState(false)

  // Only same-origin paths are honoured — never an absolute URL (open
  // redirect) and never "//host" (protocol-relative).
  const raw = searchParams.get("redirectTo")
  const redirectTo = raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard"

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setPending(true)
    const form = new FormData(event.currentTarget)
    try {
      const { error: signInError } = await authClient.signIn.email({
        email: String(form.get("email")),
        password: String(form.get("password")),
        rememberMe: true, // persistent cookie → stays signed in after restart
        callbackURL: redirectTo,
      })
      if (signInError) {
        setError(signInError.message || "Invalid email or password.")
        return
      }
      // Refresh so server components pick up the new session cookie,
      // then navigate to the requested page.
      router.refresh()
      router.push(redirectTo)
    } catch {
      setError("Something went wrong. Please try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <h1>Welcome back</h1>
      <p className="auth-sub">Sign in to book repairs or manage your jobs.</p>
      <Fields mode="signin" />
      {error && <p className="form-error">{error}</p>}
      <button className="btn-primary btn-block" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="auth-alt">
        New to FixMate? <a href="/sign-up">Create an account</a>
      </p>
    </form>
  )
}

export function SignUpForm() {
  const router = useRouter()
  const [error, setError] = React.useState(null)
  const [pending, setPending] = React.useState(false)
  const [role, setRole] = React.useState("customer") // default: customer

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setPending(true)
    const form = new FormData(event.currentTarget)
    try {
      const { error: signUpError } = await authClient.signUp.email({
        name: String(form.get("name")),
        email: String(form.get("email")),
        password: String(form.get("password")),
        // customer | technician — the server additionally forces this
        // value in databaseHooks (admin is impossible either way).
        role,
        callbackURL: "/dashboard",
      })
      if (signUpError) {
        setError(signUpError.message || "Something went wrong. Please try again.")
        return
      }
      // Sign-up signs the user in (session cookie) — refresh then enter.
      router.refresh()
      router.push("/dashboard")
    } catch {
      setError("Something went wrong. Please try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <h1>Create your account</h1>
      <p className="auth-sub">Join FixMate as a customer or a technician.</p>
      <Fields mode="signup" role={role} setRole={setRole} />
      {error && <p className="form-error">{error}</p>}
      <button className="btn-primary btn-block" type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Sign up"}
      </button>
      <p className="auth-alt">
        Already have an account? <a href="/sign-in">Sign in</a>
      </p>
    </form>
  )
}
