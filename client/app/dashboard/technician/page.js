"use client"

import * as React from "react"
import Link from "next/link"

import { TechnicianShell } from "@/components/technician-shell"
import { authedApi } from "@/lib/api"
import { bookingStatusLabel } from "@/lib/booking-validation"
import { formatDate, formatPrice } from "@/lib/format"

function Overview() {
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
        authedApi("/api/technician/stats"),
        authedApi("/api/bookings?scope=technician&limit=5"),
      ])
      if (id !== requestId.current) return
      setStats(statsRes.stats || null)
      setRecent(Array.isArray(bookingsRes.bookings) ? bookingsRes.bookings : [])
    } catch (err) {
      if (id !== requestId.current) return
      setError(err.message || "Could not load your dashboard overview.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const totalServices = stats?.services?.total ?? 0
  const approvedServices = stats?.services?.approved ?? 0
  const pendingServices = stats?.services?.pending ?? 0
  const rejectedServices = stats?.services?.rejected ?? 0
  const pendingRequests = stats?.requests?.pending ?? 0
  const acceptedRequests = stats?.requests?.accepted ?? 0
  const inProgressRequests = stats?.requests?.inProgress ?? 0
  const completedRequests = stats?.requests?.completed ?? 0

  return (
    <>
      <div className="page-head">
        <div>
          <p className="section-eyebrow">Technician dashboard</p>
          <h1>Overview</h1>
          <p className="page-sub">
            Track your services, check approval progress, and stay on top of incoming repair
            requests.
          </p>
        </div>
        <div className="row-actions">
          <Link href="/dashboard/technician/requests" className="btn-ghost">
            View requests
          </Link>
          <Link href="/dashboard/technician/add-service" className="btn-primary">
            + Add service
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
            <Link href="/dashboard/technician/my-services" className="stat-card">
              <span className="stat-label">Total services</span>
              <strong className="stat-value">{totalServices}</strong>
              <span className="stat-meta">
                {pendingServices} pending · {rejectedServices} rejected
              </span>
            </Link>

            <Link href="/dashboard/technician/my-services" className="stat-card stat-card-success">
              <span className="stat-label">Approved services</span>
              <strong className="stat-value">{approvedServices}</strong>
              <span className="stat-meta">Eligible to appear in the public catalog</span>
            </Link>

            <Link href="/dashboard/technician/requests?status=requested" className="stat-card stat-card-accent">
              <span className="stat-label">Pending requests</span>
              <strong className="stat-value">{pendingRequests}</strong>
              <span className="stat-meta">Waiting for you to accept or reject</span>
            </Link>
          </section>

          <section className="pipeline-strip" aria-label="Booking pipeline summary">
            <Link href="/dashboard/technician/requests?status=accepted" className="pipeline-item">
              <span className="meta">Accepted</span>
              <strong>{acceptedRequests}</strong>
            </Link>
            <Link href="/dashboard/technician/requests?status=in-progress" className="pipeline-item">
              <span className="meta">In progress</span>
              <strong>{inProgressRequests}</strong>
            </Link>
            <Link href="/dashboard/technician/requests?status=completed" className="pipeline-item">
              <span className="meta">Completed</span>
              <strong>{completedRequests}</strong>
            </Link>
            <Link href="/dashboard/technician/requests" className="pipeline-item">
              <span className="meta">All bookings</span>
              <strong>{stats?.requests?.total ?? 0}</strong>
            </Link>
          </section>

          <div className="overview-grid">
            <section className="card">
              <h3>Quick actions</h3>
              <p className="meta">Jump directly to common technician tasks.</p>
              <div className="quick-links">
                <Link href="/dashboard/technician/add-service" className="btn-primary btn-sm">
                  Add a new service
                </Link>
                <Link href="/dashboard/technician/my-services" className="btn-ghost btn-sm">
                  Manage my services
                </Link>
                <Link href="/dashboard/technician/requests" className="btn-ghost btn-sm">
                  Manage requests
                </Link>
              </div>
            </section>

            <section className="card overview-recent">
              <div className="overview-recent-head">
                <h3>Recent requests</h3>
                <Link href="/dashboard/technician/requests" className="state-link">
                  View all
                </Link>
              </div>

              {recent.length === 0 ? (
                <p className="meta">
                  No bookings assigned to your account yet. Approved, available services appear in
                  the catalog for customers to request.
                </p>
              ) : (
                <ul className="mini-list">
                  {recent.map((item) => (
                    <li key={item._id} className="mini-list-item">
                      <div className="mini-list-main">
                        <span className="mini-list-title">{item.serviceTitle}</span>
                        <span className="meta">
                          {item.customerName || item.customerEmail} ·{" "}
                          {formatDate(item.preferredDate)} ·{" "}
                          {item.finalAmount
                            ? formatPrice(item.finalAmount)
                            : formatPrice(item.basePrice)}
                        </span>
                      </div>
                      <span className={`badge badge-${item.status}`}>
                        {bookingStatusLabel(item.status)}
                      </span>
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

export default function TechnicianDashboardPage() {
  return (
    <TechnicianShell>
      <Overview />
    </TechnicianShell>
  )
}
