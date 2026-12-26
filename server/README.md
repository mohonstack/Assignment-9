# FixMate Server (Express + MongoDB)

Backend API for the FixMate repair-booking platform. Plain **JavaScript** (ESM),
Express 5, MongoDB — no TypeScript, no build step.

## Structure (modular, one concern per file)

```
index.js                  App assembly: CORS → JSON → system routes → /api → 404 → error handler → boot
config/db.js              MongoDB connection, required indexes, collections()  (the 4 app collections)
middleware/error.js       ApiError, notFoundHandler, errorHandler  (centralised JSON errors)
middleware/auth.js        requireAuth / requireRole / optionalAuth (JWT, role from DB)
middleware/validate.js    validate / validateQuery (Zod), parsePagination, assertEnv
validators/schemas.js     Zod schemas for every incoming payload & query string
controllers/*.js          One controller per resource
routes/*.js               Router wiring (static paths registered before /:id)
scripts/smoke.mjs         144-check API test suite (145 with IMG_BB_API_KEY set)
```

## The four application collections

| Collection | Owner | Key fields / relationships |
|---|---|---|
| `user` | BetterAuth | `email` (unique), `name`, `image`, **`role`** (customer/technician/admin), **`phone`**, **`area`**, **`bio`** — indexed on `email` |
| `services` | this API | `title`, `category`, `description`, `image`, `basePrice`, `estimatedDuration`, `serviceMode`, `serviceArea`, `technicianName`, `technicianEmail` (**ownership → `user.email`**), `approvalStatus`, `isAvailable`, `createdAt` — indexed on `technicianEmail` + catalog list |
| `bookings` | this API | `serviceId` (**→ `services._id`**), denormalised service/tech/customer fields, `customerEmail`/`technicianEmail` (**ownership → `user.email`**), `customerPhone`, `address`, `preferredDate`, `problemDescription`, `status` state-machine, `finalAmount`, `paymentStatus` — indexed on both ownership emails + a **unique partial index on `(customerEmail, serviceId)`** for active statuses (one active request per customer per service) |
| `payments` | this API | `bookingId` (**→ `bookings._id`**), `amount`, `transactionId`, `stripeSessionId` **UNIQUE** (one payment per checkout session), `paidAt` |

BetterAuth additionally owns `session`, `account`, `verification` — this API never writes to them.

## Security rules

- **Never trust the client**: roles, emails, ownership and prices are always
  re-read from MongoDB (`requireAuth`), never taken from the token claims or request body.
- Unknown/legacy role values (e.g. old `seeker` rows) are normalised to `customer`,
  so they can never satisfy a privileged `requireRole(...)`.
- CORS allow-list comes from `CLIENT_URL` (env), `credentials: false` —
  the API authenticates with a Bearer token, not cookies. Outside production
  any loopback origin (`localhost` / `127.0.0.1` / `[::1]`, any port) is also
  accepted, so a dev server that fell back to 3001/3002 keeps working.
- All input validated with Zod (`validate` for bodies, `validateQuery` for queries).
- Boot fails fast when `MONGODB_URI` or `JWT_SECRET` is missing (`assertEnv`).
- **Services ownership** is taken from `req.user` (re-read from MongoDB), never
  from the request body: a technician always writes listings under their own
  `technicianName` / `technicianEmail`. Zod strips unknown keys, so a client
  cannot set `approvalStatus`, `isAvailable` or someone else's identity.
- **Moderation is admin-only**: every technician create *and* content edit
  stores `approvalStatus: "pending"` (uniformly in the controller); only
  `PATCH /api/admin/services/:id` writes `approved` / `rejected`. The public
  catalog and `GET /api/services/:id` return a listing only when it is
  `approved` **and** `isAvailable`.
- The availability toggle (`PATCH /api/services/:id/availability`) flips only
  `isAvailable` — it never re-approves a pending/rejected listing.
- **ImgBB uploads** go through the JWT-protected server proxy
  (`POST /api/upload/imgbb`); the browser never sees `IMG_BB_API_KEY`. The
  payload is validated before the key check (invalid → 400, unconfigured → 503).
- **Bookings** (`POST /api/bookings`, `PATCH /api/bookings/:id/cancel`) are
  **customer-only** (`requireAuth` + `requireRole("customer")`; technicians and
  admins get 403). The request body is limited to `serviceId`, `phone`,
  `address`, `preferredDate` and `problemDescription` (min 20 chars) — Zod
  strips everything else. Customer identity (`customerName`, `customerEmail`)
  comes from `req.user`; service + technician fields are copied from the live
  service document; `status: "requested"`, `paymentStatus: "unpaid"`,
  `finalAmount: null` and timestamps are always set by the server. Only
  **approved + available** services can be requested. One active request
  (`requested` / `accepted` / `in-progress`) per customer per service is
  refused with 409 (also enforced by the unique partial index). Customers can
  cancel **only their own booking and only while `status === "requested"`**
  (403 for other customers, 409 for any other status).

