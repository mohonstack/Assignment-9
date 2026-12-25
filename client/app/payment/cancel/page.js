"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { AuthGuard } from "@/components/auth-guard"

function PaymentCancelInner() {
  const searchParams = useSearchParams()
  const bookingId = (searchParams.get("booking_id") || "").trim()

  return (
    <main className="section">
      <div className="container-page payment-result-wrap">
        <section className="detail-card payment-result-card">
          <span className="payment-icon payment-icon-muted" aria-hidden="true">
            ×
          </span>
          <p className="section-eyebrow">Stripe Checkout</p>
          <h1>Payment cancelled</h1>
          <p className="meta">
            You cancelled the checkout before completing payment. No charge was recorded and your
            booking remains <strong>unpaid</strong>.
          </p>
          {bookingId ? (
            <p className="meta">
              Booking Ref:{" "}
              <code className="tx-code">{bookingId.slice(-6).toUpperCase()}</code>
            </p>
          ) : null}
          <div className="row-actions payment-actions">
            <Link href="/dashboard/customer/bookings?status=completed" className="btn-primary">
              Return to my bookings
            </Link>
            <Link href="/dashboard/customer" className="btn-ghost">
              Customer dashboard
            </Link>
          </div>
        </section>
      </div>
    </main>
  )
}

export default function PaymentCancelPage() {
  return (
    <AuthGuard roles={["customer"]}>
      <React.Suspense fallback={<div className="state">Loading…</div>}>
        <PaymentCancelInner />
      </React.Suspense>
    </AuthGuard>
  )
}
