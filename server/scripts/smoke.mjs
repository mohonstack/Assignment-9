/**
 * FixMate API smoke test — boots against a RUNNING server (npm start).
 *
 *   node scripts/smoke.mjs            → tests http://localhost:5000
 *   SMOKE_BASE_URL=… node scripts/…   → tests another base URL
 *
 * Covers: system routes, public catalog + query validation, JWT auth
 * (incl. deleted-account and legacy-role normalisation), profile read/edit,
 * booking read scope/ownership, booking create + duplicate guard + cancel,
 * payment scoping, admin guards, service CRUD/moderation, upload proxy, CORS.
 * Asserts zero data residue (collection counts identical before/after).
 */
import "dotenv/config";
import http from "node:http";
import dns from "node:dns";
import jwt from "jsonwebtoken";
import { MongoClient, ObjectId } from "mongodb";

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
  const servicesCol = db.collection("services");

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

  // ---- 7. bookings (create, duplicate guard, cancel) ----------------------
  console.log("\n7. bookings (create + cancel)");
  if (customer && technician && admin) {
    const svcPayload = {
      title: "Smoke Booking Service",
      category: "Laptop & PC",
      description: "A temporary listing created for the booking smoke tests and removed afterwards.",
      image: "https://i.ibb.co/example/smoke-booking.jpg",
      basePrice: 35,
      estimatedDuration: "1 hour",
      serviceMode: "Shop Drop-off",
      serviceArea: "Smoke Test Area",
    };
    const svcRes = await call("/api/services", { method: "POST", token: tTechnician, body: svcPayload });
    const serviceId = svcRes.body?.service?._id;
    check("fixture: temporary service created", svcRes.status === 201 && !!serviceId, `got ${svcRes.status}`);

    if (serviceId) {
      const today = new Date().toISOString().slice(0, 10);
      const validBooking = {
        serviceId,
        phone: "+8801712345678",
        address: "House 10, Road 5, Dhanmondi, Dhaka",
        preferredDate: today,
        problemDescription: "The keyboard stopped working after a small water spill on the desk.",
      };
      const post = (body, token) => call("/api/bookings", { method: "POST", token, body });
      const cancel = (id, token) => call(`/api/bookings/${id}/cancel`, { method: "PATCH", token });

      // --- auth + role gates: customers only --------------------------------
      const noTok = await post(validBooking);
      check("POST /api/bookings without token -> 401", noTok.status === 401, `got ${noTok.status}`);
      const asTech = await post(validBooking, tTechnician);
      check("POST /api/bookings as technician -> 403", asTech.status === 403, `got ${asTech.status}`);
      const asAdmin = await post(validBooking, tAdmin);
      check("POST /api/bookings as admin -> 403", asAdmin.status === 403, `got ${asAdmin.status}`);

      // --- Zod validation ----------------------------------------------------
      const empty = await post({}, tCustomer);
      check("booking with missing fields -> 400", empty.status === 400, `got ${empty.status}`);

      const badProblem = await post(
        { ...validBooking, problemDescription: "The touch is broken" }, // 19 chars
        tCustomer,
      );
      check(
        "problemDescription shorter than 20 chars -> 400 with clear message",
        badProblem.status === 400 && /at least 20/i.test(badProblem.body?.message || ""),
        `got ${badProblem.status} ${badProblem.body?.message}`,
      );

      const badPhone = await post({ ...validBooking, phone: "call-me" }, tCustomer);
      check("booking with invalid phone -> 400", badPhone.status === 400, `got ${badPhone.status}`);

      const badAddress = await post({ ...validBooking, address: "Dha" }, tCustomer);
      check("booking with too-short address -> 400", badAddress.status === 400, `got ${badAddress.status}`);

      const pastDate = await post({ ...validBooking, preferredDate: "2020-01-01" }, tCustomer);
      check("booking with past preferred date -> 400", pastDate.status === 400, `got ${pastDate.status}`);

      const badDate = await post({ ...validBooking, preferredDate: "next week" }, tCustomer);
      check("booking with malformed preferred date -> 400", badDate.status === 400, `got ${badDate.status}`);

      const impossibleDate = await post({ ...validBooking, preferredDate: "2026-02-31" }, tCustomer);
      check("booking with impossible calendar date -> 400", impossibleDate.status === 400, `got ${impossibleDate.status}`);

      const badServiceId = await post({ ...validBooking, serviceId: "not-an-id" }, tCustomer);
      check("booking with malformed serviceId -> 400", badServiceId.status === 400, `got ${badServiceId.status}`);

      const missingService = await post(
        { ...validBooking, serviceId: "000000000000000000000000" },
        tCustomer,
      );
      check("booking a non-existent service -> 404", missingService.status === 404, `got ${missingService.status}`);

      // --- service must be approved AND available ---------------------------
      const pendingBook = await post(validBooking, tCustomer);
      check("booking a pending (unapproved) service -> 400", pendingBook.status === 400, `got ${pendingBook.status}`);

      const approve = await call(`/api/admin/services/${serviceId}`, {
        method: "PATCH",
        token: tAdmin,
        body: { approvalStatus: "approved" },
      });
      check("fixture: service approved", approve.status === 200, `got ${approve.status}`);

      const hide = await call(`/api/services/${serviceId}/availability`, {
        method: "PATCH",
        token: tTechnician,
      });
      const unavailableBook = await post(validBooking, tCustomer);
      check(
        "booking an approved but unavailable service -> 400",
        hide.status === 200 && unavailableBook.status === 400,
        `got ${unavailableBook.status}`,
      );
      await call(`/api/services/${serviceId}/availability`, { method: "PATCH", token: tTechnician });

      // --- create: server-side fields, snapshot copies, spoofed body ignored --
      const created = await post(
        {
          ...validBooking,
          problemDescription: `  ${validBooking.problemDescription}  `,
          customerName: "Spoofed Customer",
          customerEmail: admin.email,
          customerPhone: "000-000",
          technicianName: "Spoofed Tech",
          technicianEmail: "spoof@evil.test",
          serviceTitle: "Spoofed title",
          serviceImage: "https://evil.test/x.png",
          category: "AC",
          basePrice: 0,
          status: "completed",
          paymentStatus: "paid",
          finalAmount: 1,
        },
        tCustomer,
      );
      const booking = created.body?.booking;
      const bookingId = booking?._id;
      check(
        "POST /api/bookings as customer -> 201 + booking",
        created.status === 201 && !!bookingId,
        `got ${created.status} ${created.body?.message || ""}`,
      );

      if (booking) {
        check(
          "defaults: status requested, paymentStatus unpaid, finalAmount null",
          booking.status === "requested" && booking.paymentStatus === "unpaid" && booking.finalAmount === null,
          `status=${booking.status} payment=${booking.paymentStatus} final=${booking.finalAmount}`,
        );
        check(
          "service + technician details copied from the service document",
          booking.serviceId === serviceId &&
            booking.serviceTitle === svcPayload.title &&
            booking.serviceImage === svcPayload.image &&
            booking.category === svcPayload.category &&
            booking.basePrice === svcPayload.basePrice &&
            booking.technicianEmail === technician.email &&
            booking.technicianName === (technician.name || technician.email),
          JSON.stringify({
            serviceTitle: booking.serviceTitle,
            technicianEmail: booking.technicianEmail,
            basePrice: booking.basePrice,
          }),
        );
        check(
          "customer identity comes from DB, not the body",
          booking.customerEmail === customer.email && booking.customerName === (customer.name || ""),
          `got ${booking.customerEmail} / ${booking.customerName}`,
        );
        check(
          "request fields stored (trimmed phone/address/date/description)",
          booking.customerPhone === validBooking.phone &&
            booking.address === validBooking.address &&
            booking.problemDescription === validBooking.problemDescription &&
            new Date(booking.preferredDate).toISOString().slice(0, 10) === today,
          `phone=${booking.customerPhone} date=${booking.preferredDate}`,
        );
        check(
          "created document carries the exact assignment schema",
          JSON.stringify(Object.keys(booking).sort()) ===
            JSON.stringify(
              [
                "_id", "serviceId", "serviceTitle", "serviceImage", "category", "basePrice",
                "technicianName", "technicianEmail", "customerName", "customerEmail",
                "customerPhone", "address", "preferredDate", "problemDescription",
                "status", "finalAmount", "paymentStatus", "createdAt", "updatedAt",
              ].sort(),
            ),
          `keys=${Object.keys(booking).sort().join(",")}`,
        );

        const inDb = await bookingsCol.findOne({ _id: new ObjectId(bookingId) });
        check(
          "booking persisted in MongoDB with defaults",
          !!inDb && inDb.status === "requested" && inDb.paymentStatus === "unpaid" && inDb.serviceTitle === svcPayload.title,
          JSON.stringify(inDb && { status: inDb.status, payment: inDb.paymentStatus }),
        );

        // --- duplicate active request blocked (per customer + service) ------
        const dup = await post(validBooking, tCustomer);
        check(
          "duplicate active request for same service -> 409",
          dup.status === 409 && /active request/i.test(dup.body?.message || ""),
          `got ${dup.status} ${dup.body?.message}`,
        );

        const otherCustomer = await users.findOne({
          email: { $ne: customer.email },
          role: { $nin: ["technician", "admin"] },
        });
        if (otherCustomer) {
          const tOther = mint(otherCustomer.email);
          const otherCreated = await post(validBooking, tOther);
          check(
            "another customer may request the same service -> 201",
            otherCreated.status === 201 && otherCreated.body?.booking?.customerEmail === otherCustomer.email,
            `got ${otherCreated.status}`,
          );
          const otherGet = await call(`/api/bookings/${bookingId}`, { token: tOther });
          check("another customer cannot view this booking -> 403", otherGet.status === 403, `got ${otherGet.status}`);
          const otherCancel = await cancel(bookingId, tOther);
          check("another customer cannot cancel this booking -> 403", otherCancel.status === 403, `got ${otherCancel.status}`);
          const otherList = await call("/api/bookings?scope=customer&limit=100", { token: tOther });
          check(
            "another customer's list contains only their own bookings",
            otherList.status === 200 &&
              (otherList.body?.bookings || []).every((b) => b.customerEmail === otherCustomer.email) &&
              !(otherList.body?.bookings || []).some((b) => b._id === bookingId),
            `got ${otherList.status}`,
          );
        } else {
          check("second customer fixture available", false, "need two customer accounts");
        }

        // --- who can cancel: only the owning customer -------------------------
        const noTokCancel = await cancel(bookingId);
        check("PATCH cancel without token -> 401", noTokCancel.status === 401, `got ${noTokCancel.status}`);
        const techCancel = await cancel(bookingId, tTechnician);
        check("PATCH cancel as technician -> 403", techCancel.status === 403, `got ${techCancel.status}`);
        const adminCancel = await cancel(bookingId, tAdmin);
        check("PATCH cancel as admin -> 403", adminCancel.status === 403, `got ${adminCancel.status}`);
        const badCancelId = await cancel("not-an-id", tCustomer);
        check("cancel malformed booking id -> 400", badCancelId.status === 400, `got ${badCancelId.status}`);
        const missingCancel = await cancel("000000000000000000000000", tCustomer);
        check("cancel missing booking -> 404", missingCancel.status === 404, `got ${missingCancel.status}`);

        // --- read back through the existing scoped endpoints ------------------
        const mine = await call("/api/bookings?scope=customer&limit=100", { token: tCustomer });
        check(
          "customer's own list includes the new booking",
          mine.status === 200 && (mine.body?.bookings || []).some((b) => b._id === bookingId),
          `got ${mine.status}`,
        );
        const ownDetail = await call(`/api/bookings/${bookingId}`, { token: tCustomer });
        check(
          "customer GET own booking -> 200 requested",
          ownDetail.status === 200 && ownDetail.body?.booking?.status === "requested",
          `got ${ownDetail.status}`,
        );
        const techList = await call("/api/bookings?scope=technician&limit=100", { token: tTechnician });
        check(
          "technician's job list includes the assigned request",
          techList.status === 200 && (techList.body?.bookings || []).some((b) => b._id === bookingId),
          `got ${techList.status}`,
        );
        const adminList = await call("/api/bookings?scope=admin&limit=100", { token: tAdmin });
        check(
          "admin's booking list includes the request",
          adminList.status === 200 && (adminList.body?.bookings || []).some((b) => b._id === bookingId),
          `got ${adminList.status}`,
        );

        // --- cancel only while requested --------------------------------------
        const cancelled = await cancel(bookingId, tCustomer);
        check(
          "customer cancels own requested booking -> 200 cancelled",
          cancelled.status === 200 && cancelled.body?.booking?.status === "cancelled",
          `got ${cancelled.status} status=${cancelled.body?.booking?.status}`,
        );
        check(
          "cancel response keeps the rest of the document intact",
          cancelled.body?.booking?.paymentStatus === "unpaid" &&
            cancelled.body?.booking?.serviceTitle === svcPayload.title &&
            new Date(cancelled.body?.booking?.updatedAt).getTime() >= new Date(booking.createdAt).getTime(),
          JSON.stringify({ payment: cancelled.body?.booking?.paymentStatus }),
        );
        const afterCancelDb = await bookingsCol.findOne({ _id: new ObjectId(bookingId) });
        check("cancelled status persisted in MongoDB", afterCancelDb?.status === "cancelled", `got ${afterCancelDb?.status}`);

        const cancelAgain = await cancel(bookingId, tCustomer);
        check("cancelling an already-cancelled booking -> 409", cancelAgain.status === 409, `got ${cancelAgain.status}`);

        // a non-requested booking owned by this customer (seeded in-progress/completed)
        const nonRequested = await bookingsCol.findOne({
          customerEmail: customer.email,
          status: { $nin: ["requested"] },
        });
        if (nonRequested) {
          const res = await cancel(nonRequested._id.toString(), tCustomer);
          check(
            `cancelling a booking in status "${nonRequested.status}" -> 409`,
            res.status === 409,
            `got ${res.status}`,
          );
          const unchanged = await bookingsCol.findOne({ _id: nonRequested._id });
          check(
            "non-requested booking status is unchanged after refused cancel",
            unchanged?.status === nonRequested.status,
            `got ${unchanged?.status}`,
          );
        } else {
          check("non-requested booking fixture available", false, "need an accepted/in-progress/completed booking");
        }

        // --- after cancellation the same service can be requested again --------
        const rebook = await post(
          {
            ...validBooking,
            preferredDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
            problemDescription: "The touch is broken.", // exactly 20 characters
          },
          tCustomer,
        );
        check(
          "same service can be re-requested after cancellation -> 201",
          rebook.status === 201 && rebook.body?.booking?.status === "requested",
          `got ${rebook.status} ${rebook.body?.message || ""}`,
        );
        if (rebook.status === 201) {
          const dup2 = await post(validBooking, tCustomer);
          check("the new active request is again duplicate-protected -> 409", dup2.status === 409, `got ${dup2.status}`);
        }
      }

      // --- cleanup: temp bookings + temp service ----------------------------
      await bookingsCol.deleteMany({ serviceId });
      await servicesCol.deleteOne({ _id: new ObjectId(serviceId) });
      const leftover = await bookingsCol.countDocuments({ serviceId });
      check("booking + service fixtures cleaned up", leftover === 0, `leftover=${leftover}`);
    }
  }

  // ---- 8. payments ---------------------------------------------------------
  console.log("\n8. payments");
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

  // ---- 9. admin ------------------------------------------------------------
  console.log("\n9. admin");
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

  // ---- 10. services (writes, ownership, moderation) ------------------------
  console.log("\n10. services (writes + moderation)");
  if (customer && technician && admin) {
    const validService = {
      title: "Smoke Test Service",
      category: "Smartphone",
      description: "A temporary listing created and removed by the API smoke suite.",
      image: "https://i.ibb.co/example/smoke-test.jpg",
      basePrice: 25,
      estimatedDuration: "1 hour",
      serviceMode: "Home Visit",
      serviceArea: "Smoke Test Area",
    };

    // auth + role gates on create
    const noTok = await call("/api/services", { method: "POST", body: validService });
    check("POST /api/services without token -> 401", noTok.status === 401, `got ${noTok.status}`);
    const asCustomer = await call("/api/services", { method: "POST", token: tCustomer, body: validService });
    check("POST /api/services as customer -> 403", asCustomer.status === 403, `got ${asCustomer.status}`);
    const asAdmin = await call("/api/services", { method: "POST", token: tAdmin, body: validService });
    check("POST /api/services as admin -> 403 (technicians only)", asAdmin.status === 403, `got ${asAdmin.status}`);

    // Zod validation
    const invalid = await call("/api/services", {
      method: "POST",
      token: tTechnician,
      body: { ...validService, title: "x", basePrice: -5, category: "Bogus", serviceMode: "Teleport" },
    });
    check("POST invalid service payload -> 400", invalid.status === 400, `got ${invalid.status}`);
    const badImage = await call("/api/services", {
      method: "POST",
      token: tTechnician,
      body: { ...validService, image: "javascript:alert(1)" },
    });
    check("POST non-http image URL -> 400", badImage.status === 400, `got ${badImage.status}`);

    // create — spoofed ownership/moderation fields in the body must be ignored
    const created = await call("/api/services", {
      method: "POST",
      token: tTechnician,
      body: {
        ...validService,
        technicianName: "Spoofed Name",
        technicianEmail: admin.email,
        approvalStatus: "approved",
        isAvailable: false,
      },
    });
    const svc = created.body?.service;
    const id = svc?._id;
    check("POST /api/services as technician -> 201", created.status === 201 && !!id, `got ${created.status}`);
    check(
      "new service is pending + available",
      svc?.approvalStatus === "pending" && svc?.isAvailable === true,
      `status=${svc?.approvalStatus} available=${svc?.isAvailable}`,
    );
    check(
      "ownership/name come from DB identity, not the body",
      svc?.technicianEmail === technician.email && svc?.technicianName === (technician.name || technician.email),
      `got ${svc?.technicianEmail} / ${svc?.technicianName}`,
    );
    check(
      "created document carries the exact assignment schema",
      ["title", "category", "description", "image", "basePrice", "estimatedDuration", "serviceMode", "serviceArea", "technicianName", "technicianEmail", "approvalStatus", "isAvailable", "createdAt"].every(
        (key) => key in (svc || {}),
      ),
      `keys=${Object.keys(svc || {}).join(",")}`,
    );

    // not public while pending
    const pubPending = await call("/api/services?limit=100");
    check(
      "pending service absent from public catalog",
      pubPending.status === 200 && !(pubPending.body?.services || []).some((s) => s._id === id),
      `got ${pubPending.status}`,
    );
    const anonPending = await call(`/api/services/${id}`);
    check("anonymous GET pending service -> 404", anonPending.status === 404, `got ${anonPending.status}`);
    const ownerGet = await call(`/api/services/${id}`, { token: tTechnician });
    check(
      "owner GET own pending service -> 200",
      ownerGet.status === 200 && ownerGet.body?.service?._id === id,
      `got ${ownerGet.status}`,
    );
    const adminGet = await call(`/api/services/${id}`, { token: tAdmin });
    check("admin GET pending service -> 200", adminGet.status === 200, `got ${adminGet.status}`);

    // technician dashboard listing (own only)
    const mine = await call("/api/services/mine", { token: tTechnician });
    check(
      "GET /api/services/mine -> only own services + includes new",
      mine.status === 200 &&
        (mine.body?.services || []).some((s) => s._id === id) &&
        (mine.body?.services || []).every((s) => s.technicianEmail === technician.email),
      `got ${mine.status}`,
    );
    const mineNoTok = await call("/api/services/mine");
    check("GET /api/services/mine without token -> 401", mineNoTok.status === 401, `got ${mineNoTok.status}`);
    const mineCustomer = await call("/api/services/mine", { token: tCustomer });
    check("GET /api/services/mine as customer -> 403", mineCustomer.status === 403, `got ${mineCustomer.status}`);

    // another technician must not see or touch it
    const otherTech = await users.findOne({ role: "technician", email: { $ne: technician.email } });
    if (otherTech) {
      const tOther = mint(otherTech.email);
      const otherMine = await call("/api/services/mine", { token: tOther });
      check(
        "another technician's /mine excludes this service",
        otherMine.status === 200 && !(otherMine.body?.services || []).some((s) => s._id === id),
        `got ${otherMine.status}`,
      );
      const otherGet = await call(`/api/services/${id}`, { token: tOther });
      check("another technician GET pending service -> 404", otherGet.status === 404, `got ${otherGet.status}`);
      const otherPatch = await call(`/api/services/${id}`, {
        method: "PATCH",
        token: tOther,
        body: { title: "Hijacked listing" },
      });
      check("another technician PATCH -> 403", otherPatch.status === 403, `got ${otherPatch.status}`);
      const otherDelete = await call(`/api/services/${id}`, { method: "DELETE", token: tOther });
      check("another technician DELETE -> 403", otherDelete.status === 403, `got ${otherDelete.status}`);
      const otherToggle = await call(`/api/services/${id}/availability`, { method: "PATCH", token: tOther });
      check("another technician toggle -> 403", otherToggle.status === 403, `got ${otherToggle.status}`);
    } else {
      check("second-technician fixture available", false, "need two technician accounts");
    }

    // owner edits stay pending; moderation fields cannot be patched directly
    const edit = await call(`/api/services/${id}`, {
      method: "PATCH",
      token: tTechnician,
      body: { title: "Smoke Test Service (edited)" },
    });
    check(
      "PATCH own service -> 200 + pending",
      edit.status === 200 && edit.body?.service?.approvalStatus === "pending" && edit.body?.service?.title === "Smoke Test Service (edited)",
      `got ${edit.status} status=${edit.body?.service?.approvalStatus}`,
    );
    const sneaky = await call(`/api/services/${id}`, {
      method: "PATCH",
      token: tTechnician,
      body: { approvalStatus: "approved", isAvailable: false },
    });
    check("PATCH approvalStatus/isAvailable directly -> 400", sneaky.status === 400, `got ${sneaky.status}`);

    // admin moderation: only admins, only valid statuses
    const modCustomer = await call(`/api/admin/services/${id}`, {
      method: "PATCH",
      token: tCustomer,
      body: { approvalStatus: "approved" },
    });
    check("moderation as customer -> 403", modCustomer.status === 403, `got ${modCustomer.status}`);
    const modTech = await call(`/api/admin/services/${id}`, {
      method: "PATCH",
      token: tTechnician,
      body: { approvalStatus: "approved" },
    });
    check("moderation as technician -> 403", modTech.status === 403, `got ${modTech.status}`);
    const modBad = await call(`/api/admin/services/${id}`, {
      method: "PATCH",
      token: tAdmin,
      body: { approvalStatus: "pending" },
    });
    check("moderation invalid status -> 400", modBad.status === 400, `got ${modBad.status}`);
    const approve = await call(`/api/admin/services/${id}`, {
      method: "PATCH",
      token: tAdmin,
      body: { approvalStatus: "approved" },
    });
    check(
      "admin approve -> 200 approved",
      approve.status === 200 && approve.body?.service?.approvalStatus === "approved",
      `got ${approve.status}`,
    );

    // approved + available -> public
    const pubApproved = await call("/api/services?limit=100");
    check(
      "approved+available service in public catalog",
      (pubApproved.body?.services || []).some((s) => s._id === id),
      `got ${pubApproved.status}`,
    );
    const anonApproved = await call(`/api/services/${id}`);
    check(
      "anonymous GET approved service -> 200 + technician block",
      anonApproved.status === 200 &&
        anonApproved.body?.service?._id === id &&
        typeof anonApproved.body?.technician?.name === "string",
      `got ${anonApproved.status}`,
    );

    // editing an approved service sends it back to pending
    const reEdit = await call(`/api/services/${id}`, {
      method: "PATCH",
      token: tTechnician,
      body: { description: "Edited after approval — must re-enter the moderation queue." },
    });
    check(
      "editing an approved service resets it to pending",
      reEdit.status === 200 && reEdit.body?.service?.approvalStatus === "pending",
      `got ${reEdit.status} status=${reEdit.body?.service?.approvalStatus}`,
    );
    const anonAfterEdit = await call(`/api/services/${id}`);
    check("re-pending service hidden from public again -> 404", anonAfterEdit.status === 404, `got ${anonAfterEdit.status}`);

    // availability toggle: hides from public, keeps approval state
    await call(`/api/admin/services/${id}`, {
      method: "PATCH",
      token: tAdmin,
      body: { approvalStatus: "approved" },
    });
    const off = await call(`/api/services/${id}/availability`, { method: "PATCH", token: tTechnician });
    check(
      "toggle availability -> isAvailable false, stays approved",
      off.status === 200 && off.body?.service?.isAvailable === false && off.body?.service?.approvalStatus === "approved",
      `got ${off.status}`,
    );
    const anonOff = await call(`/api/services/${id}`);
    check("unavailable service hidden from public -> 404", anonOff.status === 404, `got ${anonOff.status}`);
    const on = await call(`/api/services/${id}/availability`, { method: "PATCH", token: tTechnician });
    check(
      "toggle again -> available, back in public",
      on.status === 200 && on.body?.service?.isAvailable === true,
      `got ${on.status}`,
    );

    // reject flow
    const reject = await call(`/api/admin/services/${id}`, {
      method: "PATCH",
      token: tAdmin,
      body: { approvalStatus: "rejected" },
    });
    check(
      "admin reject -> 200 rejected",
      reject.status === 200 && reject.body?.service?.approvalStatus === "rejected",
      `got ${reject.status}`,
    );
    const anonRejected = await call(`/api/services/${id}`);
    check("rejected service hidden from public -> 404", anonRejected.status === 404, `got ${anonRejected.status}`);
    const ownerRejected = await call(`/api/services/${id}`, { token: tTechnician });
    check(
      "owner still sees rejected service -> 200",
      ownerRejected.status === 200 && ownerRejected.body?.service?.approvalStatus === "rejected",
      `got ${ownerRejected.status}`,
    );

    // admin inventory
    const adminListTech = await call("/api/admin/services", { token: tTechnician });
    check("GET /api/admin/services as technician -> 403", adminListTech.status === 403, `got ${adminListTech.status}`);
    const adminList = await call("/api/admin/services?status=rejected&limit=100", { token: tAdmin });
    check(
      "GET /api/admin/services as admin -> 200 + includes service + counts",
      adminList.status === 200 &&
        (adminList.body?.services || []).some((s) => s._id === id) &&
        (adminList.body?.services || []).every((s) => s.approvalStatus === "rejected") &&
        typeof adminList.body?.counts?.pending === "number" &&
        adminList.body.counts.all >= adminList.body.services.length,
      `got ${adminList.status}`,
    );
    const adminBadFilter = await call("/api/admin/services?status=bogus", { token: tAdmin });
    check("admin services invalid status filter -> 400", adminBadFilter.status === 400, `got ${adminBadFilter.status}`);
    const modBadId = await call("/api/admin/services/not-an-id", {
      method: "PATCH",
      token: tAdmin,
      body: { approvalStatus: "approved" },
    });
    check("moderation malformed id -> 400", modBadId.status === 400, `got ${modBadId.status}`);
    const modMissing = await call("/api/admin/services/000000000000000000000000", {
      method: "PATCH",
      token: tAdmin,
      body: { approvalStatus: "approved" },
    });
    check("moderation missing service -> 404", modMissing.status === 404, `got ${modMissing.status}`);

    // delete: owner or admin only
    const delCustomer = await call(`/api/services/${id}`, { method: "DELETE", token: tCustomer });
    check("DELETE service as customer -> 403", delCustomer.status === 403, `got ${delCustomer.status}`);
    const del = await call(`/api/services/${id}`, { method: "DELETE", token: tTechnician });
    check("owner DELETE service -> 200", del.status === 200 && del.body?.success === true, `got ${del.status}`);
    const afterDel = await call(`/api/services/${id}`, { token: tTechnician });
    check("deleted service gone -> 404", afterDel.status === 404, `got ${afterDel.status}`);

    // upload endpoint: JWT + role guards, Zod validation, honest 503 without a key
    const tinyPng =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const upNoTok = await call("/api/upload/imgbb", { method: "POST", body: { image: tinyPng } });
    check("POST /api/upload/imgbb without token -> 401", upNoTok.status === 401, `got ${upNoTok.status}`);
    const upCustomer = await call("/api/upload/imgbb", { method: "POST", token: tCustomer, body: { image: tinyPng } });
    check("POST /api/upload/imgbb as customer -> 403", upCustomer.status === 403, `got ${upCustomer.status}`);
    const upBad = await call("/api/upload/imgbb", {
      method: "POST",
      token: tTechnician,
      body: { image: "not-an-image" },
    });
    check("upload non-image payload -> 400", upBad.status === 400, `got ${upBad.status}`);
    const upValid = await call("/api/upload/imgbb", { method: "POST", token: tTechnician, body: { image: tinyPng } });
    check(
      "upload valid image -> 201 (ImgBB) or 503 (no API key configured)",
      upValid.status === 201 || upValid.status === 503,
      `got ${upValid.status} ${upValid.body?.message || ""}`,
    );
    if (upValid.status === 201) {
      check("upload returns an https URL", /^https:\/\//.test(upValid.body?.url || ""), `got ${upValid.body?.url}`);
    }
  }

  // ---- 11. zero residue ---------------------------------------------------
  console.log("\n11. data integrity");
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
