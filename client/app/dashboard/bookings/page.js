import { redirect } from "next/navigation"

export default function LegacyCustomerBookingsRedirect() {
  redirect("/dashboard/customer/bookings")
}
