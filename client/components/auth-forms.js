"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"

import { authClient } from "@/lib/auth-client"
import { PASSWORD_RULES, validateSignIn, validateSignUp } from "@/lib/validation"
import { roleHome, safeRedirectPath } from "@/lib/role-home"
import { useToast } from "@/components/toast"

/* ------------------------------------------------------------------ *
 * Shared email/password forms for /sign-in and /sign-up.
 *
 * - client validation via lib/validation.js (identical rules run on the
 *   server in app/api/auth/[...all]/route.js — the client is UX only)
 * - toasts for success + errors, inline messages for field problems
 * - redirects: intended destination preserved (?redirectTo=), each role
 *   lands on its own dashboard, already-signed-in visitors are sent away
 * - the role picker only offers customer | technician — 'admin' does not
 *   exist client-side at all (admins are seeded straight into MongoDB)
 * ------------------------------------------------------------------ */

function Field({ label, htmlFor, error, children }) {
  return (
    <label className="field" htmlFor={htmlFor}>
      <span>{label}</span>
      {children}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}

/** Live password-policy checklist (sign-up only). */
function PasswordRules({ value }) {
  return (
    <ul className="pw-rules" id="pw-rules">
      {PASSWORD_RULES.map((rule) => {
        const ok = rule.test(value)
        return (
          <li key={rule.id} className={ok ? "pw-rule-ok" : undefined}>
            <span aria-hidden="true">{ok ? "✓" : "○"}</span>
            {rule.label}
          </li>
        )
      })}
    </ul>
  )
}

function useAuthRedirect() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: session, isPending } = authClient.useSession()

  // Sanitised intended destination (set by AuthGuard when a login was
  // required), falling back to the signed-in user's own dashboard.
  const intended = safeRedirectPath(searchParams.get("redirectTo"))
  const sessionHome = roleHome(session?.user?.role)

  // Already signed in? Leave the auth page for the right dashboard.
  React.useEffect(() => {
    if (isPending || !session?.user) return
    router.replace(intended || sessionHome)
  }, [isPending, session, intended, sessionHome, router])

  return { intended, sessionHome, router }
}

export function SignInForm() {
  const { intended, router } = useAuthRedirect()
  const toast = useToast()
  const [values, setValues] = React.useState({ email: "", password: "" })
  const [errors, setErrors] = React.useState({})
  const [pending, setPending] = React.useState(false)

  function setField(field) {
    return (event) => {
      const value = event.target.value
      setValues((v) => ({ ...v, [field]: value }))
      setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()

    // Client-side validation (server repeats it — never trust the client).
    const check = validateSignIn(values)
    if (!check.ok) {
      setErrors(check.fields)
      toast.error(check.message)
      return
    }
    setErrors({})
    setPending(true)
    try {
      const { data, error } = await authClient.signIn.email({
        email: check.data.email,
        password: values.password,
        rememberMe: true, // persistent cookie → stays signed in after restart
        callbackURL: intended || undefined,
      })
      if (error) {
        toast.error(error.message || "Invalid email or password.")
        return
      }
      toast.success("Signed in — welcome back!")
      // Refresh so server components pick up the new session cookie,
      // then navigate: intended destination first, own dashboard second.
      router.refresh()
      router.push(intended || roleHome(data?.user?.role))
    } catch {
      toast.error("Something went wrong. Please try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate>
      <h1>Welcome back</h1>
      <p className="auth-sub">Sign in to book repairs or manage your jobs.</p>

      <Field label="Email" htmlFor="signin-email" error={errors.email}>
        <input
          id="signin-email"
          className={`input${errors.email ? " input-invalid" : ""}`}
          type="email"
          name="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={values.email}
          onChange={setField("email")}
          aria-invalid={errors.email ? true : undefined}
        />
      </Field>

      <Field label="Password" htmlFor="signin-password" error={errors.password}>
        <input
          id="signin-password"
          className={`input${errors.password ? " input-invalid" : ""}`}
          type="password"
          name="password"
          autoComplete="current-password"
          required
          placeholder="Your password"
          value={values.password}
          onChange={setField("password")}
          aria-invalid={errors.password ? true : undefined}
        />
      </Field>

      <button className="btn-primary btn-block" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="auth-alt">
        New to FixMate?{" "}
        <Link href={intended ? `/sign-up?redirectTo=${encodeURIComponent(intended)}` : "/sign-up"}>
          Create an account
        </Link>
      </p>
    </form>
  )
}

export function SignUpForm() {
  const { intended, router } = useAuthRedirect()
  const toast = useToast()
  const [values, setValues] = React.useState({ name: "", email: "", password: "" })
  const [role, setRole] = React.useState("customer") // default: customer
  const [errors, setErrors] = React.useState({})
  const [pending, setPending] = React.useState(false)

  function setField(field) {
    return (event) => {
      const value = event.target.value
      setValues((v) => ({ ...v, [field]: value }))
      setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()

    // Client-side validation (server repeats it — never trust the client).
    const check = validateSignUp({ ...values, role })
    if (!check.ok) {
      setErrors(check.fields)
      toast.error(check.message)
      return
    }
    setErrors({})
    setPending(true)
    try {
      const { data, error } = await authClient.signUp.email({
        name: check.data.name,
        email: check.data.email,
        password: check.data.password,
        // customer | technician — the server normalises this too and the
        // databaseHooks coerce a third time (admin is impossible either way).
        role: check.data.role,
        callbackURL: intended || undefined,
      })
      if (error) {
        toast.error(error.message || "Something went wrong. Please try again.")
        return
      }
      // Sign-up signs the user in (session cookie) — refresh then enter.
      toast.success("Account created — welcome to FixMate!")
      router.refresh()
      router.push(intended || roleHome(data?.user?.role || role))
    } catch {
      toast.error("Something went wrong. Please try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate>
      <h1>Create your account</h1>
      <p className="auth-sub">Join FixMate as a customer or a technician.</p>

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

      <Field label="Full name" htmlFor="signup-name" error={errors.name}>
        <input
          id="signup-name"
          className={`input${errors.name ? " input-invalid" : ""}`}
          type="text"
          name="name"
          autoComplete="name"
          required
          placeholder="Your name"
          value={values.name}
          onChange={setField("name")}
          aria-invalid={errors.name ? true : undefined}
        />
      </Field>

      <Field label="Email" htmlFor="signup-email" error={errors.email}>
        <input
          id="signup-email"
          className={`input${errors.email ? " input-invalid" : ""}`}
          type="email"
          name="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={values.email}
          onChange={setField("email")}
          aria-invalid={errors.email ? true : undefined}
        />
      </Field>

      <Field label="Password" htmlFor="signup-password" error={errors.password}>
        <input
          id="signup-password"
          className={`input${errors.password ? " input-invalid" : ""}`}
          type="password"
          name="password"
          autoComplete="new-password"
          required
          aria-describedby="pw-rules"
          placeholder="6+ characters, upper & lower case"
          value={values.password}
          onChange={setField("password")}
          aria-invalid={errors.password ? true : undefined}
        />
        <PasswordRules value={values.password} />
      </Field>

      <button className="btn-primary btn-block" type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Sign up"}
      </button>
      <p className="auth-alt">
        Already have an account?{" "}
        <Link href={intended ? `/sign-in?redirectTo=${encodeURIComponent(intended)}` : "/sign-in"}>
          Sign in
        </Link>
      </p>
    </form>
  )
}
