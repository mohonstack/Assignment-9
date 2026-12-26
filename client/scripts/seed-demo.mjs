#!/usr/bin/env node
/**
 * Seed realistic demo data for every FixMate role (customer, technician, admin).
 *
 * Run manually when you want a populated database for a UI walkthrough:
 *   node scripts/seed-demo.mjs                     # uses DEMO_PASSWORD or FixMate@2026
 *   node scripts/seed-demo.mjs --password 'YourDemoPass123!'
 *
 * Idempotent:
 *   - demo users are upserted by email (their credential password is set/reset
 *     to the demo password; existing profiles are enriched, never wiped)
 *   - demo services / bookings / payments are tagged `demoTag: "fixmate-demo"`
 *     and replaced on each run with stable IDs
 *   - pre-existing user-created listings, bookings and payments are untouched
 *
 * Demo password is for local/demo walkthroughs only — change it before any
 * real deployment. Never commit a real secret password to source control.
 */
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { setServers } from "node:dns"
import { MongoClient, ObjectId } from "mongodb"
import { hashPassword } from "better-auth/crypto"

setServers(["8.8.8.8", "1.1.1.1"])

const args = process.argv.slice(2)
const pwIndex = args.indexOf("--password")
const demoPassword = (pwIndex >= 0 ? args[pwIndex + 1] : process.env.DEMO_PASSWORD || "FixMate@2026").trim()
if (demoPassword.length < 8) {
  console.error("Demo password must be at least 8 characters.")
  process.exit(1)
}

function readEnvFile(path) {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return ""
  }
}
const envText = readEnvFile("./.env") + "\n" + readEnvFile("./.env.local")
function envValue(key) {
  const match = envText.match(new RegExp(`^${key}=(.*)$`, "m"))
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : ""
}

const uri = envValue("MONGODB_URI")
if (!uri) {
  console.error("MONGODB_URI not found in .env / .env.local — set it first.")
  process.exit(1)
}
const dbName = envValue("MONGODB_DB_NAME") || "fixmate"
const currency = (envValue("STRIPE_CURRENCY") || "usd").toLowerCase()
const db = new MongoClient(uri)

/** Deterministic ObjectId from a stable key so re-seeds keep the same IDs. */
function stableId(key) {
  return new ObjectId(createHash("sha256").update(`fixmate-demo:${key}`).digest().subarray(0, 12))
}
const sid = (key) => String(stableId(`service:${key}`))
const bid = (key) => String(stableId(`booking:${key}`))

const IMAGES = {
  phone: "https://i.ibb.co/93SKmzbg/fixmate-phone-repair.jpg",
  laptop: "https://i.ibb.co/Z6pKWhrt/fixmate-laptop-repair.jpg",
  ac: "https://i.ibb.co/NdsFxw60/fixmate-ac-service.jpg",
  fridge: "https://i.ibb.co/svM89JZq/fixmate-fridge-repair.jpg",
}

const USERS = [
  {
    email: "admin@fixmate.dev",
    name: "FixMate Admin",
    role: "admin",
    phone: "+8801710001000",
    area: "Banani, Dhaka",
    bio: "Platform administrator — service moderation, user roles, bookings and payments.",
  },
  {
    email: "customer@fixmate.dev",
    name: "Sadia Rahman",
    role: "customer",
    phone: "+8801822334455",
    area: "Uttara, Dhaka",
    bio: "",
  },
  {
    email: "nusrat@fixmate.dev",
    name: "Nusrat Jahan",
    role: "customer",
    phone: "+8801712987654",
    area: "Dhanmondi, Dhaka",
    bio: "",
  },
  {
    email: "rafiq@fixmate.dev",
    name: "Rafiqul Islam",
    role: "customer",
    phone: "+8801911554433",
    area: "Mirpur, Dhaka",
    bio: "",
  },
  {
    email: "technician@fixmate.dev",
    name: "Tanvir Ahmed",
    role: "technician",
    phone: "+8801711223344",
    area: "Dhanmondi, Dhaka",
    bio: "Certified appliance and device technician — 8 years fixing phones, laptops, ACs and fridges across Dhaka. Genuine parts, 90-day warranty on every job.",
  },
  {
    email: "kamal@fixmate.dev",
    name: "Kamal Hossain",
    role: "technician",
    phone: "+8801819123456",
    area: "Mohammadpur, Dhaka",
    bio: "AC, refrigerator and washing machine specialist with 11 years of field experience. Same-day home visits and upfront quotes.",
  },
  {
    email: "farhana@fixmate.dev",
    name: "Farhana Chowdhury",
    role: "technician",
    phone: "+8801677558899",
    area: "Banani, Dhaka",
    bio: "Smartphone, laptop and smart-TV repair specialist. Board-level diagnostics, data-safe repairs and a 60-day parts warranty.",
  },
]

