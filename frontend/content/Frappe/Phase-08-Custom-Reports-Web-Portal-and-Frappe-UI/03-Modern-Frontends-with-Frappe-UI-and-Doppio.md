# Modern Frontends with Frappe UI and Doppio

> "When an organization wants a bespoke customer portal, mobile-first PWA, or high-density SaaS UI built in React or Vue 3—while retaining Frappe's ORM, Auth, Permissions, and Queues—**Doppio** + **`frappe-react-sdk`** / **`frappe-ui`** bridge both worlds seamlessly."

---

### Step 1: Why Do We Need This?

#### The Real Problem: When Standard Desk Forms Aren't Consumer-Grade UX

Frappe Desk is unmatched for internal back-office ERP workflows. However, external SaaS products (Helpdesk portals, LMS dashboards, driver dispatch apps, B2B ordering storefronts) often require custom Tailwind layouts, optimistic client state, React/Vue ecosystems, and sub-50ms client transitions.

Running a totally separate Vercel/Node server introduces CORS headaches, duplicate auth logic, and extra deployment infra—unless you embed your Vite SPA directly inside your Frappe app!

---

### Step 2: What Is It?

#### The Modern Frappe SPA Stack

| Tool / Library | Role | How It Integrates with Frappe |
| :--- | :--- | :--- |
| **`doppio`** | Bench CLI plugin (`bench add-spa`) | Scaffolds a Vite + Vue 3 (with `frappe-ui`) or React + TypeScript (`frappe-react-sdk`) SPA inside your Frappe app, auto-configuring build scripts & `www/` mounting! |
| **`frappe-ui`** (Official Vue 3 library) | Enterprise component library + `createResource`, `createListResource`, `createDocumentResource` | Built by Frappe Technologies (powers Frappe Helpdesk, Insights, Builder, CRM, LMS). |
| **`frappe-react-sdk`** | React Hooks SDK (`useFrappeGetDocList`, `useFrappeCreateDoc`, `useFrappePostCall`) | Powered by SWR caching, clean TypeScript generics, Socket.IO integration, and automatic CSRF injection. |

---

### Step 3: Real-World Example

#### Scaffolding & Building a React Dispatch Portal Inside `fleet_ops`

1. Install **Doppio** into your bench environment and scaffold the SPA inside `apps/fleet_ops`:
```bash
bench get-app https://github.com/NagariaHitesh/doppio.git
bench add-spa --app fleet_ops --name dispatch-portal
# Prompts: Select Framework (React + TypeScript + Tailwind + frappe-react-sdk)
```

Doppio sets up:
- `apps/fleet_ops/dispatch-portal/` (Vite + React + Tailwind source code)
- `apps/fleet_ops/fleet_ops/www/dispatch-portal.html` (generated entry shell with CSRF token injected!)
- Build script compiling production static files straight into `fleet_ops/public/dispatch-portal/` + wiring `website_route_rules` in `hooks.py` for React Router SPA history fallback (`<path:app_path>` $\rightarrow$ `dispatch-portal`)!

#### 2. Consuming Frappe Data in React (`frappe-react-sdk`)
```tsx
import { FrappeProvider, useFrappeGetDocList, useFrappePostCall } from "frappe-react-sdk";

export function App() {
  return (
    <FrappeProvider
      siteName={import.meta.env.VITE_SITE_NAME}
      enableSocket={true}
    >
      <DispatchDashboard />
    </FrappeProvider>
  );
}

function DispatchDashboard() {
  const { data: trips, isLoading, mutate } = useFrappeGetDocList("Vehicle Trip", {
    fields: ["name", "vehicle", "driver", "status", "freight_amount"],
    filters: [["docstatus", "=", 1]],
    orderBy: { field: "creation", order: "desc" },
    limit: 25,
  });

  const { call: markCompleted, loading: updating } = useFrappePostCall(
    "fleet_ops.api.mark_trip_completed"
  );

  const handleComplete = async (tripName: string) => {
    await markCompleted({ trip_name: tripName });
    await mutate(); // Revalidate SWR cache immediately
  };

  if (isLoading) return <div>Loading live fleet dispatches...</div>;

  return (
    <div className="space-y-2">
      {trips?.map((t) => (
        <div key={t.name} className="p-4 border rounded flex justify-between">
          <span>{t.name} — {t.vehicle} ({t.status})</span>
          <button disabled={updating} onClick={() => handleComplete(t.name)}>
            Complete
          </button>
        </div>
      ))}
    </div>
  );
}
```

---

### Step 4: How Does It Work?

#### Handling CSRF Tokens & Vite Dev Proxy Cleanly

1. **In Development (`npm run dev` on port `5173`):**
   - Vite's `vite.config.ts` proxies `/api`, `/assets`, `/files`, and `/socket.io` straight to Frappe (`http://localhost:8000`) while preserving cookies (`Host` header rewritten cleanly to `fleet.local`).
   - Browser thinks it is talking same-origin to `localhost:5173`, eliminating CORS preflight delays!
