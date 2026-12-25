/**
 * BetterAuth + JWT + Express RBAC integration test.
 *
 * Prerequisites: Express API on :5000, Next.js client on :3000.
 *   node scripts/auth-flow.mjs
 *
 * Covers: customer/technician signup, admin signup IMPOSSIBLE (crafted
 * role=admin coerced to customer), wrong-password rejection, sign-in,
 * session persistence across repeated loads, sign-out invalidation,
 * session->JWT exchange, Express verification (incl. forged-token 401s),
 * role-based authorization (customer/technician/admin), manual admin
 * seeding, and zero data residue afterwards.
 */
import { execFileSync } from "node:child_process"
import { setServers } from "node:dns"
import { fileURLToPath } from "node:url"
import { MongoClient, ObjectId } from "mongodb"
import jwt from "jsonwebtoken"

// Node's default resolver may point at a dead local DNS proxy (see
// server/README.md troubleshooting) — use public resolvers like the
// server-side smoke suite does.
setServers(["8.8.8.8", "1.1.1.1"])

const NEXT = process.env.NEXT_URL || "http://localhost:3000"
const API = process.env.API_URL || "http://localhost:5000"
const RUN = Date.now().toString(36)
const CUSTOMER = { email: `smoke-cust-${RUN}@fixmate.test`, password: "Customer123!", name: "Smoke Customer" }
const TECH = { email: `smoke-tech-${RUN}@fixmate.test`, password: "Technician123!", name: "Smoke Tech" }
const CRAFTED = { email: `smoke-craft-${RUN}@fixmate.test`, password: "Crafted12345!", name: "Smoke Crafter" }
const ADMIN = { email: `smoke-admin-${RUN}@fixmate.test`, password: "AdminSeed123!", name: "Smoke Admin" }

