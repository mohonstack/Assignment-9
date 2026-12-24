"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"

import { AuthGuard } from "@/components/auth-guard"
import { authClient } from "@/lib/auth-client"
import { API_URL } from "@/lib/api"

/**
 * Dashboard home: proves the whole auth chain end to end.
 *  1. BetterAuth session (cookie) — survives page reload
 *  2. POST /api/token  — session -> JWT (server-only secret)
 *  3. GET Express /api/auth/me with the JWT — Express re-reads role from
 *     MongoDB, so what it returns is authoritative, never client-claimed.
 */
function DashboardInner() {
  const router = useRouter()
  const { data: session } = authClient.useSession()
  const user = session?.user

  const [api, setApi] = useState({ state: "loading" })

  useEffect(() => {
    let cancelled = false
    async function verify() {
      try {
        const tokenRes = await fetch("/api/token", { method: "POST" })
        if (!tokenRes.ok) throw new Error("token")
        const { token } = await tokenRes.json()

        const meRes = await fetch(`${API_URL}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        const me = await meRes.json()
        if (!cancelled) {
          setApi(
            meRes.ok
              ? { state: "ok", user: me.user, token: token.slice(0, 16) + "…" }
              : { state: "error", message: me.message || `HTTP ${meRes.status}` },
          )
        }
      } catch {
        if (!cancelled) setApi({ state: "error", message: "API unreachable" })
      }
    }
    if (user) verify()
    return () => {
      cancelled = true
    }
  }, [user])

  async function handleSignOut() {
    await authClient.signOut()
    router.replace("/")
    router.refresh()
  }

  return (
    <main className="section">
      <div className="container-page">
        <p className="section-eyebrow">Dashboard</p>
        <h2>Hello, {user?.name || user?.email}</h2>

        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))" }}>
          <section className="card">
            <h3>Your account</h3>
            <p className="meta">
              {user?.email}
              <br />
              Role: <strong>{user?.role || "customer"}</strong>
              <br />
              Phone: {user?.phone || "—"} · Area: {user?.area || "—"}
            </p>
            <p className="meta">
              This session comes from an httpOnly cookie — reload the page and
              you stay signed in.
            </p>
            <button className="btn-primary" onClick={handleSignOut}>
              Sign out
            </button>
          </section>

          <section className="card">
            <h3>Express API identity</h3>
            {api.state === "loading" && <p className="meta">Verifying JWT against the API…</p>}
            {api.state === "error" && (
              <p className="form-error">API check failed: {api.message}</p>
            )}
            {api.state === "ok" && (
              <p className="meta">
                JWT accepted. The API sees:
                <br />
                <strong>{api.user.email}</strong> · role <strong>{api.user.role}</strong>
                <br />
                <span className="meta">
                  (re-read from MongoDB by Express — not trusted from the token)
                </span>
              </p>
            )}
          </section>
        </div>
      </div>
    </main>
  )
}

export default function DashboardPage() {
  return (
    <AuthGuard>
      <DashboardInner />
    </AuthGuard>
  )
}
