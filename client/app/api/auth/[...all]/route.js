import { auth } from "@/lib/auth"
import { toNextJsHandler } from "better-auth/next-js"

// BetterAuth catch-all: sign-in, sign-up, sign-out, get-session, etc.
export const { POST, GET } = toNextJsHandler(auth)
