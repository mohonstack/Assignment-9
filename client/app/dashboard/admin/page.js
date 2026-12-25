"use client"

import * as React from "react"
import Link from "next/link"

import { AdminShell } from "@/components/admin-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatPrice } from "@/lib/format"

function AdminOverviewInner() {
  const toast = useToast()
  const [stats, setStats] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError("")
    try {
      const res = await authedApi("/api/admin/stats")
      if (id !== requestId.current) return
      setStats(res.stats || null)
    } catch (err) {
      if (id !== requestId.current) return
      const msg = err.message || "Could not load platform statistics."
      setError(msg)
      toast.error(msg)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    load()
  }, [load])

  const totalUsers = stats?.users?.total ?? 0
  const customers = stats?.users?.customers ?? 0
  const technicians = stats?.users?.technicians ?? 0
  const admins = stats?.users?.admins ?? 0

  const pendingServices = stats?.services?.pending ?? 0
  const approvedServices = stats?.services?.approved ?? 0
  const totalServices = stats?.services?.total ?? 0

  const totalBookings = stats?.bookings?.total ?? 0
  const activeBookings = stats?.bookings?.active ?? 0
  const completedBookings = stats?.bookings?.byStatus?.completed ?? 0

  const totalRevenue = stats?.revenue?.total ?? 0
  const totalTransactions = stats?.revenue?.transactions ?? 0

  return (
    <>
      <div className="page-head">
        <div>
          <p className="section-eyebrow">Admin dashboard</p>
          <h1>Platform overview</h1>
          <p className="page-sub">
            Monitor accounts, moderate technician services, oversee bookings, and track platform
            revenue.
          </p>
        </div>
        <div className="row-actions">
          <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
            Refresh
          </button>
          <Link href="/dashboard/admin/services?status=pending" className="btn-primary">
            Review pending services
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="state">Loading platform statistics…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <section className="stat-grid" aria-label="Primary overview statistics">
            <Link href="/dashboard/admin/users" className="stat-card">
              <span className="stat-label">Total users</span>
              <strong className="stat-value">{totalUsers}</strong>
              <span className="stat-meta">
                {customers} customers · {admins} admin{admins === 1 ? "" : "s"}
              </span>
            </Link>

            <Link href="/dashboard/admin/users?role=technician" className="stat-card stat-card-success">
              <span className="stat-label">Technicians</span>
              <strong className="stat-value">{technicians}</strong>
              <span className="stat-meta">Accounts offering repair services</span>
            </Link>

            <Link
              href="/dashboard/admin/services?status=pending"
              className="stat-card stat-card-accent"
            >
              <span className="stat-label">Pending services</span>
              <strong className="stat-value">{pendingServices}</strong>
              <span className="stat-meta">
                {approvedServices} approved · {totalServices} total listings
              </span>
            </Link>
          </section>

          <section className="pipeline-strip" aria-label="Platform activity summary">
            <Link href="/dashboard/admin/bookings" className="pipeline-item">
              <span className="meta">Active bookings</span>
              <strong>{activeBookings}</strong>
            </Link>
            <Link href="/dashboard/admin/bookings?status=completed" className="pipeline-item">
              <span className="meta">Completed jobs</span>
              <strong>{completedBookings}</strong>
            </Link>
            <Link href="/dashboard/admin/bookings" className="pipeline-item">
              <span className="meta">All bookings</span>
              <strong>{totalBookings}</strong>
            </Link>
            <Link href="/dashboard/admin/transactions" className="pipeline-item">
              <span className="meta">Total revenue</span>
              <strong>{formatPrice(totalRevenue)}</strong>
            </Link>
          </section>

          <div className="overview-grid">
            <section className="card">
              <h3>Quick actions</h3>
              <p className="meta">Jump to any administration area.</p>
              <div className="quick-links">
                <Link href="/dashboard/admin/users" className="btn-ghost btn-sm">
                  Manage users &amp; roles
                </Link>
                <Link href="/dashboard/admin/services" className="btn-primary btn-sm">
                  Moderate services
                </Link>
                <Link href="/dashboard/admin/bookings" className="btn-ghost btn-sm">
                  View all bookings
                </Link>
                <Link href="/dashboard/admin/transactions" className="btn-ghost btn-sm">
                  View transactions
                </Link>
              </div>
            </section>

            <section className="card">
              <h3>System snapshot</h3>
              <dl className="facts">
                <div>
                  <dt>Pending moderation</dt>
                  <dd>{pendingServices} service{pendingServices === 1 ? "" : "s"}</dd>
                </div>
                <div>
                  <dt>Approved catalog</dt>
                  <dd>{approvedServices} service{approvedServices === 1 ? "" : "s"}</dd>
                </div>
                <div>
                  <dt>Active bookings</dt>
                  <dd>{activeBookings}</dd>
                </div>
                <div>
                  <dt>Recorded transactions</dt>
                  <dd>{totalTransactions}</dd>
                </div>
                <div>
                  <dt>Total revenue</dt>
                  <dd>{formatPrice(totalRevenue)}</dd>
                </div>
              </dl>
            </section>
          </div>
        </>
      )}
    </>
  )
}

export default function AdminDashboardPage() {
  return (
    <AdminShell>
      <AdminOverviewInner />
    </AdminShell>
  )
}
