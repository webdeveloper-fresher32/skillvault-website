# Bundling Assets, Custom Desk Pages, and Print Formats

> "Frappe v15 compiles app assets with ultra-fast esbuild bundles, lets you craft interactive Desk dashboards (`Page` DocTypes), and renders pixel-perfect GST/commercial PDFs from Jinja2 + WeasyPrint."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Shipping Shared UI Libraries & Custom Branded PDFs

While DocType forms handle 80% of business workflows, enterprise applications inevitably need:
1. Shared client utility modules (`fleet_ops/public/js/currency_helpers.js`) bundled cleanly with ES modules and SCSS—without littering global variables.
2. Dedicated operational control towers (e.g., an interactive Live Dispatch Board or Route Map) that don't fit inside a single DocType form.
3. Branded invoices, Waybills, and Lorry Receipts rendered cleanly to PDF.

---

### Step 2: What Is It?

#### The Asset & Rendering Pipeline in Frappe

| Component | Source Location | Build / Runtime Output |
| :--- | :--- | :--- |
| **DocType Scripts** | `<module>/doctype/<dt>/<dt>.js` | Loaded lazily when opening that DocType in Desk. |
| **App Bundles** | `public/js/*.bundle.js`, `public/css/*.bundle.css` | Compiled & content-hashed via **esbuild** (`bench build`) into `sites/assets/<app>/dist/`. |
| **Desk Custom Page** | `<module>/page/<page_name>/<page_name>.js` | Mounted at `/app/<page-name>` using `frappe.ui.make_app_page()`. |
| **Print Format** | `<module>/print_format/<name>/<name>.html` | Rendered via Jinja2 HTML $\rightarrow$ PDF via **wkhtmltopdf** or **WeasyPrint** (Print Designer). |

---

### Step 3: Real-World Example

#### 1. Modern esbuild Bundles (`*.bundle.js`) in `hooks.py`

In `apps/fleet_ops/fleet_ops/public/js/fleet_ops.bundle.js`:
```javascript
import "./trip_map_widget.js";
import "./keyboard_shortcuts.js";
```

In `apps/fleet_ops/fleet_ops/hooks.py`:
```python
# Loaded globally on every Desk page load
app_include_js = "fleet_ops.bundle.js"
app_include_css = "fleet_ops.bundle.css"

# Loaded ONLY when Sales Invoice form opens
doctype_js = {
    "Sales Invoice": "public/js/sales_invoice_fleet.js"
}
```

Compile assets during development (`bench watch`) or deployment (`bench build --app fleet_ops`). Notice that `.bundle.js` entries automatically resolve to hashed filenames in `sites/assets/assets.json` for long-lived Nginx caching!

#### 2. Custom Interactive Desk Page (`dispatch_board.js`)

Create a `Page` DocType named `Dispatch Board` in developer mode, then edit `dispatch_board.js`:

```javascript
frappe.pages["dispatch-board"].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({
        parent: wrapper,
        title: __("Live Fleet Dispatch Board"),
        single_column: true
    });

    // Add native filter field right in the Page header bar
    const date_field = page.add_field({
        label: __("Dispatch Date"),
        fieldtype: "Date",
        fieldname: "dispatch_date",
        default: frappe.datetime.get_today(),
        change() {
            load_board(page, date_field.get_value());
        }
    });

    page.set_primary_action(__("Refresh"), () => load_board(page, date_field.get_value()), "refresh");

    // Create container body
    $(`<div id="dispatch-board-root" class="p-4"></div>`).appendTo(page.body);
    load_board(page, date_field.get_value());
};

function load_board(page, dispatch_date) {
    frappe.call({
        method: "fleet_ops.api.get_dispatch_board",
        args: { dispatch_date },
        callback(r) {
            const trips = r.message || [];
            const html = trips.map(t => `
                <div class="frappe-card p-3 mb-2 flex justify-between">
                    <strong>${frappe.utils.escape_html(t.name)}</strong>
                    <span>${frappe.utils.escape_html(t.vehicle)} — ${frappe.utils.escape_html(t.status)}</span>
                </div>
            `).join("");
            $("#dispatch-board-root").html(html || `<p class="text-muted">No dispatches found.</p>`);
        }
    });
}
```

---

### Step 4: How Does It Work?

#### Jinja2 Print Formats & Custom Python Helpers

Print Formats render a document `doc` using Jinja2. Never put heavy SQL queries inside `.html` templates directly! Instead, expose clean reusable Jinja helpers via `hooks.py`:

```python
# hooks.py
jinja = {
    "methods": [
        "fleet_ops.utils.formatting.format_inr_words"
    ]
}
```

