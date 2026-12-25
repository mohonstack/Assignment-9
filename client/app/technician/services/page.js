"use client"

import * as React from "react"
import Link from "next/link"

import { AuthGuard } from "@/components/auth-guard"
import { ServiceFormModal } from "@/components/service-form"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import { STATUS_LABEL } from "@/lib/service-validation"

/**
 * Technician → My services.
 *
 * Lists ONLY the signed-in technician's own listings: the API pins the query
 * to `req.user.email` server-side (GET /api/services/mine), so there is no
 * client input that could widen it. Every call is JWT-authenticated; the
 * AuthGuard is only UX — the Express role middleware is the security boundary.
 *
 * Rules surfaced in the UI:
 *   - new listings start "Pending review" (admin approval required)
 *   - editing any listing resets it to "Pending review" (server-enforced)
 *   - availability is an independent on/off switch: hiding an approved
 *     service removes it from the public catalog without re-moderation
 */

const FILTERS = [
  ["all", "All"],
  ["pending", "Pending"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
]

function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status] || status}</span>
}

function MyServices() {
  const toast = useToast()
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState("")
  const [filter, setFilter] = React.useState("all")
  const [form, setForm] = React.useState(null) // null | { service: object | null }
  const [busyId, setBusyId] = React.useState(null)

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setLoadError("")
    try {
      const data = await authedApi("/api/services/mine?limit=100")
      if (id !== requestId.current) return
      setItems(Array.isArray(data.services) ? data.services : [])
    } catch (err) {
      if (id !== requestId.current) return
      setLoadError(err.message || "Could not load your services.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const counts = React.useMemo(() => {
    const base = { all: items.length, pending: 0, approved: 0, rejected: 0 }
    for (const item of items) {
      if (item.approvalStatus in base) base[item.approvalStatus] += 1
    }
    return base
  }, [items])

  const visible = filter === "all" ? items : items.filter((item) => item.approvalStatus === filter)

  function handleSaved(saved, isEdit) {
    setItems((list) =>
      isEdit ? list.map((item) => (item._id === saved._id ? saved : item)) : [saved, ...list],
    )
    setForm(null)
    toast.success(
      isEdit
        ? "Service updated — it is pending admin approval again."
        : "Service submitted for admin approval.",
    )
  }

  async function handleToggle(item) {
    setBusyId(item._id)
    try {
      const res = await authedApi(`/api/services/${item._id}/availability`, { method: "PATCH" })
      setItems((list) => list.map((s) => (s._id === item._id ? res.service : s)))
      toast.success(res.message || (res.service.isAvailable ? "Service is live." : "Service hidden."))
    } catch (err) {
      toast.error(err.message || "Could not change availability.")
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(item) {
    if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return
    setBusyId(item._id)
    try {
      await authedApi(`/api/services/${item._id}`, { method: "DELETE" })
      setItems((list) => list.filter((s) => s._id !== item._id))
      toast.success("Service deleted.")
    } catch (err) {
      toast.error(err.message || "Could not delete the service.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="section">
      <div className="container-page">
        <div className="page-head">
          <div>
            <p className="section-eyebrow">Technician dashboard</p>
            <h1>My services</h1>
            <p className="page-sub">
              Services created by your account only. New and edited listings are reviewed by an
              admin before they go live.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setForm({ service: null })}
          >
            + Add service
          </button>
        </div>

        <div className="tabs" role="tablist" aria-label="Filter services by status">
          {FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`tab${filter === key ? " tab-active" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label} <span className="tab-count">{counts[key]}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <div className="state">Loading your services…</div>
        ) : loadError ? (
          <div className="state error">
            <p>{loadError}</p>
            <button type="button" className="btn-ghost btn-sm" onClick={load}>
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="state">
            <p>You haven&apos;t added any services yet.</p>
            <p className="meta">
              Create your first listing — it becomes visible after an admin approves it.
            </p>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => setForm({ service: null })}
            >
              + Add service
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="state">
            No {filter} services right now.{" "}
            <button type="button" className="link-btn" onClick={() => setFilter("all")}>
              Show all
            </button>
          </div>
        ) : (
          <ul className="service-rows">
            {visible.map((item) => {
              const isPublic = item.approvalStatus === "approved" && item.isAvailable
              const busy = busyId === item._id
              return (
                <li key={item._id} className="service-row">
                  <div className="service-row-thumb">
                    {item.image ? (
                      <img src={item.image} alt="" loading="lazy" />
                    ) : (
                      <span className="img-fallback">No image</span>
                    )}
                  </div>

                  <div className="service-row-main">
                    <div className="service-row-title">
                      {isPublic ? (
                        <Link href={`/services/${item._id}`} className="service-link">
                          {item.title}
                        </Link>
                      ) : (
                        <span>{item.title}</span>
                      )}
                      <StatusBadge status={item.approvalStatus} />
                    </div>
                    <p className="meta">
                      {item.category} · {item.serviceMode} · {item.serviceArea}
                    </p>
                    <p className="meta">
                      {formatPrice(item.basePrice)} · {item.estimatedDuration} · added{" "}
                      {formatDate(item.createdAt)}
                    </p>

                    {item.approvalStatus === "pending" && (
                      <p className="hint">Waiting for an admin to approve this listing.</p>
                    )}
                    {item.approvalStatus === "rejected" && (
                      <p className="hint hint-danger">
                        Rejected by an admin. Edit the service to resubmit it for approval.
                      </p>
                    )}
                    {item.approvalStatus === "approved" && !item.isAvailable && (
                      <p className="hint">Hidden from customers — switch availability on to go live.</p>
                    )}
                  </div>

                  <div className="service-row-side">
                    <div className="avail-toggle">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.isAvailable}
                        aria-label={`${item.isAvailable ? "Hide" : "Show"} ${item.title}`}
                        className={`switch${item.isAvailable ? " switch-on" : ""}`}
                        onClick={() => handleToggle(item)}
                        disabled={busy}
                      >
                        <span className="switch-thumb" />
                      </button>
                      <span className="meta">{item.isAvailable ? "Available" : "Unavailable"}</span>
                    </div>

                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => setForm({ service: item })}
                        disabled={busy}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={() => handleDelete(item)}
                        disabled={busy}
                      >
                        {busy ? "Working…" : "Delete"}
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {form && (
        <ServiceFormModal
          service={form.service}
          onClose={() => setForm(null)}
          onSaved={handleSaved}
        />
      )}
    </main>
  )
}

export default function TechnicianServicesPage() {
  return (
    <AuthGuard roles={["technician"]}>
      <MyServices />
    </AuthGuard>
  )
}
