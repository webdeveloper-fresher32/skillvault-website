# Directory Structure and App Lifecycle

> "A Frappe App is a standard Python package with a superpower: `hooks.py` acts as its dependency-injection manifest, registering DocTypes, routes, background jobs, and event overrides into the core framework without modifying upstream code."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Forking Core Software Breaks Upgrades

Suppose you adopt ERPNext and need custom GST validation when a `Sales Invoice` is submitted. If a team directly edits `apps/erpnext/erpnext/accounts/doctype/sales_invoice/sales_invoice.py`:
- Every upstream security patch causes painful Git merge conflicts.
- Upgrading from Frappe v14 to v15 becomes nearly impossible.

#### How Frappe Apps Solve It

Frappe strictly separates **core apps** (`frappe`, `erpnext`) from **custom extension apps** (`fleet_ops`, `custom_billing`). You keep upstream apps untouched and place all custom DocTypes, controllers, scripts, and overrides inside your own installable Python package.

---

### Step 2: What Is It?

#### Anatomy of a Generated Frappe App (`fleet_ops`)

Running `bench new-app fleet_ops` scaffolds the following structure inside `apps/fleet_ops/`:

```text
apps/fleet_ops/
├── pyproject.toml                  # PEP 621 Python package metadata & dependencies
├── LICENSE
├── README.md
└── fleet_ops/                      # Main Python module
    ├── __init__.py                 # __version__ definition
    ├── hooks.py                    # Central integration manifest (events, assets, cron, overrides)
    ├── modules.txt                 # Lists logical Modules belonging to this app (e.g., "Fleet Operations")
    ├── patches.txt                 # Ordered list of database migration patches
    ├── config/                     # Desktop / workspace icons & docs metadata
    ├── fixtures/                   # Exported JSON customizations (Custom Fields, Workflows, Roles)
    ├── public/                     # Static assets compiled into `sites/assets/fleet_ops/`
    │   ├── js/
    │   └── css/
    ├── templates/                  # Reusable Jinja partials & Print Formats
    ├── www/                        # Public website/portal pages mapped automatically by filename
    └── fleet_ops/                  # Module directory (matches name in `modules.txt`)
        ├── __init__.py
        └── doctype/                # Every DocType under this module lives here
            └── vehicle_trip/
                ├── __init__.py
                ├── vehicle_trip.json
                ├── vehicle_trip.py
                ├── vehicle_trip.js
                └── test_vehicle_trip.py
```

---

### Step 3: Real-World Example

#### Understanding `hooks.py`: The App Nervous System

Every integration point between your custom app and Frappe is declared declaratively inside `fleet_ops/hooks.py`:

```python
# apps/fleet_ops/fleet_ops/hooks.py

app_name = "fleet_ops"
app_title = "Fleet Operations"
app_publisher = "BNS Logistics Tech"
app_description = "Enterprise transport management and trip accounting on Frappe"
app_email = "engineering@bnslogistics.io"
app_license = "MIT"

# Enforce dependency order: `erpnext` must be installed before `fleet_ops`
required_apps = ["frappe", "erpnext"]

# Inject compiled JS/CSS globally into the Desk Admin UI
app_include_js = "/assets/fleet_ops/js/fleet_theme.js"
app_include_css = "/assets/fleet_ops/css/fleet_desk.css"

# Attach client scripts to DocTypes owned by OTHER apps (zero upstream edits!)
doctype_js = {
    "Sales Invoice": "public/js/sales_invoice_custom.js"
}

# React to document lifecycle events on ANY DocType across installed apps
doc_events = {
    "Sales Invoice": {
        "on_submit": "fleet_ops.events.sales_invoice.link_completed_trips",
        "on_cancel": "fleet_ops.events.sales_invoice.unlink_completed_trips"
    }
}

# Register background scheduled jobs
scheduler_events = {
    "daily": [
        "fleet_ops.tasks.check_expiring_vehicle_permits"
    ],
    "cron": {
        "*/15 * * * *": [
            "fleet_ops.tasks.sync_gps_telemetry"
        ]
    }
}

# Export declarative customizations (Custom Fields, Property Setters) via `bench export-fixtures`
fixtures = [
    {"dt": "Custom Field", "filters": [["module", "=", "Fleet Operations"]]},
    {"dt": "Property Setter", "filters": [["module", "=", "Fleet Operations"]]}
]
```

---

### Step 4: How Does It Work?

#### The App Installation & Resolution Order

A site can have multiple apps installed (`sites/<site>/apps` stored in `tabInstalled Application`). When Frappe resolves hooks:

1. **Installation Order Matters:** Frappe iterates through `frappe.get_installed_apps()` in order (`frappe` $\rightarrow$ `erpnext` $\rightarrow$ `fleet_ops`).
2. **Lifecycle Callbacks:** During `bench --site fleet.local install-app fleet_ops`, Frappe runs:
   - `before_install` hook (optional validation).
   - `sync_for("fleet_ops")` (creates all `tab<DocType>` tables defined in `doctype/` folders).
   - Imports any JSON files under `fixtures/`.
   - `after_install` hook (seeds default Roles, Settings, or sample master records).
3. **Uninstallation (`bench uninstall-app`):** Drops all DocTypes owned exclusively by that app (`modules.txt`), runs `before_uninstall` / `after_uninstall`, and removes the app from the site's `Installed Application` list—while keeping the app's files available in `apps/` for other sites.

