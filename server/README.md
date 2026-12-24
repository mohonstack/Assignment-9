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
scripts/smoke.mjs         49-check API test suite (npm run test:api)
```

## The four application collections

| Collection | Owner | Key fields / relationships |
|---|---|---|
| `user` | BetterAuth | `email` (unique), `name`, `image`, **`role`** (customer/technician/admin), **`phone`**, **`area`**, **`bio`** — indexed on `email` |
| `services` | this API | `title`, `category`, `description`, `image`, `basePrice`, `estimatedDuration`, `serviceMode`, `serviceArea`, `technicianName`, `technicianEmail` (**ownership → `user.email`**), `approvalStatus`, `isAvailable`, `createdAt` — indexed on `technicianEmail` + catalog list |
| `bookings` | this API | `serviceId` (**→ `services._id`**), denormalised service/tech/customer fields, `customerEmail`/`technicianEmail` (**ownership → `user.email`**), `status` state-machine, `finalAmount`, `paymentStatus` — indexed on both ownership emails |
| `payments` | this API | `bookingId` (**→ `bookings._id`**), `amount`, `transactionId`, `stripeSessionId` **UNIQUE** (one payment per checkout session), `paidAt` |

BetterAuth additionally owns `session`, `account`, `verification` — this API never writes to them.

## Security rules

- **Never trust the client**: roles, emails, ownership and prices are always
  re-read from MongoDB (`requireAuth`), never taken from the token claims or request body.
- Unknown/legacy role values (e.g. old `seeker` rows) are normalised to `customer`,
  so they can never satisfy a privileged `requireRole(...)`.
- CORS allow-list comes from `CLIENT_URL` (env), `credentials: false` —
  the API authenticates with a Bearer token, not cookies.
- All input validated with Zod (`validate` for bodies, `validateQuery` for queries).
- Boot fails fast when `MONGODB_URI` or `JWT_SECRET` is missing (`assertEnv`).

## Environment

Copy `.env.example` → `.env` and fill in:

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Mongo connection string (same cluster BetterAuth uses) |
| `MONGODB_DB_NAME` | database name (default `fixmate`) |
| `JWT_SECRET` | shared secret for the client's `/api/token` minting |
| `CLIENT_URL` | comma-separated allowed origins |
| `PORT` | default 5000 |

Later stages add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `IMG_BB_API_KEY`.

## Run & test

```bash
npm install
npm start          # node index.js   (boots: assertEnv → connectDB → listen)
npm run dev        # node --watch index.js
npm run test:api   # 49-check smoke suite (server must be running)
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
| GET | `/api/services` | – | public catalog: `q,category,mode,sort,page,limit` |
| GET | `/api/services/categories` | – | distinct categories |
| GET | `/api/services/:id` | optional | public, or owner/admin for pending listings |
| GET | `/api/bookings?scope=` | Bearer | customer/technician/admin scoping |
| GET | `/api/bookings/:id` | Bearer | customer, assigned technician or admin |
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
2. **Services writes**: create / edit / availability / delete / moderation.
3. **Booking pipeline**: create + status state-machine (`NEXT_STATUS`).
4. **Upload**: ImgBB server-side upload + admin role updates.
