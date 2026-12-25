"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { AdminShell } from "@/components/admin-shell"
import { useToast } from "@/components/toast"
import { authedApi } from "@/lib/api"
import { formatDate, formatPrice } from "@/lib/format"
import { STATUS_LABEL } from "@/lib/service-validation"

const VALID_STATUSES = ["pending", "approved", "rejected"]
const TABS = [
  ["all", "All"],
  ["pending", "Pending"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
]
const PAGE_SIZE = 10

function normalizeStatusParam(raw) {
  return raw && VALID_STATUSES.includes(raw) ? raw : "all"
}

function AdminServicesInner() {
  const toast = useToast()
  const searchParams = useSearchParams()

  const [status, setStatus] = React.useState(() =>
    normalizeStatusParam(searchParams.get("status")),
  )
  const [search, setSearch] = React.useState("")
  const [q, setQ] = React.useState("")
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState({
    services: [],
    counts: { all: 0, pending: 0, approved: 0, rejected: 0 },
    total: 0,
    pages: 1,
  })
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [busyId, setBusyId] = React.useState(null)

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError("")
    try {
      const qs = new URLSearchParams({ status, page: String(page), limit: String(PAGE_SIZE) })
      if (q) qs.set("q", q)
      const res = await authedApi(`/api/admin/services?${qs.toString()}`)
      if (id !== requestId.current) return
      setData({
        services: Array.isArray(res.services) ? res.services : [],
        counts: res.counts || { all: 0, pending: 0, approved: 0, rejected: 0 },
        total: res.total || 0,
        pages: Math.max(1, res.pages || 1),
      })
    } catch (err) {
      if (id !== requestId.current) return
      setError(err.message || "Could not load services.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [status, q, page])

  React.useEffect(() => {
    load()
  }, [load])

  function pickStatus(next) {
    setStatus(next)
    setPage(1)
  }

  function submitSearch(event) {
    event.preventDefault()
    setPage(1)
    setQ(search.trim())
  }

  function clearFilters() {
    setSearch("")
    setQ("")
    setStatus("all")
    setPage(1)
  }

  async function moderate(item, approvalStatus) {
    setBusyId(item._id)
    try {
      const res = await authedApi(`/api/admin/services/${item._id}`, {
        method: "PATCH",
        body: { approvalStatus },
      })
      toast.success(
        res.message || (approvalStatus === "approved" ? "Service approved." : "Service rejected."),
      )
      await load()
    } catch (err) {
      toast.error(err.message || "Could not update the service.")
    } finally {
      setBusyId(null)
    }
  }

  const hasFilters = status !== "all" || Boolean(q)

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/admin">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Services</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Admin dashboard</p>
          <h1>Service moderation</h1>
          <p className="page-sub">
            Review every listing on FixMate. Approve or reject pending services before they reach
            the public catalog.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="tabs-row">
        <div className="tabs" role="tablist" aria-label="Filter by approval status">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={status === key}
              className={`tab${status === key ? " tab-active" : ""}`}
              onClick={() => pickStatus(key)}
            >
              {label}
              {typeof data.counts[key] === "number" && (
                <span className="tab-count">{data.counts[key]}</span>
              )}
            </button>
          ))}
        </div>

        <form className="admin-search" onSubmit={submitSearch} role="search">
          <input
            className="input"
            type="search"
            placeholder="Search title, technician, category…"
            aria-label="Search services"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className="btn-ghost btn-sm" type="submit">
            Search
          </button>
        </form>
      </div>

      {loading ? (
        <div className="state">Loading services…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : data.services.length === 0 ? (
        <div className="state">
          <p>No services match these filters.</p>
          {hasFilters ? (
            <button type="button" className="btn-ghost btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <p className="result-count">
            {data.total} listing{data.total === 1 ? "" : "s"}
            {status !== "all" ? ` · ${STATUS_LABEL[status] || status}` : ""}
          </p>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Technician</th>
                  <th>Price</th>
                  <th>Availability</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.services.map((item) => {
                  const busy = busyId === item._id
                  return (
                    <tr key={item._id}>
                      <td>
                        <div className="table-service">
                          <div className="table-thumb">
                            {item.image ? (
                              <img src={item.image} alt="" loading="lazy" />
                            ) : (
                              <span className="img-fallback">—</span>
                            )}
                          </div>
                          <div>
                            <strong className="table-title">{item.title}</strong>
                            <span className="meta">
                              {item.category} · {item.serviceMode}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span>{item.technicianName}</span>
                        <br />
                        <span className="meta">{item.technicianEmail}</span>
                      </td>
                      <td className="table-price">{formatPrice(item.basePrice)}</td>
                      <td>
                        <span
                          className={`soft-pill ${item.isAvailable ? "soft-pill-on" : "soft-pill-off"}`}
                        >
                          {item.isAvailable ? "Available" : "Hidden"}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${item.approvalStatus}`}>
                          {STATUS_LABEL[item.approvalStatus] || item.approvalStatus}
                        </span>
                      </td>
                      <td className="meta">{formatDate(item.createdAt)}</td>
                      <td>
                        <div className="row-actions">
                          {item.approvalStatus !== "approved" ? (
                            <button
                              type="button"
                              className="btn-success btn-sm"
                              onClick={() => moderate(item, "approved")}
                              disabled={busy}
                            >
                              {busy ? "Working…" : "Approve"}
                            </button>
                          ) : null}
                          {item.approvalStatus !== "rejected" ? (
                            <button
                              type="button"
                              className="btn-danger btn-sm"
                              onClick={() => moderate(item, "rejected")}
                              disabled={busy}
                            >
                              {busy ? "Working…" : "Reject"}
                            </button>
                          ) : null}
                        </div>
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

export default function AdminServicesPage() {
  return (
    <AdminShell>
      <React.Suspense fallback={<div className="state">Loading services…</div>}>
        <AdminServicesInner />
      </React.Suspense>
    </AdminShell>
  )
}
