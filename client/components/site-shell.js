import { SiteNavbar } from "@/components/site-navbar"
import { SiteFooter } from "@/components/site-footer"

export function SiteShell({ children }) {
  return (
    <div className="public-shell">
      <SiteNavbar />
      <div className="public-main">{children}</div>
      <SiteFooter />
    </div>
  )
}
