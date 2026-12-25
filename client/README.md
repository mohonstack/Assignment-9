# FixMate Client (Next.js App Router — JavaScript)

Frontend for the FixMate repair-booking platform. **Plain JavaScript (JSX)** —
no TypeScript. Styling is plain CSS for now; Tailwind/DaisyUI arrive with the
UI stage.

## Structure

```
app/layout.js                Root layout + metadata
app/page.js                  Home page (server component, fetches the live catalog)
app/globals.css              Base styles (auth + catalog + details + dashboards)
app/sign-in/page.js          Sign-in page
app/sign-up/page.js          Sign-up page (customer | technician only)
app/dashboard/page.js        Customer dashboard (session-gated, links to My bookings)
app/dashboard/bookings/page.js   Customer: own bookings with status tabs + Cancel (requested only)
app/technician/page.js       Technician dashboard (links to /technician/services)
app/technician/services/page.js  My services: add/edit/delete, availability switch
app/admin/page.js            Admin dashboard (links to /admin/services)
app/admin/services/page.js   Service moderation: review, approve, reject
app/services/page.js         Public catalog (search, category/mode/sort, pagination)
app/services/[id]/page.js    Public service details (+ request card, technician, related)
app/services/[id]/not-found.js   Branded 404 for hidden/missing services
app/api/auth/[...all]/route.js   BetterAuth handler (sign-in/up/out, get-session)
app/api/token/route.js       POST: BetterAuth session -> JWT for the Express API
components/auth-forms.js     Shared email/password forms + role picker
components/auth-guard.js     Client session gate for dashboard pages
components/booking-request.js  "Request this repair" card (sign-in state, form, success/active notice)
components/service-card.js   Catalog card (image, chips, price, technician)
components/service-form.js   Add/edit service modal with ImgBB image upload
components/toast.js          Toast provider (success / error feedback)
components/session-link.js   Session-aware hero CTA
components/sign-out-button.js  Sign out → full navigation to "/"
lib/auth.js                  BetterAuth server config (MongoDB adapter, role hooks)
lib/auth-client.js           BetterAuth browser client
lib/dns-fix.js               DNS self-heal (shared)
lib/api.js                   API_URL + api() / getToken() / authedApi()
lib/booking-validation.js    Booking status labels + request-form validation (mirrors server)
lib/service-validation.js    Client-side service form validation + constants
lib/format.js                Price / date formatting, initials helper
lib/role-home.js             Role → landing page + safe ?redirectTo= check
instrumentation.js           Server-boot hook (DNS self-heal, second layer)
scripts/seed-admin.mjs       Manually seed/promote the admin account
scripts/auth-flow.mjs        27-check auth integration suite (npm run test:auth)
scripts/dns-fix.cjs          NODE_OPTIONS preload for Next's child processes
```

## Services system

| Route | Who | What |
|---|---|---|
| `/services` | public | Approved **and** available listings only; `q`, `category`, `mode`, `sort`, `page` filters |
| `/services/[id]` | public | Details + technician card; pending/rejected/hidden listings 404 |
| `/technician/services` | technician | Own listings only: add (image → ImgBB), edit, delete, availability switch, status tabs |
| `/admin/services` | admin | Every listing with counts, search, pagination; Approve / Reject pending rows |

- **New** listings are submitted as `pending`; **editing** any listing resets
  it to `pending` (both enforced by the server). Only an admin can approve or
  reject.
- The availability switch is independent of moderation: hiding a listing
  removes it from the public catalog without re-review.
- `authedApi()` mints a fresh JWT from the BetterAuth session
  (`POST /api/token`) before every private API call. `AuthGuard` is UX only —
  the Express API re-checks the role from MongoDB on every request.
- Uploads go through `POST /api/upload/imgbb` (proxy): the browser sends the
  image, the server holds `IMG_BB_API_KEY`. A manual image-URL field stays
  available as a fallback.
- The catalog, details page and technician info are rendered from the API on
  the server (`cache: "no-store"`), so listings approved/hidden in the
  dashboards show up immediately on refresh.

## Customer booking flow

| Route | Who | What |
|---|---|---|
| `/services/[id]` | public | "Request this repair" card: sign-in prompt for visitors, request form for customers, customer-only notice for technicians/admins |
| `/dashboard/bookings` | customer | Own bookings only (`GET /api/bookings?scope=customer`), status tabs with counts, Cancel button only for `requested` bookings |

- **Request form fields**: phone, service address, preferred date and problem
  description (**minimum 20 characters**, live counter). Only **approved and
  available** services can be requested; the server rejects anything else.