2. **In Production (`bench build --app fleet_ops`):**
   - Running `npm run build` outputs hashed JS/CSS chunks into `fleet_ops/public/dispatch-portal/`.
   - Doppio's generated `www/dispatch-portal.html` serves the SPA shell directly from Frappe with `window.csrf_token = "{{ frappe.session.csrf_token }}"` pre-injected by Jinja2 (`no_cache = 1`!)—meaning **zero extra CSRF roundtrip** and native session cookie authentication!

---

### Step 5: SPA Client-Side Routing Hook (`hooks.py`)

So refreshing `/dispatch-portal/trips/TRIP-001` doesn't return Frappe's 404 page, `hooks.py` declares a catch-all rewrite rule mapping subpaths back to `dispatch-portal.html`:

```python
website_route_rules = [
    {"from_route": "/dispatch-portal/<path:app_path>", "to_route": "dispatch-portal"},
]
```

And inside `www/dispatch-portal.py`:
```python
import frappe
no_cache = 1

def get_context(context):
    csrf_token = frappe.sessions.get_csrf_token()
    frappe.db.commit()  # Ensure new session CSRF token persists if generated during guest->login
    context.csrf_token = csrf_token
```

---

### Step 6: How Is It Used in Production?

| Scenario | Production Pitfall | Engineering Best Practice |
| :--- | :--- | :--- |
| **Hardcoding `csrf_token` in Static HTML Cache** | Caching `www/dispatch-portal.html` serves User A's `csrf_token` to User B, causing `400 Invalid CSRF Token` errors! | Set `no_cache = 1` in `www/<spa>.py` so every user receives their own live `frappe.sessions.get_csrf_token()`. |
| **Broken Deep Links on Browser Refresh** | Visiting `/dispatch-portal/settings` directly hits Frappe's Python router with 404 unless wildcard routing exists. | Always register `{"from_route": "/<spa>/<path:app_path>", "to_route": "<spa>"}` in `hooks.py`. |
| **Using `bench build` Without Rebuilding Vite SPA** | Updating React files and only running `bench build` skips Vite if `package.json` isn't wired into Frappe's build hook. | Ensure your `frontend/package.json` includes a `"build"` script wired to `vite build --outDir ../fleet_ops/public/<spa>` (configured automatically by Doppio!). |

---

### Step 7: Quick Revision

- Use **Doppio** (`bench add-spa`) to embed a Vite + Vue 3 (`frappe-ui`) or React (`frappe-react-sdk`) SPA cleanly inside a Frappe app.
- During dev, Vite proxies `/api` and `/socket.io` directly to Bench (`localhost:8000`); in production, Frappe serves the compiled SPA directly under `www/<spa>.html` + `public/<spa>/`.
- Inject `window.csrf_token` dynamically in `www/<spa>.py` with **`no_cache = 1`** and configure **`website_route_rules`** catch-all paths so client-side deep links reload safely.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef dev fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef build fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef srv fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Vite["React / Vue SPA (frappe-react-sdk / frappe-ui)"]:::dev -- "Vite Build" --> Public["app/public/dispatch-portal/ + www/dispatch-portal.html"]:::build
    Browser(["Browser Requests /dispatch-portal/trips/1"]):::dev --> Rules["hooks.py website_route_rules -> dispatch-portal.html"]:::srv
    Rules --> Shell["Inject live CSRF token (no_cache=1) + Serve Assets"]:::srv
    Shell --> API["SPA Calls /api/resource & /api/method Same-Origin"]:::srv
```

---

### Step 9: Quiz

1. How does embedding a React/Vue SPA inside a Frappe app via Doppio avoid CORS issues and simplify CSRF authentication?
   - A) It disables HTTPS
   - B) The SPA is served same-origin directly from Frappe (`www/<spa>.html`), with Vite proxying `/api` locally in dev and Jinja injecting the live `csrf_token` in production
   - C) It converts React components into MariaDB stored procedures
   - D) It disables session cookies completely

2. Why must `hooks.py` define `{"from_route": "/portal/<path:app_path>", "to_route": "portal"}` in `website_route_rules` for a React/Vue Router SPA?
   - A) To minify CSS bundles
   - B) So deep-linked SPA URLs (like `/portal/trips/42`) resolve to the SPA entry HTML on page refresh rather than returning a Frappe 404
   - C) To enable WebSockets
   - D) To compile TypeScript on the server

3. Why should `www/<spa>.py` always set `no_cache = 1` when injecting `csrf_token` into the HTML shell?
   - A) Otherwise Redis caches one user's `csrf_token` inside HTML and serves it to other users, breaking `POST` requests
   - B) Otherwise Vite won't bundle images
   - C) `no_cache = 1` enables Gunicorn auto-reload
   - D) Redis crashes on HTML files

4. Which official React hook library provides `useFrappeGetDocList` and `useFrappePostCall` with SWR caching and Socket.IO support?
   - A) `frappe-orm-js`
   - B) `frappe-react-sdk`
   - C) `react-erpnext`
   - D) `bench-client`

*Submit your answers (e.g. 1-B, 2-B, 3-A, 4-B) to verify your score!*
