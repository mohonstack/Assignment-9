/**
 * DNS self-heal shared by instrumentation.js (server boot) and lib/auth.js
 * (module load, as a backup).
 *
 * Node's c-ares default may be a local proxy (127.0.0.1) that is not
 * running — `mongodb+srv://` lookups then fail with `querySrv ECONNREFUSED`
 * while browsers (OS resolver) work fine. On such infrastructure failures we
 * switch to a list of public resolvers and verify with a bounded retry loop
 * (local DNS can flap when a VPN/proxy tool toggles, so a single re-probe is
 * not enough). Healthy machines pass the first probe and pay nothing; hosts
 * where every resolver is down proceed anyway (the driver succeeds once the
 * network recovers, servers stay public). Plain `mongodb://` URIs use the
 * OS resolver and are skipped.
 */
import { setServers } from "node:dns"
import { resolveSrv } from "node:dns/promises"

const PUBLIC_DNS = ["8.8.8.8", "1.1.1.1", "8.8.4.4", "9.9.9.9"]
const RETRYABLE = ["ECONNREFUSED", "ETIME", "ETIMEDOUT", "EAI_AGAIN"]
const SWITCHABLE = ["ECONNREFUSED", "ETIME", "ETIMEDOUT"]

export async function ensureSrvResolvable(uri) {
  if (!uri.startsWith("mongodb+srv://")) return
  const host = uri.match(/^\+?mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/)?.[1]
  if (!host) return
  const srvHost = `_mongodb._tcp.${host}`
  let switched = false

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await resolveSrv(srvHost)
      if (switched) {
        console.warn("DNS: using public resolvers (local resolver was unreachable).")
      }
      return
    } catch (err) {
      if (!err || !RETRYABLE.includes(err.code)) return // real config error
      if (!switched && SWITCHABLE.includes(err.code)) {
        setServers(PUBLIC_DNS)
        switched = true
      }
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 400 * attempt))
      }
    }
  }
  console.warn("DNS: no resolver reachable yet — will retry implicitly on next lookup.")
}
