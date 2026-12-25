"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { AdminShell } from "@/components/admin-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import { BOOKING_STATUSES, bookingStatusLabel } from "@/lib/booking-validation"

const TABS = [
  ["all", "All"],
  ...BOOKING_STATUSES.map((status) => [status, bookingStatusLabel(status)]),
]
const PAGE_SIZE = 15

function normalizeStatusParam(raw) {
  return raw && BOOKING_STATUSES.includes(raw) ? raw : "all"
}

function emptyCounts() {
  const base = { all: 0 }
  for (const status of BOOKING_STATUSES) base[status] = 0
  return base
}

function AdminBookingsInner() {
  const toast = useToast()
  const searchParams = useSearchParams()

  const [filter, setFilter] = React.useState(() =>
    normalizeStatusParam(searchParams.get("status")),
  )
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState({
    bookings: [],
    counts: emptyCounts(),
    total: 0,
    pages: 1,
  })
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError("")
    try {
      const qs = new URLSearchParams({
        scope: "admin",
        page: String(page),
        limit: String(PAGE_SIZE),
      })
      if (filter && filter !== "all") {
        qs.set("status", filter)
      }
      const res = await authedApi(`/api/bookings?${qs.toString()}`)
      if (id !== requestId.current) return
      setData({
        bookings: Array.isArray(res.bookings) ? res.bookings : [],
        counts: res.counts ? { ...emptyCounts(), ...res.counts } : emptyCounts(),
        total: res.total || 0,
        pages: Math.max(1, res.pages || 1),
      })
    } catch (err) {
      if (id !== requestId.current) return
      const msg = err.message || "Could not load bookings."
      setError(msg)
      toast.error(msg)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [filter, page, toast])

  React.useEffect(() => {
    load()
  }, [load])

  function pickStatus(next) {
    setFilter(next)
    setPage(1)
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/admin">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Bookings</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Admin dashboard</p>
          <h1>All bookings</h1>
          <p className="page-sub">
            Platform-wide view of every repair request, customer, technician, and payment state.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Filter bookings by status">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={`tab${filter === key ? " tab-active" : ""}`}
            onClick={() => pickStatus(key)}
          >
            {label} <span className="tab-count">{data.counts[key] ?? 0}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="state">Loading bookings…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : data.bookings.length === 0 ? (
        <div className="state">
          <p>
            No {filter === "all" ? "" : `${bookingStatusLabel(filter).toLowerCase()} `}bookings
            found.
          </p>
          {filter !== "all" ? (
            <button type="button" className="btn-ghost btn-sm" onClick={() => pickStatus("all")}>
              Show all
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <p className="result-count">
            {data.total} booking{data.total === 1 ? "" : "s"}
            {filter !== "all" ? ` · ${bookingStatusLabel(filter)}` : ""}
          </p>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Booking / Service</th>
                  <th>Customer</th>
                  <th>Technician</th>
                  <th>Preferred date</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Payment</th>
                </tr>
              </thead>
              <tbody>
                {data.bookings.map((item) => {
                  const paid = item.paymentStatus === "paid"
                  return (
                    <tr key={item._id}>
                      <td>
                        <strong className="table-title">{item.serviceTitle}</strong>
                        <span className="meta">
                          Ref {String(item._id).slice(-6).toUpperCase()} · {item.category}
                        </span>
                      </td>
                      <td>
                        <span>{item.customerName || "—"}</span>
                        <br />
                        <span className="meta">{item.customerEmail}</span>
                      </td>
                      <td>
                        <span>{item.technicianName || "—"}</span>
                        <br />
                        <span className="meta">{item.technicianEmail}</span>
                      </td>
                      <td className="meta">{formatDate(item.preferredDate)}</td>
                      <td className="table-price">
                        {item.finalAmount ? (
                          <>
                            {formatPrice(item.finalAmount)}
                            <br />
                            <span className="meta">base {formatPrice(item.basePrice)}</span>
                          </>
                        ) : (
                          <>
                            {formatPrice(item.basePrice)}
                            <br />
                            <span className="meta">estimate</span>
                          </>
                        )}
                      </td>
                      <td>
                        <span className={`badge badge-${item.status}`}>
                          {bookingStatusLabel(item.status)}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${paid ? "badge-paid" : "badge-unpaid"}`}>
                          {paid ? "Paid" : "Unpaid"}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {data.pages > 1 ? (
            <nav className="pagination" aria-label="Pagination">
              <button
                type="button"
                className="page-btn"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ← Previous
              </button>
              <span className="page-info">
                Page {page} of {data.pages}
              </span>
              <button
                type="button"
                className="page-btn"
                disabled={page >= data.pages}
                onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
              >
                Next →
              </button>
            </nav>
          ) : null}
        </>
      )}
    </>
  )
}

export default function AdminBookingsPage() {
  return (
    <AdminShell>
      <React.Suspense fallback={<div className="state">Loading bookings…</div>}>
        <AdminBookingsInner />
      </React.Suspense>
    </AdminShell>
  )
}
