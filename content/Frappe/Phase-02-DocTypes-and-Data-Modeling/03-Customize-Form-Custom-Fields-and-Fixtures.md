# Customize Form, Custom Fields, and Fixtures

> "Never edit another app's DocType JSON directly. Store your schema extensions as `Custom Field` and `Property Setter` records, and export them into Git as `fixtures` so every environment reproduces identically."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Upgrading ERPNext Without Losing Custom Fields

Suppose your company installs **ERPNext** (`erpnext` app) and wants to add two columns to `Sales Invoice`: `vehicle_number` (Link to `Vehicle`) and `eway_bill_no` (Data), plus make `po_no` mandatory.
- If you edit `apps/erpnext/.../sales_invoice.json` directly, `git pull` / upgrades break immediately, and your changes sit inside a third-party repository you do not own.
- If you create fields via **Customize Form** in the browser *only* on your dev laptop's database without exporting them, production servers will never receive those columns during deployment!

#### How Frappe Solves It

Frappe introduces **overlay metadata DocTypes** (`Custom Field` and `Property Setter`) paired with **`fixtures`** in your custom app's `hooks.py`.

---

### Step 2: What Is It?

#### Overlay Customization Layers

When Frappe loads metadata for any DocType (`frappe.get_meta("Sales Invoice")`), it merges **three layers** dynamically and caches the result in Redis:

| Layer | Stored Where | Purpose |
| :--- | :--- | :--- |
| **1. Base DocType JSON** | `apps/erpnext/.../sales_invoice.json` | Upstream fields shipped by the owning app. |
| **2. `Custom Field`** | `tabCustom Field` (SQL) / `fixtures/custom_field.json` | Adds brand-new SQL columns (`ALTER TABLE tabSales Invoice ADD COLUMN ...`) owned by *your* module. |
| **3. `Property Setter`** | `tabProperty Setter` (SQL) / `fixtures/property_setter.json` | Overrides properties of existing fields (`reqd=1`, `hidden=1`, `label="GSTIN"`, `default="INR"`). |

---

### Step 3: Real-World Example

#### Cleanly Customizing `Sales Invoice` Inside `fleet_ops`

Follow this exact GitOps workflow whenever extending an existing DocType:

1. Open **Customize Form** in Desk (`/app/customize-form`), pick `Sales Invoice`.
2. Add custom fields (`vehicle_trip`, `lr_number`) and check **Is System Generated = 0**, ensuring the **Module** is set or filtered appropriately.
3. Configure `fixtures` in `apps/fleet_ops/fleet_ops/hooks.py`:

```python
# apps/fleet_ops/fleet_ops/hooks.py

fixtures = [
    {
        "dt": "Custom Field",
        "filters": [
            ["name", "in", [
                "Sales Invoice-vehicle_trip",
                "Sales Invoice-lr_number",
                "Customer-gst_category"
            ]]
        ]
    },
    {
        "dt": "Property Setter",
        "filters": [
            ["doc_type", "in", ["Sales Invoice", "Vehicle Trip"]]
        ]
    },
    {
        "dt": "Role",
        "filters": [
            ["name", "in", ["Fleet Manager", "Trip Dispatcher"]]
        ]
    }
]
```

4. Run the export command:
```bash
bench --site fleet.local export-fixtures --app fleet_ops
```

Frappe serializes matching records cleanly into `apps/fleet_ops/fleet_ops/fixtures/*.json`. Commit those files to Git. Whenever another developer or CI/CD pipeline runs `bench migrate`, Frappe automatically imports and applies every `Custom Field` and `Property Setter`!

---

### Step 4: How Does It Work?

#### Programmatic Alternative: `create_custom_fields` in Python

For complex enterprise apps, many Frappe engineers prefer defining custom fields in Python inside `setup.py` / `install.py` using `frappe.custom.doctype.custom_field.custom_field.create_custom_fields`. Why?
- **Fixtures** overwrite database state cleanly on every `bench migrate` (great for declarative config, Workflows, Roles, Print Formats).
- **Programmatic `create_custom_fields`** guarantees deterministic field placement (`insert_after`), merges gracefully with other custom apps touching the same DocType, and avoids noisy JSON diffs if a client manually tweaks field labels on production!

---

### Step 5: Code & Implementation Example

