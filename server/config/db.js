/**
 * ===========================================================================
 * MongoDB connection + application collection accessors.
 * ===========================================================================
 *
 * The database is the SAME one BetterAuth uses on the client app:
 *  - `user`, `session`, `account`, `verification` -> created/managed by BetterAuth
 *  - `services`, `bookings`, `payments`            -> created/managed by this server
 *
 * Requirement: exactly four application collections. `users` below points at
 * BetterAuth's `user` collection (our "users" collection). The three
 * BetterAuth-owned auth collections are never written to by this API.
 *
 * All credentials come from environment variables (MONGODB_URI,
 * MONGODB_DB_NAME) — nothing is hardcoded here.
 */
import { MongoClient } from "mongodb";
import { setServers } from "node:dns";
import { resolveSrv } from "node:dns/promises";

let client = null;
let db = null;

/**
 * Self-heal the DNS resolver before the first SRV lookup.
 *
 * Node's c-ares uses the machine's resolver, which on some setups is a local
 * proxy (127.0.0.1) that is not always running — MongoDB `mongodb+srv://`
 * lookups then fail with `querySrv ECONNREFUSED` while browsers (which use
 * the OS resolver) work fine. On such infrastructure failures we switch to a
 * list of public resolvers and verify with a bounded retry loop (local DNS
 * can flap when a VPN/proxy tool toggles, so a single re-probe is not
 * enough). Healthy machines pass the first probe and pay nothing; hosts
 * where every resolver is down proceed anyway (the driver succeeds once the
 * network recovers, servers stay public). Plain `mongodb://` URIs use the
 * OS resolver and are skipped.
 */
const PUBLIC_DNS = ["8.8.8.8", "1.1.1.1", "8.8.4.4", "9.9.9.9"];
const RETRYABLE = ["ECONNREFUSED", "ETIME", "ETIMEDOUT", "EAI_AGAIN"];
const SWITCHABLE = ["ECONNREFUSED", "ETIME", "ETIMEDOUT"];

async function ensureSrvResolvable(uri) {
  if (!uri.startsWith("mongodb+srv://")) return;
  const host = uri.match(/^\+?mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/)?.[1];
  if (!host) return;
  const srvHost = `_mongodb._tcp.${host}`;
  let switched = false;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await resolveSrv(srvHost);
      if (attempt > 1) {
        console.warn("Local DNS resolver unreachable — using public resolvers.");
      }
      return;
    } catch (err) {
      if (!err || !RETRYABLE.includes(err.code)) return; // real config error
      if (!switched && SWITCHABLE.includes(err.code)) {
        setServers(PUBLIC_DNS);
        switched = true;
      }
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }
}

/**
 * Opens the shared connection (idempotent) and ensures the indexes the
 * assignment requires:
 *   - email                    -> `user.email` (unique; BetterAuth normally
 *                                 already creates it, so we check first)
 *   - service ownership        -> `services.technicianEmail`
 *   - booking ownership        -> `bookings.customerEmail` / `technicianEmail`
 *   - unique payment session   -> `payments.stripeSessionId` (unique)
 */
async function connectDB() {
  if (db) return db;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not set. Add it to the server .env file.");
  }

  await ensureSrvResolvable(uri);

  // Brief connect retry: the resolver may be healthy while the network
  // flaps for a moment (VPN/proxy toggling). Only transient errors are
  // retried — a bad URI/auth failure fails fast.
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      client = new MongoClient(uri);
      await client.connect();
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      if (!err || !RETRYABLE.includes(err.code)) throw err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  if (lastErr) throw lastErr;
  db = client.db(process.env.MONGODB_DB_NAME || "fixmate");

  // Unique stripe session id => a checkout session can only ever create one payment.
  await db
    .collection("payments")
    .createIndex({ stripeSessionId: 1 }, { unique: true });

  // Unique booking id => even if two checkout sessions exist for the same
  // booking, at most one payment document can ever be saved for it.
  try {
    await db
      .collection("payments")
      .createIndex({ bookingId: 1 }, { unique: true, name: "one_payment_per_booking" });
  } catch (err) {
    console.warn(
      "Could not create the one-payment-per-booking unique index:",
      err.message,
    );
  }

  // Booking ownership lookups (customer dashboard / technician job list).
  await db
    .collection("bookings")
    .createIndex({ customerEmail: 1, createdAt: -1 });
  await db
    .collection("bookings")
    .createIndex({ technicianEmail: 1, createdAt: -1 });

  // At most one ACTIVE booking per customer + service (duplicate-request
  // guard enforced at the database level as well as in the controller). If
  // an existing dataset already violates it, boot still succeeds and the
  // controller check keeps guarding new requests.
  try {
    await db.collection("bookings").createIndex(
      { customerEmail: 1, serviceId: 1 },
      {
        unique: true,
        name: "one_active_booking_per_service",
        partialFilterExpression: {
          status: { $in: ["requested", "accepted", "in-progress"] },
        },
      },
    );
  } catch (err) {
    console.warn(
      "Could not create the active-booking unique index (duplicate active bookings exist?):",
      err.message,
    );
  }

  // Catalog listing + moderation queue.
  await db
    .collection("services")
    .createIndex({ approvalStatus: 1, isAvailable: 1, createdAt: -1 });

  // Service ownership: the "my services" dashboard and owner-scoped edits.
  await db
    .collection("services")
    .createIndex({ technicianEmail: 1, createdAt: -1 });

  // BetterAuth owns `user` and normally already enforces a unique email
  // (`user_email_uidx`). Creating the same key under a different name throws,
  // so check first and only create it when it is genuinely missing.
  const userEmailIndexes = await db.collection("user").indexes();
  const hasEmailIndex = userEmailIndexes.some(
    (idx) => idx.key && idx.key.email === 1,
  );
  if (!hasEmailIndex) {
    await db.collection("user").createIndex({ email: 1 }, { unique: true });
  }

  console.log("MongoDB connected:", db.databaseName);
  return db;
}

function getDB() {
  if (!db)
    throw new Error("MongoDB is not connected yet. Call connectDB() first.");
  return db;
}

/** The four application collections, named as the assignment requires. */
function collections() {
  const database = getDB();
  return {
    // BetterAuth owns this collection; we only read role/profile fields from it.
    users: database.collection("user"),
    services: database.collection("services"),
    bookings: database.collection("bookings"),
    payments: database.collection("payments"),
  };
}

export { connectDB, getDB, collections };
