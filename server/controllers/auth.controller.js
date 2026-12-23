/**
 * Authentication integration controller.
 *
 * Sign-in / sign-up / sign-out live in BetterAuth on the Next.js side
 * (`app/api/auth/[...all]`), so this API never handles credentials — it only
 * verifies the JWT it is handed. This route gives the client one call to
 * answer "is this token valid, and who does the server think I am?".
 *
 * `req.user` was already re-derived from MongoDB inside requireAuth, never
 * read from the token's claims.
 */
export async function getCurrentIdentity(req, res) {
  res.json({ success: true, authenticated: true, user: req.user });
}
