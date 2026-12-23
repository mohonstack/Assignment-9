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

let client = null;
let db = null;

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

  client = new MongoClient(uri);
  await client.connect();
  db = client.db(process.env.MONGODB_DB_NAME || "fixmate");

  // Unique stripe session id => a checkout session can only ever create one payment.
  await db
    .collection("payments")
    .createIndex({ stripeSessionId: 1 }, { unique: true });

  // Booking ownership lookups (customer dashboard / technician job list).
  await db
    .collection("bookings")
    .createIndex({ customerEmail: 1, createdAt: -1 });
  await db
    .collection("bookings")
    .createIndex({ technicianEmail: 1, createdAt: -1 });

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
