import Link from "next/link"

import { API_URL } from "@/lib/api"
import { CATEGORIES, SERVICE_MODES } from "@/lib/service-validation"
import { ServiceCard } from "@/components/service-card"

export const metadata = {
  title: "Services — FixMate",
  description:
    "Browse approved, available repair services from verified FixMate technicians.",
}

const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "title", label: "Title A–Z" },
]
const SORT_VALUES = new Set(SORTS.map((s) => s.value))

/** Query params may arrive as arrays; we only ever use the first value. */
function first(value) {
  return (Array.isArray(value) ? value[0] : value) || ""
}

/** Builds a /services URL from the active filters (page 1 is omitted). */
function catalogHref({ q, category, mode, sort, page }) {
  const qs = new URLSearchParams()
  if (q) qs.set("q", q)
  if (category && category !== "all") qs.set("category", category)
  if (mode && mode !== "all") qs.set("mode", mode)
  if (sort && sort !== "newest") qs.set("sort", sort)
  if (page && page > 1) qs.set("page", String(page))
  const str = qs.toString()
  return str ? `/services?${str}` : "/services"
}

/** Public catalog fetch — the API already filters to approved + available. */
async function loadCatalog(queryString) {
  try {
    const [listRes, catsRes] = await Promise.all([
      fetch(`${API_URL}/api/services?${queryString}`, { cache: "no-store" }),
      fetch(`${API_URL}/api/services/categories`, { cache: "no-store" }),
    ])
    if (!listRes.ok) {
      return {
        error: `The catalog is unavailable right now (API responded ${listRes.status}).`,
        services: [],
        categories: [],
        total: 0,
        pages: 1,
        page: 1,
      }
    }
    const list = await listRes.json()
    const cats = catsRes.ok ? await catsRes.json() : { categories: [] }
    return {
      error: "",
      services: Array.isArray(list.services) ? list.services : [],
      categories: Array.isArray(cats.categories) ? cats.categories : [],
      total: list.total ?? 0,
      pages: Math.max(1, list.pages ?? 1),
      page: list.page ?? 1,
    }
  } catch {
    return {
      error: `Could not reach the API at ${API_URL} — is it running?`,
      services: [],
      categories: [],
      total: 0,
      pages: 1,
      page: 1,
    }
  }
}

export default async function ServicesPage({ searchParams }) {
  const raw = await searchParams

  const q = first(raw.q).slice(0, 100).trim()
  const category = first(raw.category) || "all"
  const rawMode = first(raw.mode)
  const mode = SERVICE_MODES.includes(rawMode) ? rawMode : "all"
  const rawSort = first(raw.sort)
  const sort = SORT_VALUES.has(rawSort) ? rawSort : "newest"
  const page = Math.max(1, parseInt(first(raw.page), 10) || 1)

  const params = new URLSearchParams()
  params.set("limit", "9")
  params.set("page", String(page))
  params.set("sort", sort)
  if (q) params.set("q", q)
  if (category !== "all") params.set("category", category)
  if (mode !== "all") params.set("mode", mode)

  const { error, services, categories, total, pages } = await loadCatalog(params.toString())

  const active = { q, category, mode, sort }
  const hasFilters = Boolean(q) || category !== "all" || mode !== "all" || sort !== "newest"

  return (
    <main className="section">
      <div className="container-page">
        <div className="page-head">
          <div>
            <p className="section-eyebrow">Catalog</p>
            <h1>Repair services</h1>
            <p className="page-sub">
              Approved, available services from verified FixMate technicians.
            </p>
          </div>
        </div>

        <form className="filter-bar" method="GET" action="/services" role="search">
          <input
            className="input filter-search"
            type="search"
            name="q"
            placeholder="Search by service, technician or area…"
            aria-label="Search services"
            defaultValue={q}
          />
          <select className="input filter-select" name="category" defaultValue={category} aria-label="Category">
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select className="input filter-select" name="mode" defaultValue={mode} aria-label="Service mode">
            <option value="all">All modes</option>
            {SERVICE_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select className="input filter-select" name="sort" defaultValue={sort} aria-label="Sort order">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <button className="btn-primary btn-sm filter-apply" type="submit">
            Apply
          </button>
        </form>

        {categories.length > 0 && (
          <div className="chip-row" aria-label="Filter by category">
            <Link
              href={catalogHref({ ...active, category: "all", page: 1 })}
              className={`chip-link${category === "all" ? " chip-link-active" : ""}`}
            >
              All
            </Link>
            {categories.map((c) => (
              <Link
                key={c}
                href={catalogHref({ ...active, category: c, page: 1 })}
                className={`chip-link${category === c ? " chip-link-active" : ""}`}
              >
                {c}
              </Link>
            ))}
          </div>
        )}

        {error ? (
          <div className="state error">{error}</div>
        ) : services.length === 0 ? (
          <div className="state">
            <p>No services match your filters.</p>
            <Link href="/services" className="state-link">
              Clear filters
            </Link>
          </div>
        ) : (
          <>
            <p className="result-count">
              {total} service{total === 1 ? "" : "s"} found
              {q ? (
                <>
                  {" "}
                  for “<strong>{q}</strong>”
                </>
              ) : null}
            </p>
            <div className="grid">
              {services.map((service) => (
                <ServiceCard key={service._id} service={service} />
              ))}
            </div>

            {pages > 1 && (
              <nav className="pagination" aria-label="Pagination">
                {page > 1 ? (
                  <Link className="page-btn" href={catalogHref({ ...active, page: page - 1 })}>
                    ← Previous
                  </Link>
                ) : (
                  <span className="page-btn page-disabled">← Previous</span>
                )}
                <span className="page-info">
                  Page {page} of {pages}
                </span>
                {page < pages ? (
                  <Link className="page-btn" href={catalogHref({ ...active, page: page + 1 })}>
                    Next →
                  </Link>
                ) : (
                  <span className="page-btn page-disabled">Next →</span>
                )}
              </nav>
            )}

            {hasFilters && (
              <p className="filter-reset">
                <Link href="/services">Reset all filters</Link>
              </p>
            )}
          </>
        )}
      </div>
    </main>
  )
}
