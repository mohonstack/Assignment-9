"use client"

import * as React from "react"
import Link from "next/link"

import { AdminShell } from "@/components/admin-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"

const PAGE_SIZE = 20

function AdminTransactionsInner() {
  const toast = useToast()
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState({
    payments: [],
    total: 0,
    pages: 1,
    revenue: 0,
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
      const res = await authedApi(`/api/payments?${qs.toString()}`)
      if (id !== requestId.current) return
      setData({
        payments: Array.isArray(res.payments) ? res.payments : [],
        total: typeof res.total === "number" ? res.total : 0,
        pages: Math.max(1, res.pages || 1),
        revenue: typeof res.revenue === "number" ? res.revenue : 0,
      })
    } catch (err) {
      if (id !== requestId.current) return
      const msg = err.message || "Could not load transactions."
      setError(msg)
      toast.error(msg)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [page, toast])

  React.useEffect(() => {
    load()
  }, [load])

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/admin">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Transactions</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Admin dashboard</p>
          <h1>Transactions &amp; revenue</h1>
          <p className="page-sub">
            All recorded payments across FixMate with server-calculated total revenue.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="state">Loading transactions…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <section className="stat-grid stat-grid-2" aria-label="Revenue summary">
            <div className="stat-card stat-card-success">
              <span className="stat-label">Total revenue</span>
              <strong className="stat-value">{formatPrice(data.revenue)}</strong>
              <span className="stat-meta">Calculated across all recorded payments</span>
            </div>

            <div className="stat-card">
              <span className="stat-label">Total transactions</span>
              <strong className="stat-value">{data.total}</strong>
              <span className="stat-meta">Verified payment records</span>
            </div>
          </section>

          {data.payments.length === 0 ? (
            <div className="state">
              <p>No payments recorded yet.</p>
              <p className="meta">
                Transactions will appear here automatically once customers complete payment for
                their repairs.
              </p>
              <Link href="/dashboard/admin/bookings" className="btn-ghost btn-sm">
                View bookings
              </Link>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Transaction ID</th>
                      <th>Booking / Service</th>
                      <th>Customer</th>
                      <th>Technician</th>
                      <th>Amount</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.payments.map((payment) => (
                      <tr key={payment._id}>
                        <td>
                          <code className="tx-code">
                            {payment.transactionId || payment.stripeSessionId || "—"}
                          </code>
                        </td>
                        <td>
                          <strong className="table-title">
                            {payment.serviceTitle || "Repair service"}
                          </strong>
                          {payment.bookingId ? (
                            <span className="meta">
                              Ref {String(payment.bookingId).slice(-6).toUpperCase()}
                            </span>
                          ) : null}
                        </td>
                        <td className="meta">{payment.customerEmail || "—"}</td>
                        <td className="meta">{payment.technicianEmail || "—"}</td>
                        <td className="table-price">{formatPrice(payment.amount)}</td>
                        <td className="meta">{formatDate(payment.paidAt || payment.createdAt)}</td>
                      </tr>
                    ))}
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
      )}
    </>
  )
}

export default function AdminTransactionsPage() {
  return (
    <AdminShell>
      <AdminTransactionsInner />
    </AdminShell>
  )
}
