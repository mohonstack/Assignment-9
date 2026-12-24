# FixMate Client (Next.js App Router — JavaScript)

Frontend for the FixMate repair-booking platform. **Plain JavaScript (JSX)** —
no TypeScript. Styling is plain CSS for now; Tailwind/DaisyUI arrive with the
UI stage.

## Structure

```
app/layout.js        Root layout + metadata
app/page.js          Home page (server component, fetches the live catalog)
app/globals.css      Base styles
lib/api.js           API_URL + fetch helper (Bearer token support)
.env.local           NEXT_PUBLIC_API_BASE_URL (gitignored)
```

## Environment

Copy `.env.example` → `.env.local`:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | Express API base URL (default `http://localhost:5000`) |
| `NEXT_PUBLIC_APP_URL` | this app's public URL (redirects in later stages) |

Later stages add BetterAuth (`BETTER_AUTH_SECRET`, `JWT_SECRET` shared with the
server) and `NEXT_PUBLIC_IMGBB_API_KEY`.

## Run

```bash
npm install
npm run dev     # http://localhost:3000  (API must be running on :5000)
```

The home page renders the live catalog from `GET /api/services`, so it doubles
as a client↔server integration check.

## Remaining stages

1. Auth (BetterAuth sign-in/sign-up + session → JWT exchange via `/api/token`)
2. Dashboards: customer bookings/payments, technician jobs/services/earnings,
   admin moderation/stats/users
3. Booking flow + job detail + Stripe checkout return handling
4. Profile editing, image uploads
5. Styling stage (Tailwind/DaisyUI per assignment stack)
