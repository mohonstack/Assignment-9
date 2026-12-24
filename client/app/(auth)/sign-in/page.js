import { Suspense } from "react"
import { SignInForm } from "@/components/auth-forms"

export const metadata = { title: "Sign in — FixMate" }

export default function SignInPage() {
  // Suspense boundary required: the form reads ?redirectTo= via useSearchParams.
  return (
    <Suspense fallback={<div className="state">Loading…</div>}>
      <SignInForm />
    </Suspense>
  )
}