// Existing approved listings from the original dataset are kept as-is.
// These are additional demo listings covering every category, mode and state.
const SERVICES = [
  {
    key: "samsung-screen",
    title: "Samsung Galaxy Screen & Battery Replacement",
    category: "Smartphone",
    description: "Cracked AMOLED display or battery draining in a few hours? We replace the panel and battery with genuine-grade parts, reseal the frame and calibrate touch response before handover.",
    image: IMAGES.phone,
    basePrice: 55,
    estimatedDuration: "1–2 hours",
    serviceMode: "Home Visit",
    serviceArea: "Dhanmondi, Mirpur & Uttara, Dhaka",
    technicianEmail: "technician@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 2,
  },
  {
    key: "ac-jet-wash",
    title: "Split AC Deep Cleaning & Jet Wash",
    category: "AC",
    description: "High-pressure jet wash of indoor and outdoor coils, filter sanitising, drain line flush and cooling-performance check. Ideal before summer, with no mess left behind.",
    image: IMAGES.ac,
    basePrice: 28,
    estimatedDuration: "1 hour",
    serviceMode: "Home Visit",
    serviceArea: "Mohammadpur, Dhanmondi & Mirpur, Dhaka",
    technicianEmail: "kamal@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 3,
  },
  {
    key: "washer-motor",
    title: "Washing Machine Drum & Motor Repair",
    category: "Washing Machine",
    description: "Machine not spinning, draining or making a grinding noise? We inspect the drum bearings, belt, motor and pump on-site, explain the exact cost, then repair with tested spares.",
    image: IMAGES.fridge,
    basePrice: 38,
    estimatedDuration: "1.5–2 hours",
    serviceMode: "Home Visit",
    serviceArea: "Mirpur & Mohammadpur, Dhaka",
    technicianEmail: "kamal@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 4,
  },
  {
    key: "fridge-compressor",
    title: "Refrigerator Compressor & Gas Top-up",
    category: "Refrigerator",
    description: "Full cooling-system diagnosis including compressor relay, thermostat, capillary line and R600a gas charge. We pressure-test for leaks and verify temperature stability before leaving.",
    image: IMAGES.fridge,
    basePrice: 65,
    estimatedDuration: "2–3 hours",
    serviceMode: "Home Visit",
    serviceArea: "Dhanmondi, Banani & Uttara, Dhaka",
    technicianEmail: "kamal@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 5,
  },
  {
    key: "macbook-diagnostics",
    title: "MacBook Battery & Logic Board Diagnostics",
    category: "Laptop & PC",
    description: "Comprehensive board-level inspection for MacBook models that won't charge, power on or hold a battery charge. Includes detailed fault report and a fixed-price repair quote.",
    image: IMAGES.laptop,
    basePrice: 75,
    estimatedDuration: "2–4 hours",
    serviceMode: "Shop Drop-off",
    serviceArea: "Banani workshop, Dhaka",
    technicianEmail: "farhana@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 6,
  },
  {
    key: "android-water",
    title: "Android Phone Water Damage Recovery",
    category: "Smartphone",
    description: "Ultrasonic board cleaning, corrosion removal and component-level recovery for phones dropped in water. We back up accessible data first and quote only after a full inspection.",
    image: IMAGES.phone,
    basePrice: 32,
    estimatedDuration: "2–3 hours",
    serviceMode: "Shop Drop-off",
    serviceArea: "Banani workshop, Dhaka",
    technicianEmail: "farhana@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 7,
  },
  {
    key: "tv-backlight",
    title: "Smart TV Motherboard & Backlight Repair",
    category: "TV",
    description: "No picture but sound, flickering backlight or dead HDMI ports? We test LED strips, power board and mainboard on-site and restore picture quality with genuine replacement parts.",
    image: IMAGES.ac,
    basePrice: 60,
    estimatedDuration: "1.5–2.5 hours",
    serviceMode: "Home Visit",
    serviceArea: "Uttara, Banani & Dhanmondi, Dhaka",
    technicianEmail: "farhana@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 8,
  },
  {
    key: "laptop-screen",
    title: "Laptop Screen Replacement (Full HD IPS)",
    category: "Laptop & PC",
    description: "Cracked, flickering or dead-pixel laptop display replaced with a matching Full HD IPS panel. We verify colour, brightness and webcam function before returning your laptop.",
    image: IMAGES.laptop,
    basePrice: 48,
    estimatedDuration: "1–2 hours",
    serviceMode: "Shop Drop-off",
    serviceArea: "Banani workshop, Dhaka",
    technicianEmail: "farhana@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 9,
  },
  {
    key: "ac-installation",
    title: "Split AC Installation & Relocation",
    category: "AC",
    description: "Safe uninstall and re-install of split AC units including copper line brazing, vacuuming, gas top-up and wall-bracket mounting for a clean, leak-free setup.",
    image: IMAGES.ac,
    basePrice: 50,
    estimatedDuration: "2–3 hours",
    serviceMode: "Home Visit",
    serviceArea: "Dhaka metro",
    technicianEmail: "kamal@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: true,
    daysAgo: 10,
  },
  {
    key: "electrical-safety",
    title: "Ceiling Fan & Switchboard Safety Check",
    category: "Electrical",
    description: "Full inspection of ceiling fan wiring, regulators, switchboards and earthing. We tighten loose connections, replace worn switches and flag any shock or fire hazards.",
    image: IMAGES.ac,
    basePrice: 22,
    estimatedDuration: "1 hour",
    serviceMode: "Home Visit",
    serviceArea: "Mohammadpur & Mirpur, Dhaka",
    technicianEmail: "kamal@fixmate.dev",
    approvalStatus: "pending",
    isAvailable: true,
    daysAgo: 1,
  },
  {
    key: "tv-panel",
    title: "LED TV Screen Panel Replacement",
    category: "TV",
    description: "Physically cracked LED TV panels replaced on-site for 32 to 55 inch models. Panel availability is confirmed before booking and old panels are taken back for recycling.",
    image: IMAGES.ac,
    basePrice: 120,
    estimatedDuration: "2 hours",
    serviceMode: "Home Visit",
    serviceArea: "Banani & Uttara, Dhaka",
    technicianEmail: "farhana@fixmate.dev",
    approvalStatus: "pending",
    isAvailable: true,
    daysAgo: 1,
  },
  {
    key: "micro-soldering",
    title: "PCB Soldering & Micro-Soldering",
    category: "Laptop & PC",
    description: "Board-level micro-soldering for damaged charging ICs, power rails and connector faults on laptops and phones, performed under a microscope with ESD-safe equipment.",
    image: IMAGES.laptop,
    basePrice: 90,
    estimatedDuration: "3–5 hours",
    serviceMode: "Shop Drop-off",
    serviceArea: "Banani workshop, Dhaka",
    technicianEmail: "farhana@fixmate.dev",
    approvalStatus: "rejected",
    isAvailable: true,
    daysAgo: 12,
  },
  {
    key: "emergency-wiring",
    title: "Emergency Home Electrical Wiring Fix",
    category: "Electrical",
    description: "Priority call-out for tripping breakers, burnt sockets and short circuits. Temporarily paused while spare parts are restocked.",
    image: IMAGES.ac,
    basePrice: 45,
    estimatedDuration: "1–2 hours",
    serviceMode: "Home Visit",
    serviceArea: "Dhaka metro",
    technicianEmail: "kamal@fixmate.dev",
    approvalStatus: "approved",
    isAvailable: false,
    daysAgo: 14,
  },
]

