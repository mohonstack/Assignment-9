/**
 * FixMate API smoke test — boots against a RUNNING server (npm start).
 *
 *   node scripts/smoke.mjs            → tests http://localhost:5000
 *   SMOKE_BASE_URL=… node scripts/…   → tests another base URL
 *
 * Covers: system routes, public catalog + query validation, JWT auth
 * (incl. deleted-account and legacy-role normalisation), profile read/edit,
 * booking scope/ownership, payment scoping, admin guards, CORS.
 * Asserts zero data residue (collection counts identical before/after).
 */
import "dotenv/config";
import http from "node:http";
import dns from "node:dns";
import jwt from "jsonwebtoken";
import { MongoClient } from "mongodb";

// Tests must not depend on the machine's local resolver: if the OS DNS proxy
// on 127.0.0.1 is down (VPN/proxy tool closed), Node's c-ares falls back to
// it and every lookup fails with ECONNREFUSED. Public resolvers keep the run
// deterministic; the application code itself does not touch DNS config.
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const BASE = process.env.SMOKE_BASE_URL || "http://localhost:5000";
const SECRET = process.env.JWT_SECRET;
const KNOWN_ROLES = ["customer", "technician", "admin"];

let passed = 0;
let failed = 0;

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function call(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, body: json };
}

const mint = (email, opts = {}) => jwt.sign({ email }, SECRET, { expiresIn: "1h", ...opts });