## Environment

Copy `.env.example` → `.env` and fill in:

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Mongo connection string (same cluster BetterAuth uses) |
| `MONGODB_DB_NAME` | database name (default `fixmate`) |
| `JWT_SECRET` | shared secret for the client's `/api/token` minting |
| `CLIENT_URL` | comma-separated allowed origins |
| `PORT` | default 5000 |
| `IMG_BB_API_KEY` | ImgBB API key — powers `POST /api/upload/imgbb` (uploads return 503 until set) |

`IMG_BB_API_URL` (optional, default `https://api.imgbb.com`) overrides the
ImgBB endpoint — used by the smoke suite against a local mock or by a staging
proxy. Later stages add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

## Run & test

```bash
npm install
npm start          # node index.js   (boots: assertEnv → connectDB → listen)
npm run dev        # node --watch index.js
npm run test:api   # 144-check smoke suite (145 with IMG_BB_API_KEY set) — server must be running
```

### Troubleshooting: `querySrv ECONNREFUSED … 127.0.0.1`

Node's c-ares resolver may point at a **local DNS proxy (127.0.0.1) that is
not running** — usually a VPN/proxy tool that was closed. Windows itself
resolves fine (it uses the OS resolver), which is why browsers work while
Node fails. **This is handled automatically**: `config/db.js` probes the
cluster's SRV record at boot and, on infrastructure failures, switches to
public resolvers (8.8.8.8, 1.1.1.1, 8.8.4.4, 9.9.9.9) with a bounded retry
— healthy machines pay nothing. Manual last resort:

```bash
node -e "require('node:dns').setServers(['8.8.8.8','1.1.1.1']); import('./index.js')"
```

(The test suites apply the same fix internally; the client has its own
three-layer version — see `client/README.md`.)

## API (implemented in this stage)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | – | uptime probe |
| GET | `/`, `/api` | – | service index |
| GET | `/api/auth/me` | Bearer | token introspection (identity from DB) |
| GET | `/api/services` | – | public catalog: only approved + available; `q,category,mode,sort,page,limit` |
| GET | `/api/services/categories` | – | distinct categories (public catalog) |
| GET | `/api/services/mine` | technician | own listings, every status (`status` filter) |
| POST | `/api/services` | technician | create listing → `pending`; technician fields from DB identity |
| GET | `/api/services/:id` | optional | approved + available publicly (with `technician` card); owner/admin also see pending/rejected |
| PATCH | `/api/services/:id` | owner or admin | content edit → resets `approvalStatus` to `pending` |
| PATCH | `/api/services/:id/availability` | owner or admin | toggle `isAvailable` only |
| DELETE | `/api/services/:id` | owner or admin | remove listing |
| POST | `/api/upload/imgbb` | technician or admin | server-side ImgBB upload (base64 data URL or image URL) → `https` URL |
| GET | `/api/admin/services` | admin | every listing + per-status counts (`status`, `q`, `page`, `limit`) |
| PATCH | `/api/admin/services/:id` | admin | moderation: `{ approvalStatus: "approved" \| "rejected" }` |
| POST | `/api/bookings` | customer | request an approved + available service → `status: "requested"`, `paymentStatus: "unpaid"`; snapshot copied from the service; duplicate active request → 409 |
| GET | `/api/bookings?scope=` | Bearer | customer/technician/admin scoping |
| GET | `/api/bookings/:id` | Bearer | customer, assigned technician or admin |
| PATCH | `/api/bookings/:id/cancel` | customer (owner) | cancel own booking — only while `status === "requested"` (409 otherwise) |
| GET | `/api/payments?scope=` | Bearer | receipts / earnings / revenue |
| GET | `/api/admin/stats` | admin | aggregates over all 4 collections |
| GET | `/api/admin/users` | admin | paginated user list (no auth internals) |
| GET/PATCH | `/api/profile` | Bearer | read/edit own record (`role`/`email` never accepted) |

## Deployment (Vercel)

`vercel.json` mounts `index.js` as a service with `npm ci` build — same
configuration the previous deployment used. Remember to set the environment
variables in the Vercel project, and (payments stage) register the Stripe
webhook against the **deployed** URL.

## Remaining stages

1. **Payments**: Stripe checkout / verify / webhook (webhook route must be
   registered *before* `express.json` so the raw body is available for
   signature verification) + `stripe` dependency.
2. **Booking status transitions**: technician accept / reject / start /
   complete (`NEXT_STATUS`) on top of the create + cancel flow.
3. **Dashboards**: technician jobs/earnings, customer payments, admin stats /
   user-role management UI (customer bookings list is done).
4. **Profile editing** UI.
