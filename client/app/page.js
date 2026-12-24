import { API_URL } from "@/lib/api"
import { SessionLink } from "@/components/session-link";

/**
 * Home page (server component): hero + live service catalog.
 * Fetches directly from the Express API — proof the client↔server wiring
 * works. Degrades to a readable state if the API is unreachable.
 */
async function loadServices() {
  try {
    const res = await fetch(`${API_URL}/api/services?limit=6&sort=newest`, {
      cache: "no-store",
    });
    if (!res.ok) return { error: `API responded ${res.status}` };
    return await res.json();
  } catch (err) {
    return { error: `Could not reach the API at ${API_URL} — is it running?` };
  }
}

const money = (n) =>
  typeof n === "number" ? `$${n.toFixed(n % 1 ? 2 : 0)}` : "";

export default async function HomePage() {
  const data = await loadServices();
  const services = Array.isArray(data.services) ? data.services : [];

  return (
    <>
      <header className="hero">
        <div className="container-page">
          <h1>
            Trusted repairs,
            <br />
            at your door.
          </h1>
          <p>
            Book verified technicians for smartphone, laptop, AC and appliance
            repairs — transparent prices, tracked jobs, secure payments.
          </p>
          <div className="hero-actions">
            <a className="btn-primary" href="/services">
              Browse services
            </a>
            <SessionLink />
          </div>
        </div>
      </header>

      <main className="section">
        <div className="container-page">
          <p className="section-eyebrow">Featured</p>
          <h2>Popular services</h2>

          {data.error ? (
            <div className="state error">{data.error}</div>
          ) : services.length === 0 ? (
            <div className="state">
              No services are approved yet — check back soon.
            </div>
          ) : (
            <div className="grid">
              {services.map((s) => (
                <a
                  key={s._id}
                  className="card"
                  href={`/services/${s._id}`}
                >
                  <span className="chip">{s.category}</span>
                  <h3>{s.title}</h3>
                  <span className="meta">
                    {s.serviceMode} · {s.serviceArea}
                  </span>
                  <span className="price">
                    from {money(s.basePrice)}
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="footer">
        <div className="container-page">
          FixMate — demo platform. API: {API_URL}
        </div>
      </footer>
    </>
  );
}