Then inside your Print Format HTML:
```html
<div class="invoice-header">
  <h2>Lorry Receipt #{{ doc.name }}</h2>
  <p>Date: {{ frappe.utils.formatdate(doc.start_date, "dd-MM-yyyy") }}</p>
  <p>Vehicle: {{ frappe.db.get_value("Vehicle", doc.vehicle, "registration_no") }}</p>
</div>

<table class="table table-bordered table-sm">
  <thead>
    <tr><th>#</th><th>Expense</th><th class="text-right">Amount</th></tr>
  </thead>
  <tbody>
    {% for row in doc.expenses %}
    <tr>
      <td>{{ row.idx }}</td>
      <td>{{ row.expense_type }}</td>
      <td class="text-right">{{ row.get_formatted("amount", doc) }}</td>
    </tr>
    {% endfor %}
  </tbody>
</table>
<p><strong>Total in Words:</strong> {{ format_inr_words(doc.total_expense) }}</p>
```

---

### Step 5: Asset Compilation & Debugging Tips

```bash
# 1. Watch and auto-rebuild JS/SCSS bundles in under 200ms during development
bench watch

# 2. Production minified build + generate sites/assets/assets.json cache-busting manifest
bench build --production

# 3. Verify asset symlink permissions if Nginx returns 404 for /assets/...
bench setup nginx
```

---

### Step 6: How Is It Used in Production?

| Scenario | Failure Mode | Production Best Practice |
| :--- | :--- | :--- |
| **Stale Browser Assets After Deploy** | Updating JS files without running `bench build` serves cached old bundles from `sites/assets/`. | Always run `bench build` in CI/CD Docker builds and verify `assets.json` hashes update. |
| **Broken Images in PDF Print Formats** | Relative `/files/logo.png` URLs fail inside `wkhtmltopdf` if `host_name` isn't configured in `site_config.json` or Docker container DNS cannot resolve itself. | Configure `"host_name": "https://app.yourdomain.com"` in `site_config.json` (or embed base64/local file paths cleanly) and prefer Frappe's modern **Print Designer / WeasyPrint** for Flexbox/Grid CSS! |
| **Global Namespace Pollution** | Declaring `function helper()` at top level inside `public/js` collides with ERPNext scripts. | Wrap utilities inside an app namespace (`frappe.provide("fleet_ops.utils")`) or use ES module `import`/`export` inside `*.bundle.js`. |
| **Flexbox Failures in `wkhtmltopdf`** | `wkhtmltopdf` uses an ancient Qt WebKit engine that breaks CSS Grid and modern `flex-gap`. | Use CSS Tables or Bootstrap 3/4 grid classes for `wkhtmltopdf` Print Formats, or adopt **Print Designer (WeasyPrint)**. |

---

### Step 7: Quick Revision

- Use `*.bundle.js` + `hooks.py` (`app_include_js`) to bundle ES modules with **esbuild** and `bench build`.
- Create bespoke interactive Desk consoles under `<module>/page/<name>/` via `frappe.ui.make_app_page()`.
- Render Print Formats using Jinja2 (`doc.get_formatted("field", doc)`) and register custom template helpers via `jinja = {"methods": [...]}` in `hooks.py`.
- Always set `host_name` in `site_config.json` so background PDF generators resolve logos and stylesheets reliably.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef src fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef build fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef out fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Src["public/js/*.bundle.js + scss"]:::src -- "bench build (esbuild)" --> Dist["sites/assets/<app>/dist/*.hash.js + assets.json"]:::build
    Dist --> Nginx["Nginx /assets/ Static Cache"]:::out

    Doc["Document + Print Format HTML"]:::src -- "Jinja2 Render" --> HTML["Rendered Print HTML"]:::build
    HTML -- "wkhtmltopdf / WeasyPrint" --> PDF["Downloadable / Emailed PDF"]:::out
```

---

### Step 9: Quiz

1. Which build tool does modern Frappe (v14/v15+) use via `bench build` to bundle `*.bundle.js` and SCSS files?
   - A) Webpack 4
   - B) esbuild
   - C) Gulp + Grunt
   - D) Vite SSR

2. How do you expose a custom Python formatting function to Jinja2 Print Formats and `www/` templates?
   - A) Declare `jinja = {"methods": ["my_app.utils.my_func"]}` in `hooks.py`
   - B) Annotate it with `@frappe.whitelist()`
   - C) Put it inside `sites/assets/jinja.py`
   - D) Add it to `modules.txt`

3. Why do images or CSS frequently fail to render in `wkhtmltopdf`-generated PDFs inside Docker or reverse-proxied deployments?
   - A) `wkhtmltopdf` does not support PNGs
   - B) `host_name` in `site_config.json` is missing or the container cannot resolve the external site URL internally to fetch `/assets/` and `/files/`
   - C) Jinja2 strips `<img>` tags automatically
   - D) Redis expires Print Format files

4. Which `frappe.ui` helper initializes the standard Desk Page header, breadcrumbs, and filter toolbar inside a custom `Page` JS file?
   - A) `frappe.ui.form.on`
   - B) `frappe.ui.make_app_page`
   - C) `frappe.ui.Dialog`
   - D) `frappe.listview_settings`

*Submit your answers (e.g. 1-B, 2-A, 3-B, 4-B) to verify your score!*
