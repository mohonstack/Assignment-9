"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { AdminShell } from "@/components/admin-shell"
import { useToast } from "@/components/toast"
import { authClient } from "@/lib/auth-client"
import { authedApi } from "@/lib/api"
import { formatDate } from "@/lib/format"

const ROLES = ["customer", "technician", "admin"]
const ROLE_TABS = [
  ["all", "All"],
  ["customer", "Customers"],
  ["technician", "Technicians"],
  ["admin", "Admins"],
]
const PAGE_SIZE = 15

function normalizeRoleParam(raw) {
  return raw && ROLES.includes(raw) ? raw : "all"
}

function emptyCounts() {
  return { all: 0, customer: 0, technician: 0, admin: 0 }
}

function AdminUsersInner() {
  const toast = useToast()
  const searchParams = useSearchParams()
  const { data: session } = authClient.useSession()
  const currentEmail = session?.user?.email || ""

  const [roleFilter, setRoleFilter] = React.useState(() =>
    normalizeRoleParam(searchParams.get("role")),
  )
  const [search, setSearch] = React.useState("")
  const [q, setQ] = React.useState("")
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState({
    users: [],
    counts: emptyCounts(),
    total: 0,
    pages: 1,
  })
  const [draftRoles, setDraftRoles] = React.useState({})
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [busyId, setBusyId] = React.useState(null)

  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError("")
    try {
      const qs = new URLSearchParams({
        role: roleFilter,
        page: String(page),
        limit: String(PAGE_SIZE),
      })
      if (q) qs.set("q", q)
      const res = await authedApi(`/api/admin/users?${qs.toString()}`)
      if (id !== requestId.current) return
      const list = Array.isArray(res.users) ? res.users : []
      setData({
        users: list,
        counts: res.counts ? { ...emptyCounts(), ...res.counts } : emptyCounts(),
        total: res.total || 0,
        pages: Math.max(1, res.pages || 1),
      })
      setDraftRoles(Object.fromEntries(list.map((u) => [u._id, u.role || "customer"])))
    } catch (err) {
      if (id !== requestId.current) return
      setError(err.message || "Could not load users.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [roleFilter, q, page])

  React.useEffect(() => {
    load()
  }, [load])

  function pickRole(next) {
    setRoleFilter(next)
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
    setRoleFilter("all")
    setPage(1)
  }

  async function handleRoleSave(user) {
    if (user.email === currentEmail) {
      toast.error("You cannot change your own role.")
      return
    }
    const nextRole = draftRoles[user._id] || user.role
    if (nextRole === user.role) return

    setBusyId(user._id)
    try {
      const res = await authedApi(`/api/admin/users/${user._id}/role`, {
        method: "PATCH",
        body: { role: nextRole },
      })
      toast.success(res.message || `Updated role to ${nextRole}.`)
      await load()
    } catch (err) {
      toast.error(err.message || "Could not update user role.")
      setDraftRoles((prev) => ({ ...prev, [user._id]: user.role }))
    } finally {
      setBusyId(null)
    }
  }

  const hasFilters = roleFilter !== "all" || Boolean(q)

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/admin">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Users</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Admin dashboard</p>
          <h1>Users &amp; roles</h1>
          <p className="page-sub">
            Review registered accounts and update roles. For safety, you cannot change your own
            admin role.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="tabs-row">
        <div className="tabs" role="tablist" aria-label="Filter users by role">
          {ROLE_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={roleFilter === key}
              className={`tab${roleFilter === key ? " tab-active" : ""}`}
              onClick={() => pickRole(key)}
            >
              {label} <span className="tab-count">{data.counts[key] ?? 0}</span>
            </button>
          ))}
        </div>

        <form className="admin-search" onSubmit={submitSearch} role="search">
          <input
            className="input"
            type="search"
            placeholder="Search name, email, area…"
            aria-label="Search users"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className="btn-ghost btn-sm" type="submit">
            Search
          </button>
        </form>
      </div>

      {loading ? (
        <div className="state">Loading users…</div>
      ) : error ? (
        <div className="state error">
          <p>{error}</p>
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      ) : data.users.length === 0 ? (
        <div className="state">
          <p>No users match these filters.</p>
          {hasFilters ? (
            <button type="button" className="btn-ghost btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <p className="result-count">
            {data.total} user{data.total === 1 ? "" : "s"}
          </p>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Phone / Area</th>
                  <th>Joined</th>
                  <th>Role</th>
                  <th>Manage role</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((user) => {
                  const isSelf = Boolean(currentEmail) && user.email === currentEmail
                  const busy = busyId === user._id
                  const selectedRole = draftRoles[user._id] ?? user.role
                  const changed = selectedRole !== user.role

                  return (
                    <tr key={user._id}>
                      <td>
                        <strong className="table-title">
                          {user.name || "Unnamed user"}{" "}
                          {isSelf ? <span className="soft-pill soft-pill-on">You</span> : null}
                        </strong>
                        <span className="meta">{user.email}</span>
                      </td>
                      <td>
                        <span>{user.phone || "—"}</span>
                        <br />
                        <span className="meta">{user.area || "—"}</span>
                      </td>
                      <td className="meta">{formatDate(user.createdAt)}</td>
                      <td>
                        <span className={`badge badge-role-${user.role}`}>
                          {user.role}
                        </span>
                      </td>
                      <td>
                        {isSelf ? (
                          <span className="meta">Own role locked</span>
                        ) : (
                          <div className="role-control">
                            <select
                              className="input role-select"
                              aria-label={`Role for ${user.email}`}
                              value={selectedRole}
                              onChange={(event) =>
                                setDraftRoles((prev) => ({
                                  ...prev,
                                  [user._id]: event.target.value,
                                }))
                              }
                              disabled={busy}
                            >
                              {ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              onClick={() => handleRoleSave(user)}
                              disabled={busy || !changed}
                            >
                              {busy ? "Saving…" : "Update"}
                            </button>
                          </div>
                        )}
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

export default function AdminUsersPage() {
  return (
    <AdminShell>
      <React.Suspense fallback={<div className="state">Loading users…</div>}>
        <AdminUsersInner />
      </React.Suspense>
    </AdminShell>
  )
}