const serviceByKey = Object.fromEntries(SERVICES.map((s) => [s.key, sid(s.key)]))

const BOOKINGS = [
  {
    key: "nusrat-ac-clean",
    serviceKey: "ac-jet-wash",
    customerEmail: "nusrat@fixmate.dev",
    customerName: "Nusrat Jahan",
    customerPhone: "+8801712987654",
    address: "Flat 4B, Road 11, Dhanmondi, Dhaka",
    preferredDateDaysAhead: 2,
    problemDescription: "Both split ACs in the bedrooms have dusty filters, weak airflow and a musty smell when switched on. Would like a thorough jet wash this week.",
    status: "requested",
    paymentStatus: "unpaid",
    finalAmount: null,
    daysAgo: 1,
  },
  {
    key: "nusrat-samsung",
    serviceKey: "samsung-screen",
    customerEmail: "nusrat@fixmate.dev",
    customerName: "Nusrat Jahan",
    customerPhone: "+8801712987654",
    address: "Flat 4B, Road 11, Dhanmondi, Dhaka",
    preferredDateDaysAhead: 1,
    problemDescription: "My Galaxy S23 screen cracked after a fall and there are green lines across the right side. Touch still works in most places.",
    status: "accepted",
    paymentStatus: "unpaid",
    finalAmount: null,
    daysAgo: 3,
  },
  {
    key: "rafiq-washer",
    serviceKey: "washer-motor",
    customerEmail: "rafiq@fixmate.dev",
    customerName: "Rafiqul Islam",
    customerPhone: "+8801911554433",
    address: "House 22, Road 4, Block C, Mirpur 11, Dhaka",
    preferredDateDaysAhead: 0,
    problemDescription: "The washing machine fills and washes fine but stops during spin with a loud rattling noise and leaves clothes soaked.",
    status: "in-progress",
    paymentStatus: "unpaid",
    finalAmount: null,
    daysAgo: 4,
  },
  {
    key: "rafiq-macbook",
    serviceKey: "macbook-diagnostics",
    customerEmail: "rafiq@fixmate.dev",
    customerName: "Rafiqul Islam",
    customerPhone: "+8801911554433",
    address: "House 22, Road 4, Block C, Mirpur 11, Dhaka",
    preferredDateDaysAhead: -5,
    problemDescription: "MacBook Pro 2019 suddenly stopped charging and will not power on without the magsafe adapter being wiggled.",
    status: "completed",
    paymentStatus: "paid",
    finalAmount: 78,
    daysAgo: 9,
    paid: true,
  },
  {
    key: "sadia-tv",
    serviceKey: "tv-backlight",
    customerEmail: "customer@fixmate.dev",
    customerName: "Sadia Rahman",
    customerPhone: "+8801822334455",
    address: "House 12, Road 7, Sector 4, Uttara, Dhaka",
    preferredDateDaysAhead: -4,
    problemDescription: "The 50-inch smart TV has sound but the picture is completely dark. A torch held to the screen shows a faint image, so I think the backlight failed.",
    status: "completed",
    paymentStatus: "paid",
    finalAmount: 62,
    daysAgo: 8,
    paid: true,
  },
  {
    key: "nusrat-android",
    serviceKey: "android-water",
    customerEmail: "nusrat@fixmate.dev",
    customerName: "Nusrat Jahan",
    customerPhone: "+8801712987654",
    address: "Flat 4B, Road 11, Dhanmondi, Dhaka",
    preferredDateDaysAhead: -3,
    problemDescription: "Phone slipped into a sink of water. It switched off immediately; I need the board cleaned and, if possible, family photos recovered from storage.",
    status: "completed",
    paymentStatus: "unpaid",
    finalAmount: 35,
    daysAgo: 6,
  },
  {
    key: "rafiq-laptop-screen",
    serviceKey: "laptop-screen",
    customerEmail: "rafiq@fixmate.dev",
    customerName: "Rafiqul Islam",
    customerPhone: "+8801911554433",
    address: "House 22, Road 4, Block C, Mirpur 11, Dhaka",
    preferredDateDaysAhead: -2,
    problemDescription: "Laptop screen has vertical pink lines and a cracked corner after the laptop fell off a low table.",
    status: "cancelled",
    paymentStatus: "unpaid",
    finalAmount: null,
    daysAgo: 5,
  },
  {
    key: "sadia-ac-install",
    serviceKey: "ac-installation",
    customerEmail: "customer@fixmate.dev",
    customerName: "Sadia Rahman",
    customerPhone: "+8801822334455",
    address: "House 12, Road 7, Sector 4, Uttara, Dhaka",
    preferredDateDaysAhead: -6,
    problemDescription: "Need to move a 1.5-ton split AC from the old apartment to the new one in the same building, including reinstallation.",
    status: "rejected",
    paymentStatus: "unpaid",
    finalAmount: null,
    daysAgo: 10,
  },
  {
    key: "nusrat-fridge",
    serviceKey: "fridge-compressor",
    customerEmail: "nusrat@fixmate.dev",
    customerName: "Nusrat Jahan",
    customerPhone: "+8801712987654",
    address: "Flat 4B, Road 11, Dhanmondi, Dhaka",
    preferredDateDaysAhead: -8,
    problemDescription: "Side-by-side fridge is running but the freezer is warm and there is a clicking sound every few minutes from the back.",
    status: "completed",
    paymentStatus: "paid",
    finalAmount: 68,
    daysAgo: 12,
    paid: true,
  },
  {
    key: "rafiq-ac-service",
    serviceKey: "ac-jet-wash",
    customerEmail: "rafiq@fixmate.dev",
    customerName: "Rafiqul Islam",
    customerPhone: "+8801911554433",
    address: "House 22, Road 4, Block C, Mirpur 11, Dhaka",
    preferredDateDaysAhead: 3,
    problemDescription: "Living-room split AC is leaking water onto the floor and the airflow smells musty even after cleaning the filters myself.",
    status: "accepted",
    paymentStatus: "unpaid",
    finalAmount: null,
    daysAgo: 2,
  },
  {
    key: "rafiq-iphone",
    serviceKey: "existing:iPhone Screen Replacement (Original OLED)",
    customerEmail: "rafiq@fixmate.dev",
    customerName: "Rafiqul Islam",
    customerPhone: "+8801911554433",
    address: "House 22, Road 4, Block C, Mirpur 11, Dhaka",
    preferredDateDaysAhead: -10,
    problemDescription: "Dropped my iPhone 12 and the OLED display has dark spots along the bottom edge while touch still responds.",
    status: "completed",
    paymentStatus: "unpaid",
    finalAmount: 48,
    daysAgo: 13,
  },
]

