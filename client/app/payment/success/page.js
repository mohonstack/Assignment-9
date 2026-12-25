"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { AuthGuard } from "@/components/auth-guard"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"

/**
 * Stripe Checkout return page — /payment/success.
 *
 * Security rule: NEVER trust query parameters or frontend redirect alone.
 * Immediately asks the backend (`POST /api/payments/verify`) to retrieve the
 * session directly from Stripe, verify ownership, payment_status === "paid",
 * amount and currency against MongoDB, record one payment document, and mark
 * the booking paid.
 */
function PaymentSuccessInner() {
  const toast = useToast()
  const searchParams = useSearchParams()
  const sessionId = (searchParams.get("session_id") || "").trim()

  const [state, setState] = React.useState({
    status: sessionId ? "verifying" : "error",
    error: sessionId ? "" : "Missing Stripe checkout session ID.",
    payment: null,
    booking: null,
    alreadyProcessed: false,
  })

  const startedFor = React.useRef("")

  const verify = React.useCallback(async () => {
    if (!sessionId) return
    setState({
      status: "verifying",
      error: "",
      payment: null,
      booking: null,
      alreadyProcessed: false,
    })
    try {
      const res = await authedApi("/api/payments/verify", {
        method: "POST",
        body: { sessionId },
      })
      setState({
        status: "verified",
        error: "",
        payment: res.payment || null,
        booking: res.booking || null,
        alreadyProcessed: Boolean(res.alreadyProcessed),
      })
      toast.success(res.message || "Payment verified successfully.")
    } catch (err) {
      const msg = err.message || "We could not verify this payment."
      setState({
        status: "error",
        error: msg,
        payment: null,
        booking: null,
        alreadyProcessed: false,
      })
      toast.error(msg)
    }
  }, [sessionId, toast])

  React.useEffect(() => {
    if (!sessionId || startedFor.current === sessionId) return
    startedFor.current = sessionId
    verify()
  }, [sessionId, verify])

  const payment = state.payment
  const booking = state.booking

  return (
    <main className="section">
      <div className="container-page payment-result-wrap">
        {state.status === "verifying" ? (
          <section className="detail-card payment-result-card">
            <p className="section-eyebrow">Stripe Checkout</p>
            <h1>Verifying your payment…</h1>
            <p className="meta">
              Please wait while we confirm your payment directly with Stripe before updating your
              booking.
            </p>
          </section>
        ) : state.status === "error" ? (
          <section className="detail-card payment-result-card payment-result-error">
            <span className="payment-icon payment-icon-error" aria-hidden="true">
              !
            </span>
            <p className="section-eyebrow">Payment not verified</p>
            <h1>We could not confirm this payment</h1>
            <p className="meta">{state.error}</p>
            <p className="meta">
              Your booking has <strong>not</strong> been marked paid by this page. If your card was
              charged, click Retry verification or check your bookings shortly.
            </p>
            <div className="row-actions payment-actions">
              {sessionId ? (
                <button type="button" className="btn-primary" onClick={verify}>
                  Retry verification
                </button>
              ) : null}
              <Link href="/dashboard/customer/bookings" className="btn-ghost">
                Back to my bookings
              </Link>
            </div>
          </section>
        ) : (
          <section className="detail-card payment-result-card payment-result-success">
            <span className="booking-success-icon" aria-hidden="true">
              ✓
            </span>
            <p className="section-eyebrow">Payment verified</p>
            <h1>Thank you! Your payment is confirmed.</h1>
            <p className="meta">
              {state.alreadyProcessed
                ? "This payment was already verified and recorded in your account."
                : "Your payment receipt has been saved and your booking is now marked as paid."}
            </p>

            {payment ? (
              <dl className="facts payment-facts">
                <div>
                  <dt>Transaction ID</dt>
                  <dd>
                    <code className="tx-code">
                      {payment.transactionId || payment.stripeSessionId}
                    </code>
                  </dd>
                </div>
                <div>
                  <dt>Amount paid</dt>
                  <dd>
                    {formatPrice(payment.amount)}{" "}
                    {payment.currency ? payment.currency.toUpperCase() : "USD"}
                  </dd>
                </div>
                <div>
                  <dt>Service</dt>
                  <dd>{payment.serviceTitle || booking?.serviceTitle || "Repair service"}</dd>
                </div>
                <div>
                  <dt>Technician</dt>
                  <dd>
                    {payment.technician?.name ||
                      booking?.technicianName ||
                      payment.technicianEmail ||
                      "—"}
                  </dd>
                </div>
                <div>
                  <dt>Date paid</dt>
                  <dd>{formatDate(payment.paidAt)}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <span className="badge badge-paid">Paid</span>
                  </dd>
                </div>
              </dl>
            ) : null}

            <div className="row-actions payment-actions">
              <Link href="/dashboard/customer/payments" className="btn-primary">
                View payment history
              </Link>
              <Link href="/dashboard/customer/bookings" className="btn-ghost">
                Back to my bookings
              </Link>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}

export default function PaymentSuccessPage() {
  return (
    <AuthGuard roles={["customer"]}>
      <React.Suspense fallback={<div className="state">Verifying your payment…</div>}>
        <PaymentSuccessInner />
      </React.Suspense>
    </AuthGuard>
  )
}