#### Programmatic Custom Field Installation (`fleet_ops/setup/custom_fields.py`)
```python
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

def setup_custom_fields():
    """Idempotently creates Custom Fields on ERPNext DocTypes."""
    custom_fields = {
        "Sales Invoice": [
            {
                "fieldname": "fleet_section",
                "label": "Fleet & Trip Details",
                "fieldtype": "Section Break",
                "insert_after": "customer",
                "collapsible": 1
            },
            {
                "fieldname": "vehicle_trip",
                "label": "Vehicle Trip",
                "fieldtype": "Link",
                "options": "Vehicle Trip",
                "insert_after": "fleet_section",
                "search_index": 1
            },
            {
                "fieldname": "lr_number",
                "label": "Lorry Receipt (LR) No",
                "fieldtype": "Data",
                "insert_after": "vehicle_trip",
                "fetch_from": "vehicle_trip.lr_number",
                "read_only": 1
            }
        ]
    }
    create_custom_fields(custom_fields, update=True)
```

Wire it in `hooks.py` under both `after_install` and `after_migrate`:
```python
after_install = "fleet_ops.setup.custom_fields.setup_custom_fields"
after_migrate = "fleet_ops.setup.custom_fields.setup_custom_fields"
```

---

### Step 6: How Is It Used in Production?

| Scenario | Failure Mode | Best Practice |
| :--- | :--- | :--- |
| **Unfiltered Fixtures** | Putting `fixtures = ["Custom Field"]` with **no filters** exports *every* Custom Field from ERPNext/India Compliance into your app! | **Always** supply tight `filters` (by `module`, `dt`, or explicit `name in [...]`) in `hooks.py`. |
| **Client-Side Overrides Colliding** | A tenant admin changes a Custom Field's `hidden` flag in production, and the next `bench migrate` with fixtures overwrites it back. | Use `fixtures` for opinionated SaaS products you control completely, and `create_custom_fields(..., update=False)` or Property Setters carefully for customizable deployments. |
| **Deleting Obsolete Custom Fields** | Removing a field from `fixtures/custom_field.json` does **not** automatically drop it from existing production sites! | Write a post-model-sync patch (`frappe.delete_doc_if_exists("Custom Field", "Sales Invoice-old_col")`) to clean up deprecated fields. |
| **Server Scripts & Client Scripts** | Scripts created in Desk UI live only in SQL (`tabClient Script` / `tabServer Script`), not in Git. | Prefer version-controlled `.py` / `.js` files inside your app repository rather than database-stored Client/Server Scripts for production logic. |

---

### Step 7: Quick Revision

- **`Custom Field`** adds new columns to existing DocTypes (even from third-party apps like `erpnext`) without editing core source files.
- **`Property Setter`** alters properties (`reqd`, `hidden`, `default`, `options`) of existing fields safely.
- **`fixtures`** in `hooks.py` + `bench export-fixtures` exports database customizations into Git-tracked JSON files automatically synced on `bench migrate`.
- Always filter `fixtures` strictly so you never accidentally export unrelated ERPNext/system fields into your custom app.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef dev fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef git fill:#1e293b,stroke:#94a3b8,stroke-width:1.5px,color:#f8fafc;
    classDef prod fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    UI["Customize Form in Dev Site"]:::dev --> DBDev[("Dev tabCustom Field / tabProperty Setter")]:::dev
    DBDev -- "bench export-fixtures (filtered)" --> Git[("Git: app/fixtures/*.json")]:::git
    Git -- "git pull & bench migrate" --> DBProd[("Prod SQL Schema Updated + Metadata Cached")]:::prod
```

---

### Step 9: Quiz

1. Which two metadata DocTypes allow you to add columns and modify properties on an ERPNext DocType without touching ERPNext source code?
   - A) `Module Def` and `DocShare`
   - B) `Custom Field` and `Property Setter`
   - C) `File` and `Version`
   - D) `Workspace` and `Dashboard Chart`

2. What critical mistake occurs if you write `fixtures = ["Custom Field"]` without any `filters` in `hooks.py`?
   - A) Bench throws a syntax error on startup
   - B) `bench export-fixtures` exports *all* Custom Fields across every installed app (including ERPNext core/regional extensions) into your custom app
   - C) MariaDB drops all custom tables
   - D) Custom fields become read-only

3. When does Frappe import JSON files located in `your_app/fixtures/` into a target site's database?
   - A) On every HTTP GET request
   - B) During `install-app` and `bench migrate`
   - C) Only when `bench start` runs
   - D) Every night at midnight

4. If you remove a field from `fixtures/custom_field.json`, what happens on already-deployed production sites during `bench migrate`?
   - A) Frappe immediately deletes the column and data
   - B) The existing `Custom Field` record remains in the database unless explicitly deleted via a migration patch
   - C) `bench migrate` rolls back the entire database
   - D) The DocType becomes a Virtual DocType

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
