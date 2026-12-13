# Frappe Framework Quick Reference Cheatsheet

High-density syntax, CLI, ORM, lifecycle, client-side JS, and `hooks.py` reference for building production Frappe v15+ applications.

---

## 1. Essential Bench CLI Commands

```bash
# Workspace & Site Lifecycle
bench init my-bench --frappe-branch version-15
bench new-app fleet_ops
bench get-app https://github.com/frappe/erpnext --branch version-15
bench new-site fleet.local --admin-password admin --db-root-password root
bench --site fleet.local install-app fleet_ops
bench use fleet.local                              # Sets default site for bench commands
bench --site fleet.local set-config developer_mode 1

# Schema, Assets & Cache
bench --site all migrate                           # Pre-patches -> Schema sync -> Post-patches -> Fixtures
bench --site fleet.local export-fixtures --app fleet_ops
bench build --app fleet_ops                        # Compile *.bundle.js / scss with esbuild
bench watch                                        # Live dev bundler
bench clear-cache && bench clear-website-cache

# Diagnostics, Shell & Testing
bench console                                      # Interactive Python REPL bound to active site
bench mariadb                                      # Direct DB prompt
bench execute fleet_ops.tasks.sync_now --kwargs '{"force": true}'
bench --site test.local set-config allow_tests true
bench --site test.local run-tests --doctype "Vehicle Trip"

# Backup & Maintenance
bench --site fleet.local set-maintenance-mode on
bench --site fleet.local backup --with-files
bench --site fleet.local restore /path/to/db.sql.gz --with-public-files ... --with-private-files ...
```

---

## 2. Document Lifecycle Hook Order

| Operation | Exact Execution Sequence |
| :--- | :--- |
| **`doc.insert()`** | `before_insert` $\rightarrow$ `before_naming` $\rightarrow$ `autoname` $\rightarrow$ `before_validate` $\rightarrow$ `validate` $\rightarrow$ `before_save` $\rightarrow$ **SQL INSERT** $\rightarrow$ `after_insert` $\rightarrow$ `on_update` $\rightarrow$ `on_change` |
| **`doc.save()`** | `before_validate` $\rightarrow$ `validate` $\rightarrow$ `before_save` $\rightarrow$ **SQL UPDATE** $\rightarrow$ `on_update` $\rightarrow$ `on_change` |
| **`doc.submit()`** | `before_validate` $\rightarrow$ `validate` $\rightarrow$ `before_submit` $\rightarrow$ **SQL UPDATE (`docstatus=1`)** $\rightarrow$ `on_update` $\rightarrow$ `on_submit` $\rightarrow$ `on_change` |
| **`doc.cancel()`** | `before_cancel` $\rightarrow$ **SQL UPDATE (`docstatus=2`)** $\rightarrow$ `on_cancel` $\rightarrow$ `on_change` |
| **`doc.delete()`** | `on_trash` $\rightarrow$ **SQL DELETE** $\rightarrow$ `after_delete` |

---

## 3. Server-Side ORM & Query Builder (`frappe.db` & `frappe.qb`)

```python
# 1. Load / Create / Mutate Documents
doc = frappe.get_doc("Vehicle Trip", "TRIP-0001")
doc = frappe.new_doc("Vehicle Trip")
doc.append("expenses", {"expense_type": "Diesel", "amount": 2500})
doc.insert(ignore_permissions=False)

# 2. RBAC-Safe List Query (Use in user-facing APIs!)
rows = frappe.get_list(
    "Vehicle Trip",
    filters={"docstatus": 1, "freight_amount": [">", 5000]},
    fields=["name", "vehicle", "freight_amount"],
    order_by="start_date desc",
    limit_page_length=25,
)

# 3. Single-Value Shortcuts (Fast SQL)
val = frappe.db.get_value("Vehicle", "TRK-01", "registration_no")
exists = frappe.db.exists("Vehicle Trip", {"vehicle": "TRK-01", "docstatus": 1})
count = frappe.db.count("Vehicle Trip", {"status": "In Transit"})
frappe.db.set_value("Vehicle Trip", "TRIP-0001", "sync_status", "Synced")

# 4. PyPika Query Builder (Dialect-safe JOINs & Aggregates)
Trip = frappe.qb.DocType("Vehicle Trip")
Vehicle = frappe.qb.DocType("Vehicle")
summary = (
    frappe.qb.from_(Trip)
    .inner_join(Vehicle).on(Trip.vehicle == Vehicle.name)
    .select(Vehicle.name, frappe.query_builder.functions.Sum(Trip.freight_amount).as_("rev"))
    .where(Trip.docstatus == 1)
    .groupby(Vehicle.name)
    .run(as_dict=True)
)
```

---

## 4. Client Form Script Cheatsheet (`frappe.ui.form.on`)

```javascript
frappe.ui.form.on("Vehicle Trip", {
    setup(frm) {
        frm.set_query("driver", () => ({ filters: { status: "Active" } }));
    },
    refresh(frm) {
        if (frm.doc.docstatus === 1) {
            frm.add_custom_button(__("Sync GPS"), () => frm.call("sync_gps"), __("Actions"));
        }
        frm.toggle_display("permit_no", frm.doc.is_interstate === 1);
    },
    is_interstate(frm) {
        frm.toggle_reqd("permit_no", frm.doc.is_interstate === 1);
    }
});

// Child Table Events
frappe.ui.form.on("Trip Expense Item", {
    amount(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        const total = (frm.doc.expenses || []).reduce((s, r) => s + flt(r.amount), 0);
        frm.set_value("total_expense", total);
    }
});
```

---

## 5. `hooks.py` Master Reference

```python
app_name = "fleet_ops"
required_apps = ["frappe", "erpnext"]

app_include_js = "fleet_ops.bundle.js"
doctype_js = {"Sales Invoice": "public/js/sales_invoice_fleet.js"}

doc_events = {
    "Sales Invoice": {
        "validate": "fleet_ops.events.si.validate_trip",
        "on_submit": "fleet_ops.events.si.mark_billed",
    }
}

override_doctype_class = {"Sales Invoice": "fleet_ops.overrides.CustomSalesInvoice"}

permission_query_conditions = {"Vehicle Trip": "fleet_ops.permissions.trip_pqc"}
has_permission = {"Vehicle Trip": "fleet_ops.permissions.trip_hp"}

scheduler_events = {
    "daily": ["fleet_ops.tasks.daily_alerts"],
    "cron": {"*/15 * * * *": ["fleet_ops.tasks.sync_telemetry"]},
}

website_route_rules = [{"from_route": "/portal/<path:app_path>", "to_route": "portal"}]
fixtures = [{"dt": "Custom Field", "filters": [["module", "=", "Fleet Operations"]]}]
```

---

## 6. REST API & Background Queue Patterns

| Endpoint / Function | Usage |
| :--- | :--- |
| **List CRUD** | `GET /api/resource/Vehicle Trip?fields=["name","status"]&filters=[["docstatus","=",1]]` |
| **Single Doc** | `GET / PUT / DELETE /api/resource/Vehicle Trip/TRIP-0001` |
| **Token Auth Header** | `Authorization: token <api_key>:<api_secret>` |
| **Safe RPC Method** | `@frappe.whitelist(methods=["POST"])` $\rightarrow$ `POST /api/method/fleet_ops.api.func` |
| **Background Enqueue** | `frappe.enqueue("path.to.fn", queue="default", enqueue_after_commit=True, job_id="...", arg=1)` |
| **Realtime Push** | `frappe.publish_realtime("event_name", {"ok": True}, user=user, after_commit=True)` |