const daysFromNow = (days) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + days)
  return d
}

try {
  await db.connect()
  const database = db.db(dbName)
  const users = database.collection("user")
  const accounts = database.collection("account")
  const servicesCol = database.collection("services")
  const bookingsCol = database.collection("bookings")
  const paymentsCol = database.collection("payments")

  const userIds = {}
  const passwordHash = await hashPassword(demoPassword)

  for (const u of USERS) {
    const now = new Date()
    const existing = await users.findOne({ email: u.email })
    let userId
    if (existing) {
      userId = existing._id
      await users.updateOne(
        { _id: userId },
        {
          $set: {
            name: u.name,
            role: u.role,
            phone: u.phone,
            area: u.area,
            bio: u.bio,
            updatedAt: now,
          },
        },
      )
    } else {
      userId = stableId(`user:${u.email}`)
      await users.insertOne({
        _id: userId,
        name: u.name,
        email: u.email,
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
        role: u.role,
        phone: u.phone,
        area: u.area,
        bio: u.bio,
      })
    }
    userIds[u.email] = userId

    const credential = await accounts.findOne({
      providerId: "credential",
      userId: { $in: [userId, String(userId)] },
    })
    if (credential) {
      await accounts.updateOne(
        { _id: credential._id },
        {
          $set: {
            password: passwordHash,
            userId, // ensure ObjectId for BetterAuth's sign-in lookup
            updatedAt: now,
          },
        },
      )
    } else {
      await accounts.insertOne({
        _id: stableId(`account:${u.email}`),
        accountId: String(userId),
        providerId: "credential",
        userId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      })
    }
  }
  console.log(`+ ${USERS.length} demo user accounts (customer, technician, admin) ready`)

  // Remove only previous demo fixtures so re-seeding is idempotent.
  await servicesCol.deleteMany({ demoTag: "fixmate-demo" })
  await bookingsCol.deleteMany({ demoTag: "fixmate-demo" })
  await paymentsCol.deleteMany({ demoTag: "fixmate-demo" })

  const nameByEmail = Object.fromEntries(USERS.map((u) => [u.email, u.name]))

  const serviceDocs = SERVICES.map((s) => ({
    _id: stableId(`service:${s.key}`),
    title: s.title,
    category: s.category,
    description: s.description,
    image: s.image,
    basePrice: s.basePrice,
    estimatedDuration: s.estimatedDuration,
    serviceMode: s.serviceMode,
    serviceArea: s.serviceArea,
    technicianName: nameByEmail[s.technicianEmail],
    technicianEmail: s.technicianEmail,
    approvalStatus: s.approvalStatus,
    isAvailable: s.isAvailable,
    createdAt: daysFromNow(-s.daysAgo),
    demoTag: "fixmate-demo",
  }))
  await servicesCol.insertMany(serviceDocs)
  console.log(`+ ${serviceDocs.length} demo services (approved, pending, rejected, unavailable)`)

  const baselineServices = await servicesCol
    .find({ demoTag: { $ne: "fixmate-demo" } })
    .toArray()
  const baselineByTitle = Object.fromEntries(baselineServices.map((s) => [s.title, s]))

  const bookingDocs = []
  for (const b of BOOKINGS) {
    const svc = b.serviceKey.startsWith("existing:")
      ? baselineByTitle[b.serviceKey.slice("existing:".length)]
      : serviceDocs.find((s) => s._id.equals(stableId(`service:${b.serviceKey}`)))
    if (!svc) throw new Error(`Service fixture missing for booking ${b.key}`)
    const createdAt = daysFromNow(-b.daysAgo)
    bookingDocs.push({
      _id: stableId(`booking:${b.key}`),
      serviceId: String(svc._id),
      serviceTitle: svc.title,
      serviceImage: svc.image,
      category: svc.category,
      basePrice: svc.basePrice,
      technicianName: svc.technicianName,
      technicianEmail: svc.technicianEmail,
      customerName: b.customerName,
      customerEmail: b.customerEmail,
      customerPhone: b.customerPhone,
      address: b.address,
      preferredDate: daysFromNow(b.preferredDateDaysAhead),
      problemDescription: b.problemDescription,
      status: b.status,
      paymentStatus: b.paymentStatus,
      finalAmount: b.finalAmount,
      createdAt,
      updatedAt: createdAt,
      demoTag: "fixmate-demo",
    })
  }
  await bookingsCol.insertMany(bookingDocs)
  console.log(`+ ${bookingDocs.length} demo bookings (all lifecycle statuses)`)

  const paymentDocs = bookingDocs
    .filter((b) => BOOKINGS.find((x) => bid(x.key) === String(b._id))?.paid)
    .map((b, index) => {
      const paidAt = new Date(b.createdAt.getTime() + 1000 * 60 * 60 * 24)
      return {
        _id: stableId(`payment:${b._id}`),
        bookingId: String(b._id),
        serviceId: b.serviceId,
        serviceTitle: b.serviceTitle,
        stripeSessionId: `cs_test_demo_${b._id}`,
        transactionId: `pi_demo_${b._id}`,
        amount: b.finalAmount,
        currency,
        customer: { name: b.customerName, email: b.customerEmail },
        technician: { name: b.technicianName, email: b.technicianEmail },
        customerEmail: b.customerEmail,
        technicianEmail: b.technicianEmail,
        paidAt,
        createdAt: paidAt,
        demoTag: "fixmate-demo",
      }
    })
  if (paymentDocs.length) await paymentsCol.insertMany(paymentDocs)
  console.log(`+ ${paymentDocs.length} demo payment receipts & technician earnings`)

  // Clear stale smoke-test residue (an interrupted smoke run left this behind).
  const smokeResidue = await servicesCol.deleteMany({
    title: "Smoke Booking Service",
    description: /temporary listing created for the booking smoke tests/i,
  })
  if (smokeResidue.deletedCount) {
    console.log(`- removed ${smokeResidue.deletedCount} interrupted smoke-test listing(s)`)
  }

  console.log("\nDemo sign-in credentials (all demo roles share one password):")
  for (const u of USERS) console.log(`  ${u.role.padEnd(10)} ${u.email}`)
  console.log(`  password: ${demoPassword}`)
} catch (error) {
  console.error("Demo seed failed:", error.message)
  process.exitCode = 1
} finally {
  await db.close()
}
