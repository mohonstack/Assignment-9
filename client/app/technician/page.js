import { redirect } from "next/navigation"

export default function LegacyTechnicianRedirect() {
  redirect("/dashboard/technician")
}
