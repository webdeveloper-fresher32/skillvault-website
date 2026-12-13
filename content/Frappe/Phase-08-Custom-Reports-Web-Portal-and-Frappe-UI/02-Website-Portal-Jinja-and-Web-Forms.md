# Website Portal, Jinja2, and Web Forms

> "Frappe isn't just an internal ERP admin panel: file-based routing under `www/`, Jinja2 context controllers, and `Web Form` DocTypes let you ship SEO-friendly marketing sites and authenticated customer portals from the same codebase."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Customer-Facing Portals Without Heavy Desk Access

Not every user should enter `/app` (Frappe Desk):
- Customers (`Website User`) want a clean branded portal (`/my-shipments`) showing *only* their active deliveries and downloadable invoices.
- Public prospects need a self-service inquiry or shipment booking form (`/book-freight`) without logging in.
- Marketing pages need server-side rendered HTML (`<h1>`, OpenGraph tags) cached efficiently for fast load times and SEO.

---

### Step 2: What Is It?

#### Frappe Web Layer Building Blocks

| Feature | How It Maps | Auth & Caching |
| :--- | :--- | :--- |
| **`www/` File Routing** | `app/www/my_shipments.html` + `my_shipments.py` $\rightarrow$ `/my_shipments` | Supports `no_cache = 1`, `get_context(context)` Python controller, and Jinja2 templates. |
| **Nested Dynamic Routes** | `website_route_rules` in `hooks.py` (e.g. `/track/<token>`) | Maps friendly URLs to a single template controller (`www/track.html`). |
| **Web Forms (`Web Form` DocType)** | No-code/low-code portal form mapped to any DocType (`Vehicle Trip`, `Support Ticket`). | Built-in validation, guest or logged-in submission, file uploads, and client JS hooks! |
| **Portal Sidebar (`portal_menu_items`)** | Configured in `hooks.py` | Adds entries cleanly to logged-in users' `/me` Portal navigation sidebar. |

---

### Step 3: Real-World Example

#### Building an Authenticated Customer Portal Route (`/my-shipments`)

Create two matching files inside `apps/fleet_ops/fleet_ops/www/`:

#### 1. Python Context Controller (`www/my_shipments.py`)
```python
import frappe
from frappe import _

# Critical: Never cache personalized user pages in Redis website cache!
no_cache = 1

def get_context(context):
    if frappe.session.user == "Guest":
        frappe.throw(_("Please log in to view your shipments."), frappe.PermissionError)

    # Identify linked Customer for the logged-in Website User
    customer = frappe.db.get_value(
        "Portal User", {"user": frappe.session.user, "parenttype": "Customer"}, "parent"
    )

    context.title = _("My Shipments")
    context.customer = customer
    context.trips = []

    if customer:
        context.trips = frappe.get_all(
            "Vehicle Trip",
            filters={"customer": customer, "docstatus": 1},
            fields=["name", "start_date", "vehicle", "status", "freight_amount"],
            order_by="start_date desc",
            limit=50,
        )
```

#### 2. Jinja2 Template (`www/my_shipments.html`)
```jinja
{% extends "templates/web.html" %}

{% block page_content %}
<div class="container py-5">
  <h1 class="mb-4">{{ _("Active & Past Shipments") }}</h1>

  {% if not trips %}
    <div class="alert alert-info">No shipments found for your account yet.</div>
  {% else %}
    <table class="table table-hover">
      <thead>
        <tr>
          <th>Trip ID</th>
          <th>Date</th>
          <th>Vehicle</th>
          <th>Status</th>
          <th class="text-right">Freight</th>
        </tr>
      </thead>
      <tbody>
        {% for t in trips %}
        <tr>
          <td><strong>{{ t.name }}</strong></td>
          <td>{{ frappe.utils.formatdate(t.start_date) }}</td>
          <td>{{ t.vehicle }}</td>
          <td><span class="badge badge-primary">{{ t.status }}</span></td>
          <td class="text-right">{{ frappe.utils.fmt_money(t.freight_amount, currency="INR") }}</td>
        </tr>
        {% endfor %}
      </tbody>
    </table>
  {% endif %}
</div>
{% endblock %}
```

---

### Step 4: How Does It Work?

#### Website Caching (`no_cache = 1`) & `website_route_rules`

