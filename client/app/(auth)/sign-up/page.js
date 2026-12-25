import { Suspense } from "react"
import { SignUpForm } from "@/components/auth-forms"

export const metadata = { title: "Sign up — FixMate" }

export default function SignUpPage() {
  // Suspense boundary required: the form reads ?redirectTo= via useSearchParams.
  return (
    <Suspense fallback={<div className="state">Loading…</div>}>
      <SignUpForm />
    </Suspense>
  )
}
