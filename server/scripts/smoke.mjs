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

  // ---- 7b. technician dashboard (stats, status filter, transitions) --------
  console.log("\n7b. technician dashboard & booking transitions");
  if (customer && technician && admin) {
    const svcPayload = {
      title: "Smoke Transition Service",
      category: "AC",
      description: "Temporary service for testing technician overview stats and booking transitions.",
      image: "https://i.ibb.co/example/smoke-transition.jpg",
      basePrice: 80,
      estimatedDuration: "2 hours",
      serviceMode: "Home Visit",
      serviceArea: "Smoke Test Area",
    };
    const svcRes = await call("/api/services", { method: "POST", token: tTechnician, body: svcPayload });
    const serviceId = svcRes.body?.service?._id;
    check("fixture: transition service created", svcRes.status === 201 && !!serviceId, `got ${svcRes.status}`);

    if (serviceId) {
      await call(`/api/admin/services/${serviceId}`, {
        method: "PATCH",
        token: tAdmin,
        body: { approvalStatus: "approved" },
      });

      // Stats endpoint RBAC + shape
      const noTokStats = await call("/api/technician/stats");
      check("GET /api/technician/stats without token -> 401", noTokStats.status === 401, `got ${noTokStats.status}`);
      const custStats = await call("/api/technician/stats", { token: tCustomer });
      check("GET /api/technician/stats as customer -> 403", custStats.status === 403, `got ${custStats.status}`);
      const adminStatsRes = await call("/api/technician/stats", { token: tAdmin });
      check("GET /api/technician/stats as admin -> 403", adminStatsRes.status === 403, `got ${adminStatsRes.status}`);
      const techStats0 = await call("/api/technician/stats", { token: tTechnician });
      check(
        "GET /api/technician/stats as technician -> 200 + required stats",
        techStats0.status === 200 &&
          typeof techStats0.body?.stats?.services?.total === "number" &&
          typeof techStats0.body?.stats?.services?.approved === "number" &&
          typeof techStats0.body?.stats?.requests?.pending === "number",
        `got ${techStats0.status} ${JSON.stringify(techStats0.body?.stats)}`,
      );

      const today = new Date().toISOString().slice(0, 10);
      const bookPayload = {
        serviceId,
        phone: "+8801712345678",
        address: "House 12, Road 3, Uttara, Dhaka",
        preferredDate: today,
        problemDescription: "The air conditioner blows warm air instead of cooling the bedroom.",
      };
      const patchStatus = (id, body, token) =>
        call(`/api/bookings/${id}/status`, { method: "PATCH", token, body });

      // Create booking #1 (requested -> accepted -> in-progress -> completed)
      const b1Res = await call("/api/bookings", { method: "POST", token: tCustomer, body: bookPayload });
      const b1Id = b1Res.body?.booking?._id;
      check("fixture: booking #1 created (requested)", b1Res.status === 201 && !!b1Id, `got ${b1Res.status}`);

      if (b1Id) {
        // Pending request count increased by 1
        const techStats1 = await call("/api/technician/stats", { token: tTechnician });
        check(
          "pending requests stat increments on new booking",
          techStats1.body?.stats?.requests?.pending ===
            (techStats0.body?.stats?.requests?.pending ?? 0) + 1,
          `${techStats0.body?.stats?.requests?.pending} -> ${techStats1.body?.stats?.requests?.pending}`,
        );

        // Status filter query validation + counts
        const badStatus = await call("/api/bookings?scope=technician&status=bogus", { token: tTechnician });
        check("GET /api/bookings invalid status filter -> 400", badStatus.status === 400, `got ${badStatus.status}`);
        const reqOnly = await call("/api/bookings?scope=technician&status=requested&limit=100", {
          token: tTechnician,
        });
        check(
          "GET /api/bookings?scope=technician&status=requested returns only requested + counts",
          reqOnly.status === 200 &&
            (reqOnly.body?.bookings || []).some((b) => b._id === b1Id) &&
            (reqOnly.body?.bookings || []).every((b) => b.status === "requested") &&
            typeof reqOnly.body?.counts?.all === "number",
          `got ${reqOnly.status}`,
        );

        // Auth + role + ownership enforcement on PATCH /status
        const noTok = await patchStatus(b1Id, { status: "accepted" });
        check("PATCH status without token -> 401", noTok.status === 401, `got ${noTok.status}`);
        const asCust = await patchStatus(b1Id, { status: "accepted" }, tCustomer);
        check("PATCH status as customer -> 403", asCust.status === 403, `got ${asCust.status}`);
        const asAdm = await patchStatus(b1Id, { status: "accepted" }, tAdmin);
        check("PATCH status as admin -> 403 (owning technician only)", asAdm.status === 403, `got ${asAdm.status}`);

        const otherTech = await users.findOne({ role: "technician", email: { $ne: technician.email } });
        if (otherTech) {
          const otherRes = await patchStatus(b1Id, { status: "accepted" }, mint(otherTech.email));
          check("PATCH status as another technician -> 403", otherRes.status === 403, `got ${otherRes.status}`);
        }

        // Invalid status payload / malformed id / missing booking
        const badId = await patchStatus("not-an-id", { status: "accepted" }, tTechnician);
        check("PATCH status malformed id -> 400", badId.status === 400, `got ${badId.status}`);
        const missing = await patchStatus("000000000000000000000000", { status: "accepted" }, tTechnician);
        check("PATCH status missing booking -> 404", missing.status === 404, `got ${missing.status}`);
        const badTarget = await patchStatus(b1Id, { status: "cancelled" }, tTechnician);
        check("PATCH status to customer-only 'cancelled' -> 400", badTarget.status === 400, `got ${badTarget.status}`);

        // Invalid transitions from requested
        const skipToProg = await patchStatus(b1Id, { status: "in-progress" }, tTechnician);
        check("requested -> in-progress blocked -> 409", skipToProg.status === 409, `got ${skipToProg.status}`);
        const skipToComp = await patchStatus(b1Id, { status: "completed", finalAmount: 100 }, tTechnician);
        check("requested -> completed blocked -> 409", skipToComp.status === 409, `got ${skipToComp.status}`);

        // Valid: requested -> accepted
        const accepted = await patchStatus(b1Id, { status: "accepted" }, tTechnician);
        check(
          "requested -> accepted -> 200",
          accepted.status === 200 && accepted.body?.booking?.status === "accepted",
          `got ${accepted.status}`,
        );

        // Invalid transitions from accepted
        const accToRej = await patchStatus(b1Id, { status: "rejected" }, tTechnician);
        check("accepted -> rejected blocked -> 409", accToRej.status === 409, `got ${accToRej.status}`);
        const accToComp = await patchStatus(b1Id, { status: "completed", finalAmount: 100 }, tTechnician);
        check("accepted -> completed blocked -> 409", accToComp.status === 409, `got ${accToComp.status}`);
        const accToAcc = await patchStatus(b1Id, { status: "accepted" }, tTechnician);
        check("accepted -> accepted blocked -> 409", accToAcc.status === 409, `got ${accToAcc.status}`);

        // Valid: accepted -> in-progress
        const inProg = await patchStatus(b1Id, { status: "in-progress" }, tTechnician);
        check(
          "accepted -> in-progress -> 200",
          inProg.status === 200 && inProg.body?.booking?.status === "in-progress",
          `got ${inProg.status}`,
        );

        // Invalid transitions from in-progress
        const progToRej = await patchStatus(b1Id, { status: "rejected" }, tTechnician);
        check("in-progress -> rejected blocked -> 409", progToRej.status === 409, `got ${progToRej.status}`);
        const progToAcc = await patchStatus(b1Id, { status: "accepted" }, tTechnician);
        check("in-progress -> accepted blocked -> 409", progToAcc.status === 409, `got ${progToAcc.status}`);

        // Completing requires finalAmount > 0
        const compMissing = await patchStatus(b1Id, { status: "completed" }, tTechnician);
        check("completed without finalAmount -> 400", compMissing.status === 400, `got ${compMissing.status}`);
        const compZero = await patchStatus(b1Id, { status: "completed", finalAmount: 0 }, tTechnician);
        check("completed with finalAmount=0 -> 400", compZero.status === 400, `got ${compZero.status}`);
        const compNeg = await patchStatus(b1Id, { status: "completed", finalAmount: -50 }, tTechnician);
        check("completed with finalAmount<0 -> 400", compNeg.status === 400, `got ${compNeg.status}`);
        const compNull = await patchStatus(b1Id, { status: "completed", finalAmount: null }, tTechnician);
        check("completed with finalAmount=null -> 400", compNull.status === 400, `got ${compNull.status}`);
        const compStr = await patchStatus(b1Id, { status: "completed", finalAmount: "free" }, tTechnician);
        check("completed with non-numeric finalAmount -> 400", compStr.status === 400, `got ${compStr.status}`);

        // Valid: in-progress -> completed with finalAmount > 0
        const completed = await patchStatus(b1Id, { status: "completed", finalAmount: 95.5 }, tTechnician);
        check(
          "in-progress -> completed with finalAmount=95.5 -> 200",
          completed.status === 200 &&
            completed.body?.booking?.status === "completed" &&
            completed.body?.booking?.finalAmount === 95.5,
          `got ${completed.status} finalAmount=${completed.body?.booking?.finalAmount}`,
        );

        // Terminal: completed allows no actions
        const afterComp = await patchStatus(b1Id, { status: "in-progress" }, tTechnician);
        check("completed -> in-progress blocked -> 409", afterComp.status === 409, `got ${afterComp.status}`);
        const afterCompRe = await patchStatus(b1Id, { status: "completed", finalAmount: 120 }, tTechnician);
        check("completed -> completed blocked -> 409", afterCompRe.status === 409, `got ${afterCompRe.status}`);
      }

      // Booking #2: requested -> rejected (terminal)
      const b2Res = await call("/api/bookings", { method: "POST", token: tCustomer, body: bookPayload });
      const b2Id = b2Res.body?.booking?._id;
      if (b2Id) {
        const rejected = await patchStatus(b2Id, { status: "rejected" }, tTechnician);
        check(
          "requested -> rejected -> 200",
          rejected.status === 200 && rejected.body?.booking?.status === "rejected",
          `got ${rejected.status}`,
        );
        const afterRej = await patchStatus(b2Id, { status: "accepted" }, tTechnician);
        check("rejected -> accepted blocked -> 409", afterRej.status === 409, `got ${afterRej.status}`);
      }

      // Booking #3: requested -> cancelled by customer -> technician cannot act (terminal)
      const b3Res = await call("/api/bookings", { method: "POST", token: tCustomer, body: bookPayload });
      const b3Id = b3Res.body?.booking?._id;
      if (b3Id) {
        await call(`/api/bookings/${b3Id}/cancel`, { method: "PATCH", token: tCustomer });
        const afterCancel = await patchStatus(b3Id, { status: "accepted" }, tTechnician);
        check("cancelled -> accepted blocked -> 409", afterCancel.status === 409, `got ${afterCancel.status}`);
      }

      // Cleanup temporary fixtures
      await bookingsCol.deleteMany({ serviceId });
      await servicesCol.deleteOne({ _id: new ObjectId(serviceId) });
      const leftover = await bookingsCol.countDocuments({ serviceId });
      check("transition test fixtures cleaned up", leftover === 0, `leftover=${leftover}`);
    }
  }

  // ---- 8. payments ---------------------------------------------------------
  console.log("\n8. payments");
  if (customer && technician && admin) {
    const cust = await call("/api/payments?scope=customer", { token: tCustomer });
    check(
      "scope=customer -> 200 + revenue total",
      cust.status === 200 &&
        typeof cust.body?.revenue === "number" &&
        (cust.body?.payments || []).every((p) => p.customerEmail === customer.email),
      `got ${cust.status}`,
    );

    const spoofPayments = await call(
      `/api/payments?scope=customer&customerEmail=${encodeURIComponent(admin.email)}&email=${encodeURIComponent(admin.email)}`,
      { token: tCustomer },
    );
    check(
      "payments query ignores spoofed email params",
      spoofPayments.status === 200 &&
        (spoofPayments.body?.payments || []).every((p) => p.customerEmail === customer.email),
      `got ${spoofPayments.status}`,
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

  // ---- 8b. customer dashboard stats + checkout guards ---------------------
  console.log("\n8b. customer dashboard (stats + checkout guards)");
  if (customer && technician && admin) {
    const noTokStats = await call("/api/customer/stats");
    check("GET /api/customer/stats without token -> 401", noTokStats.status === 401, `got ${noTokStats.status}`);
    const techStatsBlocked = await call("/api/customer/stats", { token: tTechnician });
    check("GET /api/customer/stats as technician -> 403", techStatsBlocked.status === 403, `got ${techStatsBlocked.status}`);
    const adminStatsBlocked = await call("/api/customer/stats", { token: tAdmin });
    check("GET /api/customer/stats as admin -> 403", adminStatsBlocked.status === 403, `got ${adminStatsBlocked.status}`);
    const custStats0 = await call(
      `/api/customer/stats?customerEmail=${encodeURIComponent(admin.email)}&email=${encodeURIComponent(admin.email)}`,
      { token: tCustomer },
    );
    check(
      "GET /api/customer/stats as customer -> 200 + shape",
      custStats0.status === 200 &&
        typeof custStats0.body?.stats?.bookings?.total === "number" &&
        typeof custStats0.body?.stats?.bookings?.active === "number" &&
        typeof custStats0.body?.stats?.bookings?.completed === "number" &&
        typeof custStats0.body?.stats?.payments?.totalPaid === "number",
      `got ${custStats0.status}`,
    );

    const spoofBookings = await call(
      `/api/bookings?scope=customer&customerEmail=${encodeURIComponent(admin.email)}&email=${encodeURIComponent(admin.email)}`,
      { token: tCustomer },
    );
    check(
      "bookings query ignores spoofed email params",
      spoofBookings.status === 200 &&
        (spoofBookings.body?.bookings || []).every((b) => b.customerEmail === customer.email),
      `got ${spoofBookings.status}`,
    );

    // Checkout guard checks with a temporary service + booking
    const svcRes = await call("/api/services", {
      method: "POST",
      token: tTechnician,
      body: {
        title: "Smoke Checkout Service",
        category: "Refrigerator",
        description: "Temporary listing for verifying customer checkout eligibility guards.",
        image: "https://i.ibb.co/example/smoke-checkout.jpg",
        basePrice: 60,
        estimatedDuration: "1 hour",
        serviceMode: "Home Visit",
        serviceArea: "Smoke Test Area",
      },
    });
    const serviceId = svcRes.body?.service?._id;
    if (serviceId) {
      await call(`/api/admin/services/${serviceId}`, {
        method: "PATCH",
        token: tAdmin,
        body: { approvalStatus: "approved" },
      });

      const bRes = await call("/api/bookings", {
        method: "POST",
        token: tCustomer,
        body: {
          serviceId,
          phone: "+8801712345678",
          address: "House 5, Road 7, Banani, Dhaka",
          preferredDate: new Date().toISOString().slice(0, 10),
          problemDescription: "The refrigerator freezer compartment is not cooling evenly anymore.",
        },
      });
      const bookingId = bRes.body?.booking?._id;

      if (bookingId) {
        const custStats1 = await call("/api/customer/stats", { token: tCustomer });
        check(
          "customer total & active stats increment on new booking",
          custStats1.body?.stats?.bookings?.total ===
            (custStats0.body?.stats?.bookings?.total ?? 0) + 1 &&
            custStats1.body?.stats?.bookings?.active ===
              (custStats0.body?.stats?.bookings?.active ?? 0) + 1,
          `${JSON.stringify(custStats0.body?.stats?.bookings)} -> ${JSON.stringify(custStats1.body?.stats?.bookings)}`,
        );

        const checkout = (body, token) => call("/api/payments/checkout", { method: "POST", token, body });

        // Auth + role + validation
        check("POST checkout without token -> 401", (await checkout({ bookingId })).status === 401);
        check("POST checkout as technician -> 403", (await checkout({ bookingId }, tTechnician)).status === 403);
        check("POST checkout as admin -> 403", (await checkout({ bookingId }, tAdmin)).status === 403);
        check("POST checkout malformed id -> 400", (await checkout({ bookingId: "bad-id" }, tCustomer)).status === 400);
        check(
          "POST checkout missing booking -> 404",
          (await checkout({ bookingId: "000000000000000000000000" }, tCustomer)).status === 404,
        );

        // Cannot pay another customer's booking
        const otherCustomer = await users.findOne({
          email: { $ne: customer.email },
          role: { $nin: ["technician", "admin"] },
        });
        if (otherCustomer) {
          check(
            "POST checkout for another customer's booking -> 403",
            (await checkout({ bookingId }, mint(otherCustomer.email))).status === 403,
          );
        }

        // Cannot pay while requested / accepted / in-progress
        check(
          "POST checkout for requested booking -> 409",
          (await checkout({ bookingId }, tCustomer)).status === 409,
        );
        await call(`/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          token: tTechnician,
          body: { status: "accepted" },
        });
        await call(`/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          token: tTechnician,
          body: { status: "in-progress" },
        });
        check(
          "POST checkout for in-progress booking -> 409",
          (await checkout({ bookingId }, tCustomer)).status === 409,
        );

        // Complete the booking -> completed + unpaid
        await call(`/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          token: tTechnician,
          body: { status: "completed", finalAmount: 72 },
        });

        const custStats2 = await call("/api/customer/stats", { token: tCustomer });
        check(
          "customer completed & unpaidCompleted increment on completion",
          custStats2.body?.stats?.bookings?.completed ===
            (custStats0.body?.stats?.bookings?.completed ?? 0) + 1 &&
            custStats2.body?.stats?.payments?.unpaidCompleted ===
              (custStats0.body?.stats?.payments?.unpaidCompleted ?? 0) + 1,
          `${JSON.stringify(custStats2.body?.stats)}`,
        );

        // Eligible booking -> 201 (real Stripe TEST session) or 503 (unconfigured)
        const eligible = await checkout({ bookingId }, tCustomer);
        check(
          "POST checkout for completed+unpaid booking -> 201 (Stripe TEST) or 503 (unconfigured)",
          eligible.status === 503 ||
            (eligible.status === 201 &&
              typeof eligible.body?.sessionId === "string" &&
              eligible.body.sessionId.startsWith("cs_test_") &&
              typeof eligible.body?.url === "string" &&
              eligible.body.url.startsWith("https://checkout.stripe.com/")),
          `got ${eligible.status} ${eligible.body?.message || ""}`,
        );

        // Already-paid booking -> 409
        await bookingsCol.updateOne({ _id: new ObjectId(bookingId) }, { $set: { paymentStatus: "paid" } });
        check(
          "POST checkout for already-paid booking -> 409",
          (await checkout({ bookingId }, tCustomer)).status === 409,
        );

        // Verify endpoint guards (customer-only, TEST session id only)
        const verify = (body, token) => call("/api/payments/verify", { method: "POST", token, body });
        check("POST verify without token -> 401", (await verify({ sessionId: "cs_test_1234567890" })).status === 401);
        check("POST verify as technician -> 403", (await verify({ sessionId: "cs_test_1234567890" }, tTechnician)).status === 403);
        check("POST verify live session id rejected -> 400", (await verify({ sessionId: "cs_live_1234567890" }, tCustomer)).status === 400);
        check("POST verify malformed session id -> 400", (await verify({ sessionId: "bad" }, tCustomer)).status === 400);
        const verifyUnconfigured = await verify({ sessionId: "cs_test_1234567890" }, tCustomer);
        check(
          "POST verify valid TEST session id -> 503 (no key) or 400 (Stripe)",
          verifyUnconfigured.status === 503 || verifyUnconfigured.status === 400,
          `got ${verifyUnconfigured.status}`,
        );

        // Webhook endpoint guard (unconfigured 503 or missing sig 400)
        const wh = await call("/api/payments/webhook", { method: "POST", body: { type: "checkout.session.completed" } });
        check(
          "POST webhook without secret/signature -> 503 or 400",
          wh.status === 503 || wh.status === 400,
          `got ${wh.status}`,
        );
      }

      await bookingsCol.deleteMany({ serviceId });
      await servicesCol.deleteOne({ _id: new ObjectId(serviceId) });
      const leftover = await bookingsCol.countDocuments({ serviceId });
      check("customer checkout fixtures cleaned up", leftover === 0, `leftover=${leftover}`);
    }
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
        typeof list.body?.counts?.all === "number" &&
        typeof list.body?.counts?.technician === "number" &&
        list.body.users.every((u) => !("password" in u) && !("account" in u)),
      `got ${list.status}`,
    );

    const listTech = await call("/api/admin/users?role=technician&limit=100", { token: tAdmin });
    check(
      "GET /api/admin/users?role=technician filters properly",
      listTech.status === 200 &&
        (listTech.body?.users || []).every((u) => u.role === "technician"),
      `got ${listTech.status}`,
    );

    const badRoleFilter = await call("/api/admin/users?role=wizard", { token: tAdmin });
    check("GET /api/admin/users invalid role filter -> 400", badRoleFilter.status === 400, `got ${badRoleFilter.status}`);

    const listBlocked = await call("/api/admin/users", { token: tCustomer });
    check("GET /api/admin/users as customer -> 403", listBlocked.status === 403, `got ${listBlocked.status}`);

    const listTechBlocked = await call("/api/admin/users", { token: tTechnician });
    check("GET /api/admin/users as technician -> 403", listTechBlocked.status === 403, `got ${listTechBlocked.status}`);

    // Admin role-update guards
    const adminSelfRole = await call(`/api/admin/users/${admin._id}/role`, {
      method: "PATCH",
      token: tAdmin,
      body: { role: "customer" },
    });
    check(
      "admin cannot change own role -> 403",
      adminSelfRole.status === 403,
      `got ${adminSelfRole.status} ${adminSelfRole.body?.message || ""}`,
    );
    const adminUnchanged = await users.findOne({ _id: admin._id });
    check("admin role unchanged in DB after self-change attempt", adminUnchanged?.role === "admin");

    const noTokRole = await call(`/api/admin/users/${customer._id}/role`, {
      method: "PATCH",
      body: { role: "technician" },
    });
    check("PATCH user role without token -> 401", noTokRole.status === 401, `got ${noTokRole.status}`);

    const custRolePatch = await call(`/api/admin/users/${customer._id}/role`, {
      method: "PATCH",
      token: tCustomer,
      body: { role: "admin" },
    });
    check("PATCH user role as customer -> 403", custRolePatch.status === 403, `got ${custRolePatch.status}`);

    const techRolePatch = await call(`/api/admin/users/${customer._id}/role`, {
      method: "PATCH",
      token: tTechnician,
      body: { role: "admin" },
    });
    check("PATCH user role as technician -> 403", techRolePatch.status === 403, `got ${techRolePatch.status}`);

    const badRoleValue = await call(`/api/admin/users/${customer._id}/role`, {
      method: "PATCH",
      token: tAdmin,
      body: { role: "superuser" },
    });
    check("PATCH invalid role value -> 400", badRoleValue.status === 400, `got ${badRoleValue.status}`);

    const badUserId = await call("/api/admin/users/not-an-id/role", {
      method: "PATCH",
      token: tAdmin,
      body: { role: "technician" },
    });
    check("PATCH role malformed user id -> 400", badUserId.status === 400, `got ${badUserId.status}`);

    const missingUser = await call("/api/admin/users/000000000000000000000000/role", {
      method: "PATCH",
      token: tAdmin,
      body: { role: "technician" },
    });
    check("PATCH role missing user -> 404", missingUser.status === 404, `got ${missingUser.status}`);

    // Update a temporary user's role, verify, and clean up (zero residue)
    const tempEmail = `smoke-role-${Date.now()}@fixmate.test`;
    const tempInsert = await users.insertOne({
      name: "Smoke Role User",
      email: tempEmail,
      role: "customer",
      createdAt: new Date(),
    });
    const promoted = await call(`/api/admin/users/${tempInsert.insertedId}/role`, {
      method: "PATCH",
      token: tAdmin,
      body: { role: "technician" },
    });
    check(
      "admin updates another user's role -> 200 technician",
      promoted.status === 200 && promoted.body?.user?.role === "technician",
      `got ${promoted.status} role=${promoted.body?.user?.role}`,
    );
    const tempInDb = await users.findOne({ _id: tempInsert.insertedId });
    check("updated role persisted in DB", tempInDb?.role === "technician");
    await users.deleteOne({ _id: tempInsert.insertedId });

    // Admin bookings status filter + counts
    const adminBookingsFiltered = await call("/api/bookings?scope=admin&status=completed&limit=100", {
      token: tAdmin,
    });
    check(
      "GET /api/bookings?scope=admin&status=completed returns only completed + counts",
      adminBookingsFiltered.status === 200 &&
        (adminBookingsFiltered.body?.bookings || []).every((b) => b.status === "completed") &&
        typeof adminBookingsFiltered.body?.counts?.all === "number",
      `got ${adminBookingsFiltered.status}`,
    );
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
