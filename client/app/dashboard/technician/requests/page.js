"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { TechnicianShell } from "@/components/technician-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import {
  BOOKING_STATUSES,
  allowedNextStatuses,
  bookingStatusLabel,
  isTerminalBookingStatus,
  validateFinalAmount,
} from "@/lib/booking-validation"

/**
 * Technician → Booking requests.
 *
 * Lists bookings assigned to the signed-in technician only (pinned to
 * `req.user.email` on the server via GET /api/bookings?scope=technician).
 *
 * Strict state transitions (mirrored from & enforced by the server):
 *   requested   -> accepted | rejected
 *   accepted    -> in-progress
 *   in-progress -> completed (requires finalAmount > 0)
 *   rejected / cancelled / completed -> NO actions
 */

const TABS = [
  ["all", "All"],
  ...BOOKING_STATUSES.map((status) => [status, bookingStatusLabel(status)]),
]

function normalizeStatusParam(raw) {
  return raw && BOOKING_STATUSES.includes(raw) ? raw : "all"
}

function emptyCounts() {
  const base = { all: 0 }
  for (const status of BOOKING_STATUSES) base[status] = 0
  return base
}

function BookingBadge({ status }) {
  return <span className={`badge badge-${status}`}>{bookingStatusLabel(status)}</span>
}

function PaymentBadge({ status }) {
  const paid = status === "paid"
  return (
    <span className={`badge ${paid ? "badge-paid" : "badge-unpaid"}`}>
      {paid ? "Paid" : "Unpaid"}
    </span>
  )
}

function statusHint(item) {
  switch (item.status) {
    case "requested":
      return {
        tone: "",
        text: "New request — accept to schedule this job or reject if you cannot take it.",
      }
    case "accepted":
      return {
        tone: " hint-info",
        text: "Accepted — start the job once you begin working on the repair.",
      }
    case "in-progress":
      return {
        tone: " hint-info",
        text: "In progress — mark completed with the final amount (> 0) once finished.",
      }
    case "completed":
      return {
        tone: " hint-success",
        text: `Completed — final amount ${formatPrice(item.finalAmount)}. No further actions.`,
      }
    case "cancelled":
      return {
        tone: " hint-muted",
        text: "Cancelled by the customer. No further actions.",
      }
    case "rejected":
      return {
        tone: " hint-danger",
        text: "You rejected this request. No further actions.",
      }
    default:
      return null
  }
}

