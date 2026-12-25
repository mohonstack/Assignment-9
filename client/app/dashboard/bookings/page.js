"use client"

import * as React from "react"
import Link from "next/link"

import { AuthGuard } from "@/components/auth-guard"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import { BOOKING_STATUSES, bookingStatusLabel } from "@/lib/booking-validation"

/**
 * Customer → My bookings.
 *
 * Lists ONLY the signed-in customer's own requests: the API pins the query
 * to `req.user.email` (GET /api/bookings?scope=customer), so no client input
 * can widen it. Every call is JWT-authenticated; the AuthGuard is UX only —
 * the Express role middleware is the security boundary.
 *
 * Rules surfaced in the UI:
 *   - a booking starts "Requested" with paymentStatus "unpaid"
 *   - customers can cancel ONLY while the status is still "requested";
 *     the Cancel button is hidden for every other status (and the API
 *     refuses with 409 anyway)
 *   - one active request per service — enforced by POST /api/bookings
 */

const TABS = [
  ["all", "All"],
  ...BOOKING_STATUSES.map((status) => [status, bookingStatusLabel(status)]),
]

function BookingBadge({ status }) {
  return <span className={`badge badge-${status}`}>{bookingStatusLabel(status)}</span>
}

function PaymentBadge({ status }) {
  const paid = status === "paid"
  return <span className={`badge ${paid ? "badge-paid" : "badge-unpaid"}`}>{paid ? "Paid" : "Unpaid"}</span>
}

function statusHint(item) {
  switch (item.status) {
    case "requested":
      return {
        tone: "",
        text: `Waiting for ${item.technicianName || "the technician"} to accept. You can cancel while it is still requested.`,
      }
    case "accepted":
      return {
        tone: " hint-info",
        text: `${item.technicianName || "The technician"} accepted your request and will contact you at ${item.customerPhone}.`,
      }
    case "in-progress":
      return { tone: " hint-info", text: "The technician is working on this repair." }
    case "completed":
      return {
        tone: " hint-success",
        text: `Repair completed — final amount ${formatPrice(item.finalAmount ?? item.basePrice)}.`,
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

function MyBookings() {
  const toast = useToast()
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState("")
  const [filter, setFilter] = React.useState("all")
  const [busyId, setBusyId] = React.useState(null)

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    // Out-of-order guard: an older response must never overwrite newer data.
    const id = ++requestId.current
    setLoading(true)
    setLoadError("")
    try {
      const data = await authedApi("/api/bookings?scope=customer&limit=100")
      if (id !== requestId.current) return
      setItems(Array.isArray(data.bookings) ? data.bookings : [])
    } catch (err) {
      if (id !== requestId.current) return
      setLoadError(err.message || "Could not load your bookings.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const counts = React.useMemo(() => {
    const base = { all: items.length }
    for (const status of BOOKING_STATUSES) base[status] = 0
    for (const item of items) {
      if (item.status in base) base[item.status] += 1
    }
    return base
  }, [items])

  const visible = filter === "all" ? items : items.filter((item) => item.status === filter)

  async function handleCancel(item) {
    const confirmed = window.confirm(
      `Cancel your request for “${item.serviceTitle}”? This cannot be undone.`,
    )
    if (!confirmed) return

    setBusyId(item._id)
    try {
      const res = await authedApi(`/api/bookings/${item._id}/cancel`, { method: "PATCH" })
      setItems((list) => list.map((b) => (b._id === item._id ? res.booking : b)))
      // A cancelled booking no longer belongs to the "Requested" tab — return
      // to All so the row stays visible with its new Cancelled badge.
      setFilter("all")
      toast.success(res.message || "Booking cancelled.")
    } catch (err) {
      toast.error(err.message || "Could not cancel this booking.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="section">
      <div className="container-page">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/dashboard">Dashboard</Link>
          <span aria-hidden="true">/</span>
          <span className="breadcrumb-current">My bookings</span>
        </nav>

        <div className="page-head">
          <div>
            <p className="section-eyebrow">Customer dashboard</p>
            <h1>My bookings</h1>
            <p className="page-sub">
              Every repair request you have submitted. You can cancel a request only while the
              technician has not accepted it yet.
            </p>
          </div>
          <Link href="/services" className="btn-primary">
            Browse services
          </Link>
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
            <button type="button" className="btn-ghost btn-sm" onClick={load}>
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="state">
            <p>You haven&apos;t requested any repairs yet.</p>
            <p className="meta">
              Find an approved service and send a repair request — it only takes a minute.
            </p>
            <Link href="/services" className="btn-primary btn-sm">
              Browse services
            </Link>
          </div>
        ) : visible.length === 0 ? (
          <div className="state">
            No {filter === "all" ? "" : `${bookingStatusLabel(filter).toLowerCase()} `}bookings right
            now.{" "}
            <button type="button" className="link-btn" onClick={() => setFilter("all")}>
              Show all
            </button>
          </div>
        ) : (
          <ul className="service-rows">
            {visible.map((item) => {
              const busy = busyId === item._id
              const hint = statusHint(item)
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
                      {item.category} · {formatPrice(item.basePrice)} base price · Technician:{" "}
                      {item.technicianName}
                    </p>
                    <p className="meta">
                      Preferred date: <strong>{formatDate(item.preferredDate)}</strong> · Requested{" "}
                      {formatDate(item.createdAt)}
                    </p>
                    <p className="meta">
                      Service address: {item.address} · Phone: {item.customerPhone}
                    </p>
                    <p className="booking-desc">{item.problemDescription}</p>
                    {hint ? (
                      <p className={`hint${hint.tone}`}>{hint.text}</p>
                    ) : null}
                  </div>

                  <div className="service-row-side">
                    <span className="meta booking-ref">
                      Ref {String(item._id).slice(-6).toUpperCase()}
                    </span>
                    {item.status === "requested" ? (
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={() => handleCancel(item)}
                        disabled={busy}
                      >
                        {busy ? "Cancelling…" : "Cancel request"}
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </main>
  )
}

export default function DashboardBookingsPage() {
  return (
    <AuthGuard roles={["customer"]}>
      <MyBookings />
    </AuthGuard>
  )
}
