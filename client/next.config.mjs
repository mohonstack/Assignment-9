/** @type {import('next').NextConfig} */
const nextConfig = {};

// DNS self-heal: next.config.mjs is loaded by Next's own (pre-Turbopack)
// loader, i.e. in the plain Node context where `dns.setServers()` really
// takes effect — unlike app-module evaluation on this machine (see
// lib/dns-fix.js for background). Runs once per Next process.
const { ensureSrvResolvable } = await import("./lib/dns-fix.js");
await ensureSrvResolvable(process.env.MONGODB_URI || "");

export default nextConfig;