function CompleteJobModal({ booking, busy, onClose, onConfirm }) {
  const [amount, setAmount] = React.useState(
    booking?.basePrice > 0 ? String(booking.basePrice) : "",
  )
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape" && !busy) onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose, busy])

  function handleSubmit(event) {
    event.preventDefault()
    const check = validateFinalAmount(amount)
    if (!check.ok) {
      setError(check.message)
      return
    }
    setError("")
    onConfirm(check.value)
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="complete-job-title">
        <div className="modal-head">
          <div>
            <h2 id="complete-job-title">Complete job</h2>
            <p className="meta">
              {booking.serviceTitle} · {booking.customerName || booking.customerEmail}
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label="Close dialog"
            onClick={onClose}
            disabled={busy}
          >
            ×
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit} noValidate>
          <div className="modal-scroll">
            <p className="booking-lead">
              Base price estimate: <strong>{formatPrice(booking.basePrice)}</strong>. Enter the
              final amount billed for this repair (must be greater than 0).
            </p>

            <label className="field" htmlFor="complete-final-amount">
              <span>Final amount (USD)</span>
              <input
                id="complete-final-amount"
                className={`input${error ? " input-invalid" : ""}`}
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                placeholder="e.g. 65"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value)
                  if (error) setError("")
                }}
                aria-invalid={error ? true : undefined}
                autoFocus
                disabled={busy}
              />
              {error ? (
                <span className="field-error" role="alert">
                  {error}
                </span>
              ) : (
                <span className="field-hint">
                  Once completed, this job cannot be modified further.
                </span>
              )}
            </label>
          </div>

          <div className="modal-foot">
            <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn-success" disabled={busy}>
              {busy ? "Completing…" : "Confirm completion"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function TechnicianRequestsInner() {
  const toast = useToast()
  const searchParams = useSearchParams()
  const initialStatus = normalizeStatusParam(searchParams.get("status"))

  const [filter, setFilter] = React.useState(initialStatus)
  const [items, setItems] = React.useState([])
  const [counts, setCounts] = React.useState(emptyCounts)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState("")
  const [busyId, setBusyId] = React.useState(null)
  const [completing, setCompleting] = React.useState(null) // null | booking object

  const requestId = React.useRef(0)

  const load = React.useCallback(async (statusFilter) => {
    const id = ++requestId.current
    setLoading(true)
    setLoadError("")
    try {
      const qs = new URLSearchParams({ scope: "technician", limit: "100" })
      if (statusFilter && statusFilter !== "all") {
        qs.set("status", statusFilter)
      }
      const data = await authedApi(`/api/bookings?${qs.toString()}`)
      if (id !== requestId.current) return
      setItems(Array.isArray(data.bookings) ? data.bookings : [])
      setCounts(data.counts ? { ...emptyCounts(), ...data.counts } : emptyCounts())
    } catch (err) {
      if (id !== requestId.current) return
      setLoadError(err.message || "Could not load your booking requests.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load(filter)
  }, [filter, load])

  async function transitionBooking(item, nextStatus, extraBody = {}) {
    setBusyId(item._id)
    try {
      const res = await authedApi(`/api/bookings/${item._id}/status`, {
        method: "PATCH",
        body: { status: nextStatus, ...extraBody },
      })
      toast.success(res.message || `Booking marked ${bookingStatusLabel(nextStatus)}.`)
      if (nextStatus === "completed") {
        setCompleting(null)
      }
      // Reload from server so filtered rows & tab counts stay 100% accurate.
      await load(filter)
    } catch (err) {
      toast.error(err.message || "Could not update this booking.")
      if (err.status === 409) {
        // State changed server-side (e.g. customer cancelled) — refresh list.
        setCompleting(null)
        await load(filter)
      }
    } finally {
      setBusyId(null)
    }
  }

  function handleReject(item) {
    if (
      !window.confirm(
        `Reject request for “${item.serviceTitle}” from ${item.customerName || item.customerEmail}? This cannot be undone.`,
      )
    ) {
      return
    }
    transitionBooking(item, "rejected")
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/technician">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Requests</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Technician dashboard</p>
          <h1>Booking requests</h1>
          <p className="page-sub">
            Bookings assigned to your services only. Advance jobs in order:{" "}
            <strong>requested → accepted / rejected → in-progress → completed</strong>.
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => load(filter)}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Filter requests by status">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={`tab${filter === key ? " tab-active" : ""}`}
            onClick={() => setFilter(key)}
          >
            {label} <span className="tab-count">{counts[key] ?? 0}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="state">Loading booking requests…</div>
      ) : loadError ? (
        <div className="state error">
          <p>{loadError}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={() => load(filter)}>
            Try again
          </button>
        </div>
      ) : counts.all === 0 ? (
        <div className="state">
          <p>No booking requests assigned to you yet.</p>
          <p className="meta">
            When customers book your approved services, their requests will appear here.
          </p>
          <Link href="/dashboard/technician/my-services" className="btn-primary btn-sm">
            View my services
          </Link>
        </div>
      ) : items.length === 0 ? (
        <div className="state">
          No {filter === "all" ? "" : `${bookingStatusLabel(filter).toLowerCase()} `}requests right
          now.{" "}
          <button type="button" className="link-btn" onClick={() => setFilter("all")}>
            Show all
          </button>
        </div>
      ) : (
        <ul className="service-rows">
          {items.map((item) => {
            const busy = busyId === item._id
            const hint = statusHint(item)
            const allowed = allowedNextStatuses(item.status)
            const terminal = isTerminalBookingStatus(item.status)

            return (
              <li key={item._id} className="service-row booking-row">
                <div className="service-row-thumb">
                  {item.serviceImage ? (
                    <img src={item.serviceImage} alt="" loading="lazy" />
                  ) : (
                    <span className="img-fallback">No image</span>
                  )}
                </div>

                <div className="service-row-main">
                  <div className="service-row-title">
                    <span>{item.serviceTitle}</span>
                    <BookingBadge status={item.status} />
                    <PaymentBadge status={item.paymentStatus} />
                  </div>
                  <p className="meta">
                    {item.category} · Base price: {formatPrice(item.basePrice)}
                    {item.finalAmount ? (
                      <>
                        {" "}
                        · Final: <strong>{formatPrice(item.finalAmount)}</strong>
                      </>
                    ) : null}
                  </p>
                  <p className="meta">
                    Customer: <strong>{item.customerName || "—"}</strong> ({item.customerEmail}) ·
                    Phone: {item.customerPhone}
                  </p>
                  <p className="meta">
                    Address: {item.address} · Preferred date:{" "}
                    <strong>{formatDate(item.preferredDate)}</strong> · Requested{" "}
                    {formatDate(item.createdAt)}
                  </p>
                  <p className="booking-desc">{item.problemDescription}</p>
                  {hint ? <p className={`hint${hint.tone}`}>{hint.text}</p> : null}
                </div>

                <div className="service-row-side">
                  <span className="meta booking-ref">
                    Ref {String(item._id).slice(-6).toUpperCase()}
                  </span>

                  {!terminal && allowed.length > 0 ? (
                    <div className="row-actions">
                      {allowed.includes("accepted") && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => transitionBooking(item, "accepted")}
                          disabled={busy}
                        >
                          {busy ? "Updating…" : "Accept"}
                        </button>
                      )}
                      {allowed.includes("rejected") && (
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          onClick={() => handleReject(item)}
                          disabled={busy}
                        >
                          {busy ? "Updating…" : "Reject"}
                        </button>
                      )}
                      {allowed.includes("in-progress") && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => transitionBooking(item, "in-progress")}
                          disabled={busy}
                        >
                          {busy ? "Updating…" : "Start job"}
                        </button>
                      )}
                      {allowed.includes("completed") && (
                        <button
                          type="button"
                          className="btn-success btn-sm"
                          onClick={() => setCompleting(item)}
                          disabled={busy}
                        >
                          Complete job
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {completing ? (
        <CompleteJobModal
          booking={completing}
          busy={busyId === completing._id}
          onClose={() => {
            if (!busyId) setCompleting(null)
          }}
          onConfirm={(finalAmount) =>
            transitionBooking(completing, "completed", { finalAmount })
          }
        />
      ) : null}
    </>
  )
}

export default function TechnicianRequestsPage() {
  return (
    <TechnicianShell>
      <React.Suspense fallback={<div className="state">Loading booking requests…</div>}>
        <TechnicianRequestsInner />
      </React.Suspense>
    </TechnicianShell>
  )
}