- **What the customer does NOT send**: status, paymentStatus, price, service
  title/image, technician or customer identity. The API writes
  `status: "requested"`, `paymentStatus: "unpaid"`, `finalAmount: null`, takes
  `customerName`/`customerEmail` from the database identity and copies the
  service + technician snapshot from the live service document.
- **Duplicate guard**: a customer may hold only one active request
  (`requested` / `accepted` / `in-progress`) per service — the card detects an
  existing active request and links to My bookings, and the API refuses
  duplicates with 409.
- **Cancel** is available only while the booking is still `requested`
  (`PATCH /api/bookings/:id/cancel`); the button disappears for every other
  status and the API refuses with 409. Customers can only ever see/cancel
  their own bookings (API scoping + ownership checks, 403 otherwise).
- **Role rules**: only `customer` accounts can create requests
  (`requireRole("customer")` → 403 for technicians/admins); `/dashboard/bookings`
  is wrapped in `AuthGuard roles={["customer"]}` for UX.

## Authentication (BetterAuth + JWT)

- **Registration**: customer or technician only. `role` defaults to
  `customer`; a crafted sign-up claiming `role=admin` is forced back to
  `customer` by `databaseHooks.user.create` in `lib/auth.js` — admins cannot
  register. Admins exist only via `npm run seed:admin`.
- **Additional user fields**: `role`, `phone`, `area`, `bio`
  (`user.additionalFields`). `databaseHooks.user.update` strips `role`, so
  profile edits can never change it.
- **Sessions**: httpOnly cookie via BetterAuth (`rememberMe: true` on
  sign-in) — persists across page reloads; `authClient.useSession()` in the
  client, `auth.api.getSession()` on the server.
- **JWT**: `POST /api/token` exchanges the session for a 12-hour JWT signed
  with the **shared `JWT_SECRET`**. The Express API verifies the signature
  and then **re-reads role + identity from MongoDB** — never from the token
  claims — so a stale/tampered token cannot escalate privileges.
- **Authorization**: `requireRole("customer" | "technician" | "admin")` on
  the Express side (server `middleware/auth.js`). The `AuthGuard` component
  is UX only, never security.

## Environment

Copy `.env.example` → `.env.local`:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | Express API base URL (default `http://localhost:5000`) |
| `NEXT_PUBLIC_APP_URL` | this app's public URL (redirects) |
| `MONGODB_URI` / `MONGODB_DB_NAME` | same cluster/database as the Express API |
| `JWT_SECRET` | **must match** the server's (token minting) |
| `BETTER_AUTH_SECRET` | BetterAuth session signing secret |
| `BETTER_AUTH_URL` | this app's base URL |
| `BETTER_AUTH_TRUSTED_ORIGINS` | comma-separated allowed origins — include **every** local port you dev on (Next falls back to 3001 if 3000 is busy; BetterAuth rejects sign-in/sign-up from unlisted origins) |

## Run & test

```bash
npm install
npm run dev          # http://localhost:3000 (API must run on :5000)
npm run build        # production build
npm run seed:admin   # seed/promote the admin account (manual, interactive)
npm run test:auth    # 27-check auth suite — needs API + client running
```

The auth suite covers: customer/technician sign-up, crafted `role=admin`
coerced to customer, wrong-password 401, sign-in, session persistence across
reloads, sign-out invalidation, session→JWT exchange, Express verification
(forged/expired/deleted-account tokens), role-based authorization for all
three roles, admin seeding, and zero data residue.

### DNS self-heal (this machine)

Node's c-ares resolver pointed at a local proxy (`127.0.0.1`) that is not
always running, so `mongodb+srv://` lookups failed with
`querySrv ECONNREFUSED` while browsers worked fine. Three layers fix it
automatically, all no-ops on healthy networks:

1. `next.config.mjs` — runs `lib/dns-fix.js` in Next's plain loader context,
   the only context where `dns.setServers()` demonstrably takes effect here;
2. `instrumentation.js` — second layer at server boot;
3. `scripts/dns-fix.cjs` via `NODE_OPTIONS` in `.env.local` — covers the
   child processes (build workers) that never evaluate the config.

## Remaining stages

1. Dashboards: customer payments, technician jobs/earnings, admin
   stats/users views (customer bookings is done)
2. Booking status transitions (accept / reject / start / complete) + job
   detail + Stripe checkout return handling
3. Profile editing
4. Styling stage (Tailwind/DaisyUI per assignment stack)
