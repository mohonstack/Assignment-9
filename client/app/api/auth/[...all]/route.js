import { auth } from "@/lib/auth"
import { toNextJsHandler } from "better-auth/next-js"
import { validateSignIn, validateSignUp } from "@/lib/validation"

// BetterAuth catch-all: sign-in, sign-up, sign-out, get-session, etc.
const handlers = toNextJsHandler(auth)

export async function GET(request) {
  return handlers.GET(request)
}

/**
 * Server-side validation gate (the forms validate too, but the client is
 * never trusted):
 *
 *   /sign-up/email — enforces the assignment password policy (>= 6 chars,
 *                    one uppercase + one lowercase), a real full name and a
 *                    well-formed email; the role is normalised to
 *                    customer|technician (a crafted "admin" becomes
 *                    "customer" — never rejected, never honoured).
 *   /sign-in/email — format/presence only: accounts may predate the
 *                    password policy, and BetterAuth verifies credentials.
 *
 * Failures return BetterAuth's own error shape ({ message, code } at the
 * top level, HTTP 400) so hand-crafted API calls surface exactly what the
 * browser forms show. Everything else passes straight through to BetterAuth.
 */
export async function POST(request) {
  const path = new URL(request.url).pathname
  const isSignUp = path.endsWith("/sign-up/email")
  const isSignIn = path.endsWith("/sign-in/email")

  if (!isSignUp && !isSignIn) return handlers.POST(request)

  // Read the body once as text (the original Request is then consumed and
  // must not be cloned — Next's Request rejects that with a #state error).
  const text = await request.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return jsonError("Invalid JSON body.", "VALIDATION_ERROR")
  }

  const check = isSignUp ? validateSignUp(body) : validateSignIn(body)
  if (!check.ok) return jsonError(check.message, "VALIDATION_ERROR", check.fields)

  // Hand BetterAuth the validated (trimmed, role-normalised) values while
  // keeping any extra fields BetterAuth understands (callbackURL, image…).
  // A brand-new Request built from the URL string — never from `request`.
  const patched = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: JSON.stringify({ ...body, ...check.data }),
  })
  return handlers.POST(patched)
}

function jsonError(message, code, fields) {
  return Response.json({ message, code, ...(fields ? { fields } : {}) }, { status: 400 })
}