let passed = 0
let failed = 0
function check(name, ok, detail = "") {
  if (ok) {
    passed++
    console.log(`  ok   ${name}`)
  } else {
    failed++
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

/** Joins set-cookie headers into a Cookie request header. */
function jar(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  return list.map((c) => c.split(";")[0]).join("; ")
}

async function next(path, { method = "POST", body, cookie } = {}) {
  const headers = {}
  // Browsers always send Origin on POST/GET to the app's own origin —
  // BetterAuth's origin check expects it (trustedOrigins in lib/auth.js).
  headers.Origin = NEXT
  if (body !== undefined) headers["Content-Type"] = "application/json"
  if (cookie) headers.Cookie = cookie
  const res = await fetch(`${NEXT}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try {
    json = await res.json()
  } catch {
    /* no body */
  }
  return { status: res.status, body: json, cookie: jar(res) }
}

async function api(path, { method = "GET", token, body } = {}) {
  const headers = { Origin: "http://localhost:3000" } // exercises the CORS allow-list
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers["Content-Type"] = "application/json"
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try {
    json = await res.json()
  } catch {
    /* no body */
  }
  return { status: res.status, body: json }
}

async function main() {
  console.log("\nBetterAuth + JWT + RBAC flow\n")

  // ---- env / fixtures ------------------------------------------------------
  const envText = (await import("node:fs")).readFileSync(new URL("../.env.local", import.meta.url), "utf8")
  const envVal = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) || [])[1]?.trim()
  const mongo = new MongoClient(envVal("MONGODB_URI"))
  await mongo.connect()
  const db = mongo.db(envVal("MONGODB_DB_NAME") || "fixmate")
  const users = db.collection("user")
  const baseline = {
    user: await users.countDocuments(),
    session: await db.collection("session").countDocuments(),
    account: await db.collection("account").countDocuments(),
  }

  // ---- 1. registration -----------------------------------------------------
  console.log("1. registration (customer / technician / crafted admin)")

  const cust = await next("/api/auth/sign-up/email", {
    body: { ...CUSTOMER, role: "customer", callbackURL: "/dashboard" },
  })
  check(
    "customer signup -> 200 + session cookie",
    cust.status === 200 && cust.cookie.includes("session_token="),
    `got ${cust.status} cookie=${cust.cookie.slice(0, 30)}…`,
  )

  const tech = await next("/api/auth/sign-up/email", {
    body: { ...TECH, role: "technician", callbackURL: "/dashboard" },
  })
  check(
    "technician signup -> 200 + role technician",
    tech.status === 200 && tech.cookie.includes("session_token="),
    `got ${tech.status}`,
  )

  // A crafted request claiming role=admin: the create-hook in lib/auth.js
  // must store it as customer — admin registration must be impossible.
  const crafted = await next("/api/auth/sign-up/email", {
    body: { ...CRAFTED, role: "admin", callbackURL: "/dashboard" },
  })
  check(
    "crafted role=admin signup does not crash",
    crafted.status === 200 || crafted.status === 400 || crafted.status === 422,
    `got ${crafted.status}`,
  )
  const craftedUser = await users.findOne({ email: CRAFTED.email })
  check(
    "crafted role=admin stored as customer",
    craftedUser?.role === "customer",
    `stored role=${craftedUser?.role}`,
  )

  const dup = await next("/api/auth/sign-up/email", {
    body: { ...CUSTOMER, role: "customer" },
  })
  check("duplicate email rejected", dup.status >= 400, `got ${dup.status}`)

  // ---- 1b. input validation (client rules enforced server-side) -----------
  // The forms validate first for UX, but app/api/auth/[...all]/route.js
  // re-validates everything — the client is never trusted.
  console.log("\n1b. server-side input validation")

  const weakPw = await next("/api/auth/sign-up/email", {
    body: { name: "Weak Password", email: `weak-${RUN}@fixmate.test`, password: "abcde", role: "customer" },
  })
  check("short password -> 400", weakPw.status === 400, `got ${weakPw.status}`)
  check(
    "short password -> message in BetterAuth error shape",
    typeof weakPw.body?.message === "string" && weakPw.body.message.length > 0,
    JSON.stringify(weakPw.body),
  )

  const noUpper = await next("/api/auth/sign-up/email", {
    body: { name: "No Uppercase", email: `noupper-${RUN}@fixmate.test`, password: "abcdefg1", role: "customer" },
  })
  check("password without uppercase -> 400", noUpper.status === 400, `got ${noUpper.status}`)

  const noLower = await next("/api/auth/sign-up/email", {
    body: { name: "No Lowercase", email: `nolower-${RUN}@fixmate.test`, password: "ABCDEFGH1", role: "customer" },
  })
  check("password without lowercase -> 400", noLower.status === 400, `got ${noLower.status}`)

  const badEmail = await next("/api/auth/sign-up/email", {
    body: { name: "Bad Email", email: "not-an-email", password: "Abcdef1", role: "customer" },
  })
  check("invalid email -> 400", badEmail.status === 400, `got ${badEmail.status}`)

  const shortName = await next("/api/auth/sign-up/email", {
    body: { name: "A", email: `shortname-${RUN}@fixmate.test`, password: "Abcdef1", role: "customer" },
  })
  check("one-character name -> 400", shortName.status === 400, `got ${shortName.status}`)

  const weakUser = await users.findOne({ email: `weak-${RUN}@fixmate.test` })
  check("rejected sign-ups create no user", weakUser === null, `found ${weakUser?.email}`)

  const emptySignin = await next("/api/auth/sign-in/email", {
    body: { email: CUSTOMER.email, password: "" },
  })
  check("empty password sign-in -> 400", emptySignin.status === 400, `got ${emptySignin.status}`)

  const badEmailSignin = await next("/api/auth/sign-in/email", {
    body: { email: "not-an-email", password: "Whatever123" },
  })
  check("invalid email sign-in -> 400", badEmailSignin.status === 400, `got ${badEmailSignin.status}`)

  // ---- 2. sign-in ----------------------------------------------------------
  console.log("\n2. sign-in")

  const badPass = await next("/api/auth/sign-in/email", {
    body: { email: CUSTOMER.email, password: "wrong-password" },
  })
  check("wrong password -> 401", badPass.status === 401, `got ${badPass.status}`)

  const signin = await next("/api/auth/sign-in/email", {
    body: { email: CUSTOMER.email, password: CUSTOMER.password, rememberMe: true },
  })
  const custCookie = signin.cookie
  check(
    "correct credentials -> 200 + session cookie",
    signin.status === 200 && custCookie.includes("session_token="),
    `got ${signin.status}`,
  )

  const techSignin = await next("/api/auth/sign-in/email", {
    body: { email: TECH.email, password: TECH.password, rememberMe: true },
  })
  const techCookie = techSignin.cookie
  check("technician sign-in -> 200", techSignin.status === 200, `got ${techSignin.status}`)

  // ---- 3. session handling (persistence across "reloads") ------------------
  console.log("\n3. session handling")

  const sess1 = await next("/api/auth/get-session", { method: "GET", cookie: custCookie })
  check(
    "get-session -> user present",
    sess1.status === 200 && sess1.body?.user?.email === CUSTOMER.email,
    `got ${sess1.status}`,
  )

  // Same cookie again = what a page reload does (cookie is re-sent).
  const sess2 = await next("/api/auth/get-session", { method: "GET", cookie: custCookie })
  check(
    "session persists on repeated load (reload)",
    sess2.status === 200 && sess2.body?.user?.email === CUSTOMER.email,
    `got ${sess2.status}`,
  )

  // ---- 4. JWT exchange + Express verification ------------------------------
  console.log("\n4. JWT generation & Express verification")

  const tokenRes = await next("/api/token", { method: "POST", cookie: custCookie })
  const token = tokenRes.body?.token
  check(
    "POST /api/token -> JWT",
    tokenRes.status === 200 && typeof token === "string" && token.split(".").length === 3,
    `got ${tokenRes.status}`,
  )

  const noTok = await api("/api/auth/me")
  check("Express: no token -> 401", noTok.status === 401, `got ${noTok.status}`)

  const forged = await api("/api/auth/me", { token: jwt.sign({ email: CUSTOMER.email }, "not-the-secret") })
  check("Express: forged signature -> 401", forged.status === 401, `got ${forged.status}`)

  const ghost = await api("/api/auth/me", {
    token: jwt.sign({ email: "deleted-user@fixmate.test" }, envVal("JWT_SECRET"), { expiresIn: "1h" }),
  })
  check("Express: valid JWT, deleted account -> 401", ghost.status === 401, `got ${ghost.status}`)

  const me = await api("/api/auth/me", { token })
  check(
    "Express: valid JWT -> 200 identity from DB",
    me.status === 200 &&
      me.body?.user?.email === CUSTOMER.email &&
      me.body?.user?.role === "customer",
    JSON.stringify(me.body),
  )

  // ---- 5. role-based authorization ----------------------------------------
  console.log("\n5. role-based authorization (Express)")

  const techTokenBody = await next("/api/token", { method: "POST", cookie: techCookie })
  const techToken = techTokenBody.body?.token

  const custStats = await api("/api/admin/stats", { token })
  check("customer -> admin route: 403", custStats.status === 403, `got ${custStats.status}`)

  const custTechScope = await api("/api/bookings?scope=technician", { token })
  check("customer -> technician scope: 403", custTechScope.status === 403, `got ${custTechScope.status}`)

  const techJobs = await api("/api/bookings?scope=technician", { token: techToken })
  check("technician -> technician scope: 200", techJobs.status === 200, `got ${techJobs.status}`)

  const techStats = await api("/api/admin/stats", { token: techToken })
  check("technician -> admin route: 403", techStats.status === 403, `got ${techStats.status}`)

  // ---- 6. manual admin seed ------------------------------------------------
  console.log("\n6. admin seeding (manual, scripts/seed-admin.mjs)")

  execFileSync(
    process.execPath,
    [
      "scripts/seed-admin.mjs",
      "--email", ADMIN.email,
      "--name", ADMIN.name,
      "--password", ADMIN.password,
    ],
    { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "pipe" },
  )

  const adminUser = await users.findOne({ email: ADMIN.email })
  check("seed script creates role=admin", adminUser?.role === "admin", `role=${adminUser?.role}`)

  const adminSignin = await next("/api/auth/sign-in/email", {
    body: { email: ADMIN.email, password: ADMIN.password, rememberMe: true },
  })
  check("seeded admin can sign in", adminSignin.status === 200, `got ${adminSignin.status}`)

  const adminToken = (await next("/api/token", { method: "POST", cookie: adminSignin.cookie })).body?.token
  const adminStats = await api("/api/admin/stats", { token: adminToken })
  check("admin -> admin route: 200", adminStats.status === 200, `got ${adminStats.status}`)

  const adminMe = await api("/api/auth/me", { token: adminToken })
  check(
    "admin identity: role=admin from DB",
    adminMe.body?.user?.email === ADMIN.email && adminMe.body?.user?.role === "admin",
    JSON.stringify(adminMe.body),
  )

  // ---- 7. sign-out invalidates the session ---------------------------------
  console.log("\n7. sign-out")

  const out = await next("/api/auth/sign-out", { method: "POST", cookie: custCookie })
  check("sign-out -> 200", out.status === 200, `got ${out.status}`)

  const afterOut = await next("/api/auth/get-session", { method: "GET", cookie: custCookie })
  const stillSessioned =
    afterOut.body?.user?.email === CUSTOMER.email
  check("session gone after sign-out", !stillSessioned, JSON.stringify(afterOut.body)?.slice(0, 80))

  const tokenAfterOut = await next("/api/token", { method: "POST", cookie: custCookie })
  check("/api/token after sign-out -> 401", tokenAfterOut.status === 401, `got ${tokenAfterOut.status}`)

  // ---- 8. residue ----------------------------------------------------------
  console.log("\n8. cleanup & data integrity")
  {
    const emails = [CUSTOMER.email, TECH.email, CRAFTED.email, ADMIN.email]
    const ids = await users.find({ email: { $in: emails } }).project({ _id: 1 }).toArray()
    const idList = ids.map((d) => d._id)
    await db.collection("session").deleteMany({ userId: { $in: idList } })
    await db.collection("account").deleteMany({ userId: { $in: idList } })
    await users.deleteMany({ _id: { $in: idList } })

    const after = {
      user: await users.countDocuments(),
      session: await db.collection("session").countDocuments(),
      account: await db.collection("account").countDocuments(),
    }
    check(
      "counts restored to baseline",
      JSON.stringify(baseline) === JSON.stringify(after),
      `${JSON.stringify(baseline)} -> ${JSON.stringify(after)}`,
    )
  }

  await mongo.close()
  console.log(`\n${passed} passed, ${failed} failed\n`)
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error("auth-flow test crashed:", err)
  process.exit(1)
})
