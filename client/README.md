# FixMate Client (Next.js App Router — JavaScript)

Frontend for the FixMate repair-booking platform. **Plain JavaScript (JSX)** —
no TypeScript. Styling is plain CSS for now; Tailwind/DaisyUI arrive with the
UI stage.

## Structure

```
app/layout.js                Root layout + metadata
app/page.js                  Home page (server component, fetches the live catalog)
app/globals.css              Base styles (incl. auth pages)
app/(auth)/sign-in/page.js   Sign-in page
app/(auth)/sign-up/page.js   Sign-up page (customer | technician only)
app/dashboard/page.js        Dashboard (session-gated, proves the full auth chain)
app/api/auth/[...all]/route.js   BetterAuth handler (sign-in/up/out, get-session)
app/api/token/route.js       POST: BetterAuth session -> JWT for the Express API
components/auth-forms.js     Shared email/password forms + role picker
components/auth-guard.js     Client session gate for dashboard pages
components/session-link.js   Session-aware hero CTA
lib/auth.js                  BetterAuth server config (MongoDB adapter, role hooks)
lib/auth-client.js           BetterAuth browser client
lib/dns-fix.js               DNS self-heal (shared)
lib/api.js                   API_URL + fetch helper (Bearer token support)
instrumentation.js           Server-boot hook (DNS self-heal, second layer)
scripts/seed-admin.mjs       Manually seed/promote the admin account
scripts/auth-flow.mjs        27-check auth integration suite (npm run test:auth)
scripts/dns-fix.cjs          NODE_OPTIONS preload for Next's child processes
```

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

1. Dashboards: customer bookings/payments, technician jobs/services/earnings,
   admin moderation/stats/users
2. Booking flow + job detail + Stripe checkout return handling
3. Profile editing, image uploads
4. Styling stage (Tailwind/DaisyUI per assignment stack)