---

### Step 5: Lifecycle Hook Examples (`install.py` & `modules.txt`)

#### 1. `fleet_ops/modules.txt`
Every folder name matching a module must appear on its own line in `modules.txt`, otherwise `bench migrate` skips syncing its DocTypes:
```text
Fleet Operations
Fleet Billing
```

#### 2. `fleet_ops/install.py` (Seed Master Data Idempotently)
Referenced in `hooks.py` via `after_install = "fleet_ops.install.after_install"`:

```python
import frappe

def after_install():
    """Creates default Vehicle Categories and Roles idempotently upon app installation."""
    default_roles = ["Fleet Manager", "Trip Dispatcher", "Fleet Accountant"]
    for role_name in default_roles:
        if not frappe.db.exists("Role", role_name):
            frappe.get_doc({
                "doctype": "Role",
                "role_name": role_name,
                "desk_access": 1
            }).insert(ignore_permissions=True)

    frappe.db.commit()
```

#### 3. Adding an App from Git to Production
```bash
# Download app from GitHub/GitLab and install Python package into bench env/
bench get-app https://github.com/your-org/fleet_ops.git --branch main

# Install onto a specific tenant site
bench --site client-a.app.io install-app fleet_ops

# Later, safely inspect installed apps on a site
bench --site client-a.app.io list-apps
```

---

### Step 6: How Is It Used in Production?

| Scenario | Common Pitfall | Production Solution |
| :--- | :--- | :--- |
| **Missing `modules.txt` Entry** | Creating a module folder manually without registering it in `modules.txt` causes `bench migrate` to silently ignore its DocTypes. | Always add new Module Def names to `modules.txt` or create modules via Desk UI (`Module Def` DocType) in developer mode. |
| **Non-Idempotent `after_install`** | Re-running setup code crashes if a Role or Record already exists. | Guard every seed insertion with `if not frappe.db.exists(...)`. |
| **Circular `required_apps`** | App A requires App B and App B requires App A, breaking CI fresh site provisioning. | Maintain a strict DAG (Directed Acyclic Graph) of app dependencies (`frappe` $\rightarrow$ `erpnext` $\rightarrow$ `custom_app`). |
| **Editing Core `apps/frappe` Files** | Hotfixing core directly is wiped out on next Docker rebuild or `bench update`. | Always implement fixes via `doc_events`, `override_doctype_class`, or `override_whitelisted_methods` inside your own app. |

---

### Step 7: Quick Revision

- Never fork or edit `apps/frappe` or `apps/erpnext` directly; keep customizations isolated in your own Frappe app.
- `hooks.py` is the central manifest wiring `doc_events`, `scheduler_events`, `doctype_js`, `fixtures`, and `required_apps`.
- `modules.txt` registers the module namespaces whose `doctype/` folders Frappe scans during `bench migrate`.
- `bench get-app` fetches and installs an app into the shared bench environment, while `bench --site <name> install-app` activates its tables and fixtures inside one isolated tenant database.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef start fill:#0284c7,stroke:#38bdf8,stroke-width:2px,color:#fff;
    classDef step fill:#0f172a,stroke:#38bdf8,stroke-width:1.5px,color:#f8fafc;
    classDef db fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Cmd(["bench --site fleet.local install-app fleet_ops"]):::start --> Deps["Check required_apps in hooks.py"]:::step
    Deps --> Pre["Run before_install hook"]:::step
    Pre --> Sync["Scan modules.txt -> Sync DocType JSONs to SQL tables"]:::db
    Sync --> Fix["Load fixtures/*.json (Custom Fields, Workflows)"]:::db
    Fix --> Post["Run after_install hook (Seed Roles & Defaults)"]:::step
    Post --> Done(["Register App in tabInstalled Application"]):::db
```

---

### Step 9: Quiz

1. What is the primary role of `hooks.py` inside a Frappe application?
   - A) Defining MariaDB SQL table columns for a DocType
   - B) Declaring integration hooks (`doc_events`, `scheduler_events`, asset bundles, overrides, and fixtures) with the core framework
   - C) Storing tenant database passwords
   - D) Replacing Nginx configuration in production

2. What happens if a new DocType's module folder is not listed in the app's `modules.txt`?
   - A) Frappe refuses to boot Gunicorn
   - B) `bench migrate` will not discover or synchronize its DocTypes cleanly
   - C) Redis deletes the site cache
   - D) All REST APIs return HTTP 502

3. Which `hooks.py` configuration ensures another prerequisite app (like `erpnext`) is installed before your app?
   - A) `app_dependencies`
   - B) `depends_on_apps`
   - C) `required_apps`
   - D) `preload_apps`

4. How should you add custom JavaScript behavior to a core `Sales Invoice` form without modifying `apps/erpnext`?
   - A) Edit `sales_invoice.js` inside `apps/erpnext`
   - B) Declare `doctype_js = {"Sales Invoice": "public/js/sales_invoice_custom.js"}` in your custom app's `hooks.py`
   - C) Put inline `<script>` tags inside MariaDB
   - D) Disable `developer_mode`

*Submit your answers (e.g. 1-B, 2-B, 3-C, 4-B) to verify your score!*
