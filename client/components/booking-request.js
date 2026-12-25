"use client"

import * as React from "react"
import Link from "next/link"

import { authClient } from "@/lib/auth-client"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import { roleHome } from "@/lib/role-home"
import { useToast } from "@/components/toast"
import {
  ACTIVE_BOOKING_STATUSES,
  EMPTY_BOOKING,
  MIN_PROBLEM_LENGTH,
  bookingStatusLabel,
  problemCharsNeeded,
  todayInputValue,
  validateBooking,
} from "@/lib/booking-validation"

/* ------------------------------------------------------------------ *
 * "Request this repair" card (public service details page).
 *
 * Rules surfaced in the UI:
 *   - only signed-in CUSTOMER accounts can send a request; visitors get a
 *     sign-in link that returns to this service, technicians/admins are
 *     pointed at their own dashboard (the API rejects them with 403 anyway)
 *   - a customer may hold only ONE active request per service, so an
 *     existing active booking replaces the form with a link to My bookings
 *   - the server writes status ("requested"), paymentStatus ("unpaid") and
 *     every service/technician snapshot field — the form only sends the
 *     customer's own five inputs (serviceId + 4 request fields)
 * ------------------------------------------------------------------ */
export function BookingRequest({ service }) {
  const toast = useToast()
  const { data: session, isPending: sessionPending } = authClient.useSession()
  const user = session?.user
  const role = user?.role || "customer"

  const [values, setValues] = React.useState(EMPTY_BOOKING)
  const [errors, setErrors] = React.useState({})
  const [formError, setFormError] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [submitted, setSubmitted] = React.useState(null)
  const [minDate, setMinDate] = React.useState("")
  const [active, setActive] = React.useState({ state: "loading", booking: null })

  const checkId = React.useRef(0)

  // "Today" is calculated in the browser so <input type="date" min> follows
  // the visitor's local calendar (and stays stable across SSR hydration).
  React.useEffect(() => {
    setMinDate(todayInputValue())
  }, [])

  // Convenience prefill from the account profile — the customer can edit it.
  React.useEffect(() => {
    if (!user) return
    const profilePhone = typeof user.phone === "string" ? user.phone : ""
    setValues((v) => (v.phone || !profilePhone ? v : { ...v, phone: profilePhone }))
  }, [user])

  // Does this customer already have an active request for this service?
  // Best-effort UX check — the API still rejects duplicates with 409.
  React.useEffect(() => {
    if (!user || role !== "customer") {
      setActive({ state: "idle", booking: null })
      return
    }
    const id = ++checkId.current
    setActive({ state: "loading", booking: null })
    authedApi("/api/bookings?scope=customer&limit=100")
      .then((data) => {
        if (id !== checkId.current) return
        const list = Array.isArray(data?.bookings) ? data.bookings : []
        const existing = list.find(
          (b) =>
            String(b.serviceId) === String(service._id) &&
            ACTIVE_BOOKING_STATUSES.includes(b.status),
        )
        setActive({ state: existing ? "active" : "idle", booking: existing || null })
      })
      .catch(() => {
        if (id === checkId.current) setActive({ state: "idle", booking: null })
      })
  }, [user, role, service._id])

  function setField(field) {
    return (event) => {
      const value = event.target.value
      setValues((v) => ({ ...v, [field]: value }))
      setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))
      if (formError) setFormError("")
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError("")

    // Client-side validation mirrors the server schema (UX only).
    const check = validateBooking({ ...values, serviceId: service._id })
    if (!check.ok) {
      setErrors(check.fields)
      toast.error(check.message)
      return
    }
    setErrors({})
    setPending(true)
    try {
      const res = await authedApi("/api/bookings", { method: "POST", body: check.data })
      setSubmitted(res.booking)
      toast.success(res.message || "Repair request submitted.")
    } catch (err) {
      if (err.status === 409) {
        setActive({ state: "active", booking: null })
        toast.error(err.message || "You already have an active request for this service.")
      } else {
        const message = err.message || "Could not submit your request. Please try again."
        setFormError(message)
        toast.error(message)
      }
    } finally {
      setPending(false)
    }
  }

  const here = `/services/${service._id}`
  const signInHref = `/sign-in?redirectTo=${encodeURIComponent(here)}`
  const signUpHref = `/sign-up?redirectTo=${encodeURIComponent(here)}`

  const descLength = values.problemDescription.trim().length
  const needed = problemCharsNeeded(values.problemDescription)
  const busy = pending

  return (
    <section className="detail-card booking-card" aria-labelledby="booking-title">
      <h2 className="detail-heading" id="booking-title">
        Request this repair
      </h2>

      {sessionPending ? (
        <p className="meta">Checking your account…</p>
      ) : !user ? (
        <>
          <p className="booking-copy">
            Sign in with a customer account to send a repair request to{" "}
            {service.technicianName || "the technician"}.
          </p>
          <div className="booking-actions">
            <Link href={signInHref} className="btn-primary btn-block">
              Sign in to request
            </Link>
            <p className="meta booking-alt">
              New to FixMate?{" "}
              <Link href={signUpHref} className="link-btn">
                Create an account
              </Link>
            </p>
          </div>
        </>
      ) : role !== "customer" ? (
        <>
          <p className="booking-copy">
            Only customer accounts can request services. You are signed in as{" "}
            <strong>{role}</strong>.
          </p>
          <Link href={roleHome(role)} className="btn-ghost btn-sm">
            Go to your dashboard
          </Link>
        </>
      ) : submitted ? (
        <div className="booking-success" role="status">
          <span className="booking-success-icon" aria-hidden="true">
            ✓
          </span>
          <p className="booking-success-title">Request sent!</p>
          <p className="meta">
            Your request for <strong>{submitted.serviceTitle}</strong> was sent to{" "}
            {submitted.technicianName}. Preferred date: {formatDate(submitted.preferredDate)}.
          </p>
          <div className="row-actions">
            <Link href="/dashboard/customer/bookings" className="btn-primary btn-sm">
              View my bookings
            </Link>
            <Link href="/services" className="btn-ghost btn-sm">
              Browse more services
            </Link>
          </div>
        </div>
      ) : active.state === "loading" ? (
        <p className="meta">Checking your requests for this service…</p>
      ) : active.state === "active" ? (
        <div className="booking-notice">
          <p className="booking-notice-title">
            You already have an active request for this service
            {active.booking ? ` (${bookingStatusLabel(active.booking.status)})` : ""}.
          </p>
          {active.booking?.preferredDate ? (
            <p className="meta">Preferred date: {formatDate(active.booking.preferredDate)}</p>
          ) : null}
          <Link href="/dashboard/customer/bookings" className="btn-ghost btn-sm">
            Manage my bookings
          </Link>
        </div>
      ) : (
        <form className="booking-form" onSubmit={handleSubmit} noValidate>
          <p className="booking-lead">
            <span className="booking-price">{formatPrice(service.basePrice)}</span> starting
            price · {service.technicianName}
          </p>

          {formError ? (
            <p className="form-error" role="alert">
              {formError}
            </p>
          ) : null}

          <label className="field" htmlFor="booking-phone">
            <span>Phone number</span>
            <input
              id="booking-phone"
              className={`input${errors.phone ? " input-invalid" : ""}`}
              type="tel"
              name="phone"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+880 1712-345678"
              value={values.phone}
              onChange={setField("phone")}
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? "booking-phone-error" : undefined}
            />
            {errors.phone && (
              <span id="booking-phone-error" className="field-error" role="alert">
                {errors.phone}
              </span>
            )}
          </label>

          <label className="field" htmlFor="booking-address">
            <span>Service address</span>
            <input
              id="booking-address"
              className={`input${errors.address ? " input-invalid" : ""}`}
              type="text"
              name="address"
              autoComplete="street-address"
              placeholder="House 12, Road 7, Uttara, Dhaka"
              value={values.address}
              onChange={setField("address")}
              aria-invalid={errors.address ? true : undefined}
              aria-describedby={errors.address ? "booking-address-error" : undefined}
            />
            {errors.address && (
              <span id="booking-address-error" className="field-error" role="alert">
                {errors.address}
              </span>
            )}
          </label>

          <label className="field" htmlFor="booking-date">
            <span>Preferred date</span>
            <input
              id="booking-date"
              className={`input${errors.preferredDate ? " input-invalid" : ""}`}
              type="date"
              name="preferredDate"
              min={minDate || undefined}
              value={values.preferredDate}
              onChange={setField("preferredDate")}
              aria-invalid={errors.preferredDate ? true : undefined}
              aria-describedby={errors.preferredDate ? "booking-date-error" : undefined}
            />
            {errors.preferredDate && (
              <span id="booking-date-error" className="field-error" role="alert">
                {errors.preferredDate}
              </span>
            )}
          </label>

          <label className="field" htmlFor="booking-problem">
            <span>Problem description</span>
            <textarea
              id="booking-problem"
              className={`input textarea${errors.problemDescription ? " input-invalid" : ""}`}
              name="problemDescription"
              rows={4}
              placeholder="Tell the technician what's wrong, when it started and anything they should bring…"
              value={values.problemDescription}
              onChange={setField("problemDescription")}
              aria-invalid={errors.problemDescription ? true : undefined}
              aria-describedby="booking-problem-hint"
            />
            <span
              id="booking-problem-hint"
              className={`field-hint${needed > 0 ? " field-hint-warn" : ""}`}
              aria-live="polite"
            >
              {needed > 0
                ? `${descLength}/${MIN_PROBLEM_LENGTH} characters minimum`
                : `${descLength} characters`}
            </span>
            {errors.problemDescription && (
              <span className="field-error" role="alert">
                {errors.problemDescription}
              </span>
            )}
          </label>

          <button className="btn-primary btn-block" type="submit" disabled={busy}>
            {pending ? "Submitting request…" : "Submit repair request"}
          </button>
          <p className="meta booking-note">
            No payment is taken now — the technician reviews your request first.
          </p>
        </form>
      )}
    </section>
  )
}
