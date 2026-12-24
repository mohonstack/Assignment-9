/**
 * Runs once when the Next.js server starts, before any request is handled.
 *
 * Best-effort second layer for the DNS self-heal (the primary fix lives in
 * next.config.mjs, whose plain loader context is where `dns.setServers()`
 * demonstrably takes effect on this machine — app-module evaluation only
 * updates bookkeeping while queries keep hitting the dead resolver; see
 * lib/dns-fix.js). With next.config.mjs already fixing the resolver, this
 * probe passes instantly and does nothing. It only matters if a boot path
 * skips config evaluation.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { ensureSrvResolvable } = await import("./lib/dns-fix.js")
  await ensureSrvResolvable(process.env.MONGODB_URI || "")
}
