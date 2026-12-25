"use client"

import * as React from "react"
import Link from "next/link"

import { CustomerShell } from "@/components/customer-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"

/**
 * Customer → Payment history.
 *
 * Fetches ONLY the signed-in customer's own receipts: the API pins the query
 * to `req.user.email` server-side (GET /api/payments?scope=customer).
 */
function CustomerPaymentsInner() {
  const toast = useToast()
  const [payments, setPayments] = React.useState([])
  const [totalCount, setTotalCount] = React.useState(0)
  const [totalPaid, setTotalPaid] = React.useState(0)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError("")
    try {
      const data = await authedApi("/api/payments?scope=customer&limit=100")
      if (id !== requestId.current) return
      setPayments(Array.isArray(data.payments) ? data.payments : [])
      setTotalCount(typeof data.total === "number" ? data.total : 0)
      setTotalPaid(typeof data.revenue === "number" ? data.revenue : 0)
    } catch (err) {
      if (id !== requestId.current) return
      const msg = err.message || "Could not load your payment history."
      setError(msg)
      toast.error(msg)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    load()
  }, [load])

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/customer">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Payments</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Customer dashboard</p>
          <h1>Payment history</h1>
          <p className="page-sub">
            Receipts and transaction records for repairs paid from your account.
          </p>
        </div>
        <div className="row-actions">
          <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
            Refresh
          </button>
          <Link href="/dashboard/customer/bookings?status=completed" className="btn-primary">
            View completed jobs
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="state">Loading your payment history…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <section className="stat-grid stat-grid-2" aria-label="Payment summary">
            <div className="stat-card stat-card-success">
              <span className="stat-label">Total paid</span>
              <strong className="stat-value">{formatPrice(totalPaid)}</strong>
              <span className="stat-meta">Across all verified payments on your account</span>
            </div>

            <div className="stat-card">
              <span className="stat-label">Transactions</span>
              <strong className="stat-value">{totalCount}</strong>
              <span className="stat-meta">Completed payment receipts</span>
            </div>
          </section>

          {payments.length === 0 ? (
            <div className="state">
              <p>No payments recorded yet.</p>
              <p className="meta">
                Once you pay for a completed repair, your transaction ID, amount, and date will
                appear here.
              </p>
              <Link href="/dashboard/customer/bookings" className="btn-primary btn-sm">
                Go to my bookings
              </Link>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Transaction ID</th>
                    <th>Booking / Service</th>
                    <th>Technician</th>
                    <th>Amount</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment._id}>
                      <td>
                        <code className="tx-code">{payment.transactionId || payment.stripeSessionId || "—"}</code>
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
                      <td>
                        <span>{payment.technicianName || payment.technicianEmail || "—"}</span>
                      </td>
                      <td className="table-price">{formatPrice(payment.amount)}</td>
                      <td>{formatDate(payment.paidAt || payment.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  )
}

export default function CustomerPaymentsPage() {
  return (
    <CustomerShell>
      <CustomerPaymentsInner />
    </CustomerShell>
  )
}
