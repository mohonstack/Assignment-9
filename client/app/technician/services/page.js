import { redirect } from "next/navigation"

export default function LegacyTechnicianServicesRedirect() {
  redirect("/dashboard/technician/my-services")
}
