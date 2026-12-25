"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { CustomerShell } from "@/components/customer-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import { BOOKING_STATUSES, bookingStatusLabel } from "@/lib/booking-validation"

/**
 * Customer → My bookings.
 *
 * Lists ONLY the signed-in customer's own requests: the API pins every query
 * to `req.user.email` (GET /api/bookings?scope=customer).
 *
 * Rules surfaced in the UI (and enforced on the server):
 *   - Cancel button is rendered ONLY when status === "requested", with a
 *     confirmation modal (PATCH /api/bookings/:id/cancel)
 *   - Pay Now button is rendered ONLY when status === "completed" AND
 *     paymentStatus === "unpaid" (POST /api/payments/checkout)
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
        text: `Waiting for ${item.technicianName || "the technician"} to respond. You can cancel while it is still requested.`,
      }
    case "accepted":
      return {
        tone: " hint-info",
        text: `${item.technicianName || "The technician"} accepted your request and may reach you at ${item.customerPhone}.`,
      }
    case "in-progress":
      return { tone: " hint-info", text: "The technician is currently working on this repair." }
    case "completed":
      return item.paymentStatus === "paid"
        ? {
            tone: " hint-success",
            text: `Completed and paid — final amount ${formatPrice(item.finalAmount ?? item.basePrice)}.`,
          }
        : {
            tone: " hint-success",
            text: `Repair completed — final amount ${formatPrice(item.finalAmount ?? item.basePrice)}. Complete payment to finish.`,
          }
    case "cancelled":
      return { tone: " hint-muted", text: "You cancelled this request." }
    case "rejected":
      return {
        tone: " hint-danger",
        text: `${item.technicianName || "The technician"} declined this request. You can request the service again anytime.`,
      }
    default:
      return null
  }
}

function CancelBookingModal({ booking, busy, onClose, onConfirm }) {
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

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div
        className="modal modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-booking-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="cancel-booking-title">Cancel repair request?</h2>
            <p className="meta">Ref {String(booking._id).slice(-6).toUpperCase()}</p>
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

        <div className="modal-body">
          <div className="modal-scroll">
            <p className="booking-copy">
              Are you sure you want to cancel your request for{" "}
              <strong>{booking.serviceTitle}</strong> with{" "}
              <strong>{booking.technicianName || "the technician"}</strong>?
            </p>
            <p className="meta">
              This action cannot be undone. You can submit a new request for this service later if
              needed.
            </p>
          </div>

          <div className="modal-foot">
            <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>
              Keep request
            </button>
            <button type="button" className="btn-danger" onClick={onConfirm} disabled={busy}>
              {busy ? "Cancelling…" : "Yes, cancel request"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function CustomerBookingsInner() {
  const toast = useToast()
  const searchParams = useSearchParams()
  const initialStatus = normalizeStatusParam(searchParams.get("status"))

  const [filter, setFilter] = React.useState(initialStatus)
  const [items, setItems] = React.useState([])
  const [counts, setCounts] = React.useState(emptyCounts)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState("")
  const [busyId, setBusyId] = React.useState(null)
  const [cancelling, setCancelling] = React.useState(null) // null | booking object

  const requestId = React.useRef(0)

  const load = React.useCallback(async (statusFilter) => {
    const id = ++requestId.current
    setLoading(true)
    setLoadError("")
    try {
      const qs = new URLSearchParams({ scope: "customer", limit: "100" })
      if (statusFilter && statusFilter !== "all") {
        qs.set("status", statusFilter)
      }
      const data = await authedApi(`/api/bookings?${qs.toString()}`)
      if (id !== requestId.current) return
      setItems(Array.isArray(data.bookings) ? data.bookings : [])
      setCounts(data.counts ? { ...emptyCounts(), ...data.counts } : emptyCounts())
    } catch (err) {
      if (id !== requestId.current) return
      setLoadError(err.message || "Could not load your bookings.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load(filter)
  }, [filter, load])

  async function handleConfirmCancel() {
    if (!cancelling) return
    const target = cancelling
    setBusyId(target._id)
    try {
      const res = await authedApi(`/api/bookings/${target._id}/cancel`, { method: "PATCH" })
      toast.success(res.message || "Booking cancelled.")
      setCancelling(null)
      await load(filter)
    } catch (err) {
      toast.error(err.message || "Could not cancel this booking.")
      if (err.status === 409) {
        setCancelling(null)
        await load(filter)
      }
    } finally {
      setBusyId(null)
    }
  }

  async function handlePayNow(item) {
    setBusyId(item._id)
    try {
      const res = await authedApi("/api/payments/checkout", {
        method: "POST",
        body: { bookingId: item._id },
      })
      if (res?.url) {
        window.location.assign(res.url)
        return
      }
      toast.success(res?.message || "Payment session started.")
    } catch (err) {
      toast.error(err.message || "Could not start payment right now.")
      if (err.status === 409) {
        await load(filter)
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/customer">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">My bookings</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Customer dashboard</p>
          <h1>My bookings</h1>
          <p className="page-sub">
            Every repair request tied to your account. Cancel requests while they are still{" "}
            <strong>requested</strong>, and pay once a job is <strong>completed</strong>.
          </p>
        </div>
        <div className="row-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => load(filter)}
            disabled={loading}
          >
            Refresh
          </button>
          <Link href="/services" className="btn-primary">
            Book a service
          </Link>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Filter bookings by status">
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
        <div className="state">Loading your bookings…</div>
      ) : loadError ? (
        <div className="state error">
          <p>{loadError}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={() => load(filter)}>
            Try again
          </button>
        </div>
      ) : counts.all === 0 ? (
        <div className="state">
          <p>You haven&apos;t requested any repairs yet.</p>
          <p className="meta">
            Find an approved service and send a repair request — it only takes a minute.
          </p>
          <Link href="/services" className="btn-primary btn-sm">
            Browse services
          </Link>
        </div>
      ) : items.length === 0 ? (
        <div className="state">
          No {filter === "all" ? "" : `${bookingStatusLabel(filter).toLowerCase()} `}bookings right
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
            const canCancel = item.status === "requested"
            const canPay = item.status === "completed" && item.paymentStatus === "unpaid"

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
                    <Link href={`/services/${item.serviceId}`} className="service-link">
                      {item.serviceTitle}
                    </Link>
                    <BookingBadge status={item.status} />
                    <PaymentBadge status={item.paymentStatus} />
                  </div>
                  <p className="meta">
                    {item.category} · Base price: {formatPrice(item.basePrice)}
                    {item.finalAmount ? (
                      <>
                        {" "}
                        · Final amount: <strong>{formatPrice(item.finalAmount)}</strong>
                      </>
                    ) : null}
                  </p>
                  <p className="meta">
                    Technician: <strong>{item.technicianName || "Assigned technician"}</strong>
                    {item.technicianEmail ? ` (${item.technicianEmail})` : ""}
                  </p>
                  <p className="meta">
                    Preferred date: <strong>{formatDate(item.preferredDate)}</strong> · Requested{" "}
                    {formatDate(item.createdAt)}
                  </p>
                  <p className="meta">
                    Address: {item.address} · Phone: {item.customerPhone}
                  </p>
                  <p className="booking-desc">{item.problemDescription}</p>
                  {hint ? <p className={`hint${hint.tone}`}>{hint.text}</p> : null}
                </div>

                <div className="service-row-side">
                  <span className="meta booking-ref">
                    Ref {String(item._id).slice(-6).toUpperCase()}
                  </span>

                  {canCancel ? (
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => setCancelling(item)}
                      disabled={busy}
                    >
                      Cancel request
                    </button>
                  ) : null}

                  {canPay ? (
                    <button
                      type="button"
                      className="btn-success btn-sm"
                      onClick={() => handlePayNow(item)}
                      disabled={busy}
                    >
                      {busy ? "Starting…" : "Pay Now"}
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {cancelling ? (
        <CancelBookingModal
          booking={cancelling}
          busy={busyId === cancelling._id}
          onClose={() => {
            if (!busyId) setCancelling(null)
          }}
          onConfirm={handleConfirmCancel}
        />
      ) : null}
    </>
  )
}

export default function CustomerBookingsPage() {
  return (
    <CustomerShell>
      <React.Suspense fallback={<div className="state">Loading your bookings…</div>}>
        <CustomerBookingsInner />
      </React.Suspense>
    </CustomerShell>
  )
}