1. **Redis Website Cache:** By default, Frappe caches static `www/` HTML output in Redis for anonymous traffic to serve pages in ~2ms!
   - **Dangerous Mistake:** Forgetting `no_cache = 1` in an authenticated or dynamic Python `www/*.py` controller causes User A's personalized shipments HTML to be cached and served to User B!
   - **Rule:** Whenever `get_context()` depends on `frappe.session.user`, query params, or live DB records, **always set `no_cache = 1`** at module level!
2. **Dynamic URL Parameters (`website_route_rules` in `hooks.py`):**
```python
website_route_rules = [
    {"from_route": "/track/<tracking_id>", "to_route": "track_shipment"}
]
```
Inside `www/track_shipment.py`, `frappe.form_dict.tracking_id` receives the URL segment cleanly!

---

### Step 5: Portal Menu Registration (`hooks.py`)

```python
portal_menu_items = [
    {
        "title": "My Shipments",
        "route": "/my_shipments",
        "reference_doctype": "Vehicle Trip",
        "role": "Customer",
    }
]
```

And to inject CSS/JS only on public website/portal pages (without bloating Desk):
```python
web_include_js = "fleet_portal.bundle.js"
web_include_css = "fleet_portal.bundle.css"
```

---

### Step 6: How Is It Used in Production?

| Scenario | Security / Caching Bug | Production Best Practice |
| :--- | :--- | :--- |
| **Caching Authenticated `www/` Pages** | Omitting `no_cache = 1` caches User A's portal page in Redis and leaks it to User B! | Always set `no_cache = 1` on every authenticated or dynamic `www/*.py` route. |
| **Auto-Escaping in Jinja2** | Using `{{ var | safe }}` on user-submitted strings allows Stored XSS! | Never apply `| safe` to untrusted user input; Jinja2 auto-escapes `{{ var }}` safely by default. |
| **Granting `Desk` Access to External Customers** | Assigning `System User` type instead of `Website User` lets customers attempt Desk `/app` access. | Keep portal customers as **`Website User`** (`user_type = "Website User"`) and interact strictly via `www/`, Web Forms, or a decoupled portal SPA. |

---

### Step 7: Quick Revision

- Files placed in `app/www/<route>.html` + `<route>.py` become SSR portal routes automatically (`get_context(context)`).
- **Always set `no_cache = 1`** inside any `www/*.py` controller that reads `frappe.session.user` or user-specific records.
- Use **`website_route_rules`** in `hooks.py` for clean REST-style dynamic portal URLs (`/track/<id>`).
- Keep external customers as **`Website User`** and use **Web Forms** or `www/` templates rather than exposing internal Desk UI.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef req fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef cache fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ok fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Req(["GET /my_shipments"]):::req --> Route["Match www/my_shipments.py + .html"]:::cache
    Route --> CacheCheck{"no_cache == 1?"}:::cache
    CacheCheck -- "Yes (Personalized)" --> Auth["Check frappe.session.user != Guest"]:::ok
    Auth --> Ctx["Run get_context(context) -> Query Customer Trips"]:::ok
    Ctx --> Render["Render Jinja2 Template (templates/web.html) -> Return HTML"]:::ok
    CacheCheck -- "No (Static Marketing)" --> RedisCache["Serve Cached HTML from Redis"]:::cache
```

---

### Step 9: Quiz

1. What critical data-leak vulnerability occurs if you build a personalized portal page `www/my_invoices.py` and forget `no_cache = 1`?
   - A) MariaDB drops the `Sales Invoice` table
   - B) Frappe's website page cache stores the rendered HTML in Redis and can serve User A's private invoice list to subsequent visitors
   - C) Jinja2 refuses to render tables
   - D) `frappe.session.user` becomes `Administrator`

2. How do you map a friendly parameterized URL like `/track/TRK-9921` to `www/track_shipment.html`?
   - A) Rename the file literally to `<tracking_id>.html`
   - B) Configure `website_route_rules` in `hooks.py` (`{"from_route": "/track/<tracking_id>", "to_route": "track_shipment"}`)
   - C) Edit Nginx manually
   - D) Use a Virtual DocType

3. What `user_type` should external B2B portal customers be assigned so they can access `www/` portal routes and Web Forms without entering internal Frappe Desk (`/app`)?
   - A) `System User`
   - B) `Website User`
   - C) `Administrator`
   - D) `Guest`

4. Which variable in a `www/<route>.py` module receives URL route variables and query string parameters?
   - A) `frappe.local.params`
   - B) `frappe.form_dict`
   - C) `context.args`
   - D) `frappe.db.query`

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