async function main() {
  console.log(`\nFixMate API smoke test → ${BASE}\n`);

  // ---- fixtures straight from the database --------------------------------
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB_NAME || "fixmate");
  const users = db.collection("user");
  const bookingsCol = db.collection("bookings");

  const customer = await users.findOne({ role: "customer" });
  const technician = await users.findOne({ role: "technician" });
  const admin = await users.findOne({ role: "admin" });
  console.log(
    `accounts: customer=${!!customer} technician=${!!technician} admin=${!!admin}`,
  );

  const counts0 = {
    user: await users.countDocuments(),
    services: await db.collection("services").countDocuments(),
    bookings: await bookingsCol.countDocuments(),
    payments: await db.collection("payments").countDocuments(),
  };

  const tCustomer = customer && mint(customer.email);
  const tTechnician = technician && mint(technician.email);
  const tAdmin = admin && mint(admin.email);

  // ---- 1. system routes ----------------------------------------------------
  console.log("\n1. system routes");
  {
    const health = await call("/health");
    check("GET /health -> 200", health.status === 200 && health.body?.success === true, `got ${health.status}`);

    const root = await call("/");
    check("GET / -> 200", root.status === 200, `got ${root.status}`);

    const api = await call("/api");
    check("GET /api -> 200 + docs", api.status === 200 && Array.isArray(api.body?.docs), `got ${api.status}`);

    const nope = await call("/api/definitely-not-a-route");
    check(
      "unknown route -> 404 JSON",
      nope.status === 404 && nope.body?.success === false,
      `got ${nope.status}`,
    );
  }

  // ---- 2. services (public catalog) ---------------------------------------
  console.log("\n2. services (public)");
  {
    const list = await call("/api/services");
    check(
      "GET /api/services -> 200 + pagination meta",
      list.status === 200 &&
        Array.isArray(list.body?.services) &&
        typeof list.body?.total === "number" &&
        typeof list.body?.pages === "number",
      `got ${list.status}`,
    );

    const limited = await call("/api/services?limit=2");
    check(
      "limit=2 respected",
      limited.status === 200 && (limited.body?.services?.length ?? 99) <= 2,
      `got ${limited.body?.services?.length}`,
    );

    const cats = await call("/api/services/categories");
    check(
      "GET /api/services/categories -> 200 array",
      cats.status === 200 && Array.isArray(cats.body?.categories),
      `got ${cats.status}`,
    );

    const badSort = await call("/api/services?sort=bogus");
    check("bad sort -> 400", badSort.status === 400, `got ${badSort.status}`);

    const badPage = await call("/api/services?page=0");
    check("page=0 -> 400", badPage.status === 400, `got ${badPage.status}`);

    const hugeLimit = await call("/api/services?limit=9999");
    check("limit>100 -> 400", hugeLimit.status === 400, `got ${hugeLimit.status}`);

    const badId = await call("/api/services/not-an-id");
    check("malformed service id -> 400", badId.status === 400, `got ${badId.status}`);

    const missing = await call("/api/services/000000000000000000000000");
    check("missing service -> 404", missing.status === 404, `got ${missing.status}`);

    // anonymous visitors only ever see approved+available services
    if (list.status === 200) {
      const allPublic = (list.body.services || []).every(
        (s) => s.approvalStatus === "approved" && s.isAvailable === true,
      );
      check("catalog contains only approved+available", allPublic);
    }
  }

  // ---- 3. authentication ---------------------------------------------------
  console.log("\n3. authentication (JWT)");
  {
    const noTok = await call("/api/profile");
    check("no token -> 401", noTok.status === 401, `got ${noTok.status}`);

    const garbage = await call("/api/profile", { token: "not-a-jwt" });
    check("garbage token -> 401", garbage.status === 401, `got ${garbage.status}`);

    const wrongSecret = await call("/api/profile", {
      token: jwt.sign({ email: customer?.email || "x@y.z" }, "wrong-secret"),
    });
    check("wrong signing secret -> 401", wrongSecret.status === 401, `got ${wrongSecret.status}`);

    const ghost = await call("/api/profile", {
      token: mint("ghost-user-never-existed@fixmate.test"),
    });
    check("deleted/nonexistent account -> 401", ghost.status === 401, `got ${ghost.status}`);

    const expired = await call("/api/profile", {
      token: jwt.sign({ email: customer?.email || "x@y.z" }, SECRET, { expiresIn: "-10s" }),
    });
    check("expired token -> 401", expired.status === 401, `got ${expired.status}`);

    const me = await call("/api/auth/me", { token: tCustomer });
    check(
      "GET /api/auth/me valid token -> 200 + identity",
      me.status === 200 &&
        me.body?.authenticated === true &&
        me.body?.user?.email === customer?.email &&
        "role" in (me.body?.user || {}),
      JSON.stringify(me.body),
    );

    // Regression: this DB carries legacy role values ("seeker"). The server
    // must normalise anything unknown to the least privileged role.
    const legacy = await users.findOne({ role: { $nin: KNOWN_ROLES } });
    if (legacy) {
      const res = await call("/api/auth/me", { token: mint(legacy.email) });
      check(
        `legacy role "${legacy.role}" normalised to customer`,
        res.status === 200 && res.body?.user?.role === "customer",
        `got ${res.status} role=${res.body?.user?.role}`,
      );
    } else {
      check("legacy-role fixture present in DB", false, "no unrecognised role found");
    }
  }

  // ---- 4. CORS -------------------------------------------------------------
  console.log("\n4. CORS (allow-list from CLIENT_URL)");
  {
    const raw = (path, origin) =>
      new Promise((resolve) => {
        const url = new URL(path, BASE);
        const req = http.request(
          { hostname: url.hostname, port: url.port, path: url.pathname, headers: origin ? { Origin: origin } : {} },
          (res) => resolve(res.statusCode),
        );
        req.on("error", () => resolve(0));
        req.end();
      });

    const allowed = await raw("/health", "http://localhost:3000");
    check("allowed origin passes CORS", allowed === 200, `got ${allowed}`);

    const blocked = await raw("/health", "https://evil.example");
    check("disallowed origin -> 403", blocked === 403, `got ${blocked}`);

    const noOrigin = await raw("/health", null);
    check("no Origin (server-to-server) passes", noOrigin === 200, `got ${noOrigin}`);
  }

  // ---- 5. profile ----------------------------------------------------------
  console.log("\n5. profile");
  if (customer) {
    const prof = await call("/api/profile", { token: tCustomer });
    check(
      "GET /api/profile -> 200 + own record",
      prof.status === 200 && prof.body?.user?.email === customer.email,
      `got ${prof.status}`,
    );

    // PATCH a real field, then restore it byte-for-byte (zero residue).
    const originalArea = customer.area;
    const patch = await call("/api/profile", {
      method: "PATCH",
      token: tCustomer,
      body: { area: "SmokeTest-Area" },
    });
    check("PATCH /api/profile valid field -> 200", patch.status === 200, `got ${patch.status}`);
    check(
      "PATCH reflected in response",
      patch.body?.user?.area === "SmokeTest-Area",
      `got ${patch.body?.user?.area}`,
    );

    if (originalArea === undefined) await users.updateOne({ _id: customer._id }, { $unset: { area: "" } });
    else await users.updateOne({ _id: customer._id }, { $set: { area: originalArea } });

    const badPhone = await call("/api/profile", {
      method: "PATCH",
      token: tCustomer,
      body: { phone: "not-a-phone" },
    });
    check("PATCH invalid phone -> 400", badPhone.status === 400, `got ${badPhone.status}`);

    // `role` is not in the Zod schema -> rejected, and never written.
    const rolePatch = await call("/api/profile", {
      method: "PATCH",
      token: tCustomer,
      body: { role: "admin" },
    });
    check("PATCH role via profile -> 400", rolePatch.status === 400, `got ${rolePatch.status}`);
    const after = await users.findOne({ _id: customer._id });
    check("role unchanged in DB", after.role === customer.role, `got ${after.role}`);
  }

  // ---- 6. bookings (scope + ownership) -------------------------------------
  console.log("\n6. bookings");
  if (customer && technician && admin) {
    const mine = await call("/api/bookings?scope=customer", { token: tCustomer });
    check(
      "scope=customer -> 200 and only own bookings",
      mine.status === 200 &&
        (mine.body?.bookings || []).every((b) => b.customerEmail === customer.email),
      `got ${mine.status}`,
    );

    const asTech = await call("/api/bookings?scope=technician", { token: tTechnician });
    check(
      "scope=technician as technician -> 200 (own jobs only)",
      asTech.status === 200 &&
        (asTech.body?.bookings || []).every((b) => b.technicianEmail === technician.email),
      `got ${asTech.status}`,
    );

    const techAsCustomer = await call("/api/bookings?scope=technician", { token: tCustomer });
    check("scope=technician as customer -> 403", techAsCustomer.status === 403, `got ${techAsCustomer.status}`);

    const adminAsCustomer = await call("/api/bookings?scope=admin", { token: tCustomer });
    check("scope=admin as customer -> 403", adminAsCustomer.status === 403, `got ${adminAsCustomer.status}`);

    const adminScope = await call("/api/bookings?scope=admin", { token: tAdmin });
    check("scope=admin as admin -> 200", adminScope.status === 200, `got ${adminScope.status}`);

    const badScope = await call("/api/bookings?scope=wizard", { token: tCustomer });
    check("invalid scope -> 400", badScope.status === 400, `got ${badScope.status}`);

    const badId = await call("/api/bookings/not-an-id", { token: tCustomer });
    check("malformed booking id -> 400", badId.status === 400, `got ${badId.status}`);

    const missing = await call("/api/bookings/000000000000000000000000", { token: tCustomer });
    check("missing booking -> 404", missing.status === 404, `got ${missing.status}`);

    // Ownership: a booking is visible to its customer, its technician, an admin — nobody else.
    const anyBooking = await bookingsCol.findOne({});
    if (anyBooking) {
      const ownerOk = await call(`/api/bookings/${anyBooking._id}`, {
        token: mint(anyBooking.customerEmail),
      });
      check("booking visible to its customer", ownerOk.status === 200, `got ${ownerOk.status}`);

      // Stranger = a real account that is neither party AND not an admin
      // (admins are intentionally allowed to view any booking).
      const stranger = await users.findOne({
        email: { $nin: [anyBooking.customerEmail, anyBooking.technicianEmail] },
        role: { $in: ["customer", "technician"] },
      });
      if (stranger) {
        const strangerRes = await call(`/api/bookings/${anyBooking._id}`, {
          token: mint(stranger.email),
        });
        check("booking hidden from unrelated user -> 403", strangerRes.status === 403, `got ${strangerRes.status}`);
      } else {
        check("stranger fixture available", false, "every user is on that booking");
      }
    } else {
      check("booking fixture present", false, "bookings collection is empty");
    }
  }

  // ---- 7. payments ---------------------------------------------------------
  console.log("\n7. payments");
  if (customer && technician && admin) {
    const cust = await call("/api/payments?scope=customer", { token: tCustomer });
    check(
      "scope=customer -> 200 + revenue total",
      cust.status === 200 && typeof cust.body?.revenue === "number",
      `got ${cust.status}`,
    );

    const adminBlocked = await call("/api/payments?scope=admin", { token: tCustomer });
    check("scope=admin as customer -> 403", adminBlocked.status === 403, `got ${adminBlocked.status}`);

    const adminOk = await call("/api/payments?scope=admin", { token: tAdmin });
    check("scope=admin as admin -> 200", adminOk.status === 200, `got ${adminOk.status}`);

    const earnings = await call("/api/payments?scope=technician", { token: tTechnician });
    check(
      "scope=technician as technician -> 200 (own earnings only)",
      earnings.status === 200 &&
        (earnings.body?.payments || []).every((p) => p.technicianEmail === technician.email),
      `got ${earnings.status}`,
    );

    const bad = await call("/api/payments?scope=superuser", { token: tCustomer });
    check("invalid scope -> 400", bad.status === 400, `got ${bad.status}`);
  }

  // ---- 8. admin ------------------------------------------------------------
  console.log("\n8. admin");
  if (admin && customer) {
    const stats = await call("/api/admin/stats", { token: tAdmin });
    check(
      "GET /api/admin/stats as admin -> 200 + shape",
      stats.status === 200 &&
        typeof stats.body?.stats?.users?.total === "number" &&
        typeof stats.body?.stats?.revenue?.total === "number",
      `got ${stats.status}`,
    );

    const statsBlocked = await call("/api/admin/stats", { token: tCustomer });
    check("GET /api/admin/stats as customer -> 403", statsBlocked.status === 403, `got ${statsBlocked.status}`);

    const list = await call("/api/admin/users", { token: tAdmin });
    check(
      "GET /api/admin/users as admin -> 200 + no auth internals",
      list.status === 200 &&
        Array.isArray(list.body?.users) &&
        list.body.users.every((u) => !("password" in u) && !("account" in u)),
      `got ${list.status}`,
    );

    const listBlocked = await call("/api/admin/users", { token: tCustomer });
    check("GET /api/admin/users as customer -> 403", listBlocked.status === 403, `got ${listBlocked.status}`);
  }

  // ---- 9. zero residue -----------------------------------------------------
  console.log("\n9. data integrity");
  {
    const counts1 = {
      user: await users.countDocuments(),
      services: await db.collection("services").countDocuments(),
      bookings: await bookingsCol.countDocuments(),
      payments: await db.collection("payments").countDocuments(),
    };
    check(
      "collection counts unchanged",
      JSON.stringify(counts0) === JSON.stringify(counts1),
      `${JSON.stringify(counts0)} -> ${JSON.stringify(counts1)}`,
    );
  }

  await client.close();

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("smoke test crashed:", err);
  process.exit(1);
});
