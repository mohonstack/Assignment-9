"use client"

import * as React from "react"
import Link from "next/link"

import { CustomerShell } from "@/components/customer-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { bookingStatusLabel } from "@/lib/booking-validation"
import { formatDate, formatPrice } from "@/lib/format"

function CustomerOverviewInner() {
  const toast = useToast()
  const [stats, setStats] = React.useState(null)
  const [recent, setRecent] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError("")
    try {
      const [statsRes, bookingsRes] = await Promise.all([
        authedApi("/api/customer/stats"),
        authedApi("/api/bookings?scope=customer&limit=5"),
      ])
      if (id !== requestId.current) return
      setStats(statsRes.stats || null)
      setRecent(Array.isArray(bookingsRes.bookings) ? bookingsRes.bookings : [])
    } catch (err) {
      if (id !== requestId.current) return
      const msg = err.message || "Could not load your dashboard overview."
      setError(msg)
      toast.error(msg)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    load()
  }, [load])

  const totalRequests = stats?.bookings?.total ?? 0
  const activeJobs = stats?.bookings?.active ?? 0
  const completedJobs = stats?.bookings?.completed ?? 0
  const requestedCount = stats?.bookings?.requested ?? 0
  const acceptedCount = stats?.bookings?.accepted ?? 0
  const inProgressCount = stats?.bookings?.inProgress ?? 0
  const unpaidCompleted = stats?.payments?.unpaidCompleted ?? 0
  const totalPaid = stats?.payments?.totalPaid ?? 0

  return (
    <>
      <div className="page-head">
        <div>
          <p className="section-eyebrow">Customer dashboard</p>
          <h1>Overview</h1>
          <p className="page-sub">
            Track your repair requests, manage bookings, and view your payment history.
          </p>
        </div>
        <div className="row-actions">
          <Link href="/dashboard/customer/bookings" className="btn-ghost">
            My bookings
          </Link>
          <Link href="/services" className="btn-primary">
            Book a service
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="state">Loading your dashboard…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <section className="stat-grid" aria-label="Overview statistics">
            <Link href="/dashboard/customer/bookings" className="stat-card">
              <span className="stat-label">Total requests</span>
              <strong className="stat-value">{totalRequests}</strong>
              <span className="stat-meta">All repair requests you have submitted</span>
            </Link>

            <Link
              href="/dashboard/customer/bookings?status=requested"
              className="stat-card stat-card-accent"
            >
              <span className="stat-label">Active jobs</span>
              <strong className="stat-value">{activeJobs}</strong>
              <span className="stat-meta">
                {requestedCount} requested · {acceptedCount} accepted · {inProgressCount} in
                progress
              </span>
            </Link>

            <Link
              href="/dashboard/customer/bookings?status=completed"
              className="stat-card stat-card-success"
            >
              <span className="stat-label">Completed jobs</span>
              <strong className="stat-value">{completedJobs}</strong>
              <span className="stat-meta">
                {unpaidCompleted > 0
                  ? `${unpaidCompleted} awaiting payment`
                  : "All completed jobs settled"}
              </span>
            </Link>
          </section>

          <section className="pipeline-strip" aria-label="Request summary">
            <Link href="/dashboard/customer/bookings?status=requested" className="pipeline-item">
              <span className="meta">Requested</span>
              <strong>{requestedCount}</strong>
            </Link>
            <Link href="/dashboard/customer/bookings?status=accepted" className="pipeline-item">
              <span className="meta">Accepted</span>
              <strong>{acceptedCount}</strong>
            </Link>
            <Link href="/dashboard/customer/bookings?status=in-progress" className="pipeline-item">
              <span className="meta">In progress</span>
              <strong>{inProgressCount}</strong>
            </Link>
            <Link href="/dashboard/customer/payments" className="pipeline-item">
              <span className="meta">Total paid</span>
              <strong>{formatPrice(totalPaid)}</strong>
            </Link>
          </section>

          <div className="overview-grid">
            <section className="card">
              <h3>Quick actions</h3>
              <p className="meta">Manage your repairs and receipts in one place.</p>
              <div className="quick-links">
                <Link href="/services" className="btn-primary btn-sm">
                  Browse repair services
                </Link>
                <Link href="/dashboard/customer/bookings" className="btn-ghost btn-sm">
                  View my bookings
                </Link>
                <Link href="/dashboard/customer/payments" className="btn-ghost btn-sm">
                  Payment history
                </Link>
              </div>
            </section>

            <section className="card overview-recent">
              <div className="overview-recent-head">
                <h3>Recent bookings</h3>
                <Link href="/dashboard/customer/bookings" className="state-link">
                  View all
                </Link>
              </div>

              {recent.length === 0 ? (
                <div className="empty-inline">
                  <p className="meta">
                    You haven&apos;t requested any repairs yet. Browse approved services to book
                    your first repair.
                  </p>
                  <Link href="/services" className="btn-primary btn-sm">
                    Browse services
                  </Link>
                </div>
              ) : (
                <ul className="mini-list">
                  {recent.map((item) => (
                    <li key={item._id} className="mini-list-item">
                      <div className="mini-list-main">
                        <span className="mini-list-title">{item.serviceTitle}</span>
                        <span className="meta">
                          {item.technicianName || "Technician"} ·{" "}
                          {formatDate(item.preferredDate)} ·{" "}
                          {item.finalAmount
                            ? formatPrice(item.finalAmount)
                            : formatPrice(item.basePrice)}
                        </span>
                      </div>
                      <div className="row-actions">
                        <span className={`badge badge-${item.status}`}>
                          {bookingStatusLabel(item.status)}
                        </span>
                        <span
                          className={`badge ${item.paymentStatus === "paid" ? "badge-paid" : "badge-unpaid"}`}
                        >
                          {item.paymentStatus === "paid" ? "Paid" : "Unpaid"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </>
  )
}

export default function CustomerDashboardPage() {
  return (
    <CustomerShell>
      <CustomerOverviewInner />
    </CustomerShell>
  )
}
