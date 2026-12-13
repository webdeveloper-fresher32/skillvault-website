# Form Scripts and Client Lifecycle

> "Great Desk UX feels effortless: dropdowns automatically filter out busy drivers, totals recalculate as you type in child tables, and contextual workflow buttons appear cleanly based on `docstatus`."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Static Metadata Isn't Dynamic UX

DocType JSON defines fields and layout, but real workflows need live client interactivity:
- Selecting a `Company` should dynamically filter the `Vehicle` dropdown to only show active trucks belonging to that company.
- Editing a `amount` inside a Child Table row should instantly recalculate `total_expense` on the parent form before hitting Save.
- Submitted documents need custom action buttons (e.g., `"Dispatch Trip"`, `"Create Invoice"`) tucked cleanly into the form toolbar.

---

### Step 2: What Is It?

#### Form Lifecycle Events (`frappe.ui.form.on`)

| Event Name | When It Fires | Typical Usage |
| :--- | :--- | :--- |
| **`setup(frm)`** | Once when the form controller initializes. | Register dynamic `frm.set_query()` Link filters. |
| **`onload(frm)`** | When a document loads into the form (before `refresh`). | One-time fetches or defaults for new docs. |
| **`refresh(frm)`** | Every time form renders, reloads, saves, or submits. | **`frm.add_custom_button()`**, toggling read-only/hidden UI properties, status banners. |
| **`<fieldname>(frm)`** | Whenever that specific field value changes. | Dependent calculations, clearing stale dependent fields, fetching linked metadata. |
| **`validate(frm)`** | Client-side pre-flight before sending HTTP POST save. | Fast UX checks (remember: **always duplicate critical validation in Python too!**). |

#### Child Table Events
Register a second `frappe.ui.form.on("<ChildDocType>", { ... })` block in the same `.js` file! Frappe passes `(frm, cdt, cdn)` where `cdt` = Child DocType name, `cdn` = Child Row unique name (`locals[cdt][cdn]` or `frappe.get_doc(cdt, cdn)`).

---

### Step 3: Real-World Example

#### Dynamic Trip Form Script (`vehicle_trip.js`)

```javascript
// apps/fleet_ops/fleet_ops/fleet_ops/doctype/vehicle_trip/vehicle_trip.js

frappe.ui.form.on("Vehicle Trip", {
    setup(frm) {
        // Filter `driver` Link dropdown to only show Active, unassigned drivers
        frm.set_query("driver", () => {
            return {
                filters: {
                    status: "Active",
                    company: frm.doc.company
                }
            };
        });

        // Custom server query for complex SQL filtering on `vehicle`
        frm.set_query("vehicle", () => {
            return {
                query: "fleet_ops.queries.get_available_vehicles",
                filters: { trip_date: frm.doc.start_date }
            };
        });
    },

    refresh(frm) {
        // Show custom actions only on Submitted & Unbilled trips
        if (frm.doc.docstatus === 1 && frm.doc.billing_status !== "Billed") {
            frm.add_custom_button(__("Generate Sales Invoice"), () => {
                frm.call({
                    method: "create_sales_invoice",
                    doc: frm.doc,
                    freeze: true,
                    freeze_message: __("Creating Sales Invoice..."),
                    callback(r) {
                        if (r.message) {
                            frappe.set_route("Form", "Sales Invoice", r.message);
                        }
                    }
                });
            }, __("Actions"));
        }

        // Toggle field visibility dynamically
        frm.toggle_display("interstate_permit_no", frm.doc.is_interstate === 1);
    },

    is_interstate(frm) {
        frm.toggle_reqd("interstate_permit_no", frm.doc.is_interstate === 1);
    }
});

// Child Table Event Handlers for `Trip Expense Item`
frappe.ui.form.on("Trip Expense Item", {
    amount(frm, cdt, cdn) {
        recalculate_total_expense(frm);
    },
    expenses_remove(frm) {
        recalculate_total_expense(frm);
    }
});

function recalculate_total_expense(frm) {
    const total = (frm.doc.expenses || []).reduce(
        (acc, row) => acc + flt(row.amount),
        0
    );
    frm.set_value("total_expense", total);
}
```

---

### Step 4: How Does It Work?

#### Important `frm` Methods You Must Master

1. **`frm.set_value(field, val)` vs Mutating `frm.doc` Directly:**
   - Calling `frm.set_value("total", 500)` updates `frm.doc.total`, marks the form dirty (`Save` button appears), **and fires the `total` field trigger** + updates the DOM input cleanly.
   - Mutating `frm.doc.total = 500` silently changes memory without refreshing the UI widget unless `frm.refresh_field("total")` is called!
2. **`frm.set_df_property(fieldname, prop, val)`:**
   - Dynamically modifies metadata attributes on the fly: `frm.set_df_property("driver", "read_only", 1)` or dynamically changing `Select` options: `frm.set_df_property("route", "options", ["NH-48", "NH-44"])`.
3. **Custom Child Row Property Updates:**
   - To make a field read-only on a specific child grid column: `frm.fields_dict.expenses.grid.update_docfield_property("rate", "read_only", 1)`.

---

### Step 5: Writing a Custom Server Link Query (`queries.py`)

When simple dict `filters` in `frm.set_query` aren't enough (e.g., excluding vehicles already booked on overlapping dates), implement a server search method annotated with `@frappe.validate_and_sanitize_search_inputs`:

```python
import frappe

@frappe.whitelist()
@frappe.validate_and_sanitize_search_inputs
def get_available_vehicles(doctype, txt, searchfield, start, page_len, filters):
    trip_date = filters.get("trip_date")
    return frappe.db.sql(
        """
        SELECT v.name, v.registration_no
        FROM `tabVehicle` v
        WHERE v.status = 'Active'
          AND (v.name LIKE %(txt)s OR v.registration_no LIKE %(txt)s)
          AND NOT EXISTS (
              SELECT 1 FROM `tabVehicle Trip` t
              WHERE t.vehicle = v.name
                AND t.docstatus = 1
                AND t.start_date = %(trip_date)s
          )
        ORDER BY v.name ASC
        LIMIT %(page_len)s OFFSET %(start)s
        """,
        {"txt": f"%{txt}%", "trip_date": trip_date, "page_len": page_len, "start": start},
    )
```

---

### Step 6: How Is It Used in Production?

| Scenario | Common Bug | Production Best Practice |
| :--- | :--- | :--- |
| **Client-Only Security Validation** | Relying solely on JS `validate(frm)` or `read_only` checks—users can bypass JS easily via REST `/api/resource`! | Treat JS as **UX only**. Enforce every business constraint and permission check inside Python `validate()`! |
| **Duplicate Custom Buttons** | Adding `frm.add_custom_button()` inside `onload` or forgetting `refresh` cleanup causes duplicated or missing buttons after Save. | Always register buttons inside `refresh(frm)`—Frappe clears and re-renders the toolbar cleanly before calling `refresh`. |
| **Infinite `set_value` Loops** | Setting field B inside field A's handler and field A inside field B's handler freezes the browser tab. | Guard conditional updates (`if (flt(frm.doc.a) !== target) frm.set_value("a", target)`) or use `frappe.model.set_value` thoughtfully. |
| **Floating-Point Math in JS** | Writing `row.qty * row.rate` in JavaScript causes `0.1 + 0.2 === 0.30000000000000004` display bugs. | Always wrap numbers in Frappe's built-in `flt(val, precision)` global helper (`flt(row.amount)`). |

---

### Step 7: Quick Revision

- Register parent form hooks via `frappe.ui.form.on("Parent DocType", { ... })` and child grid hooks via `frappe.ui.form.on("Child DocType", { ... })`.
- Use `setup(frm)` for `frm.set_query()` Link dropdown filtering and `refresh(frm)` for conditional buttons (`frm.add_custom_button`) and display toggles.
- Always use `frm.set_value()` so DOM inputs refresh and dirty state tracks properly, and always wrap numbers in `flt()`.
- Never rely purely on client-side JS for business integrity—duplicate critical checks in Python `validate()`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef evt fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef ui fill:#0f172a,stroke:#38bdf8,stroke-width:1.5px,color:#f8fafc;
    classDef py fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Open(["User Opens Form"]):::evt --> Setup["setup(frm) -> Configure set_query Link filters"]:::ui
    Setup --> Refresh["refresh(frm) -> Render Custom Buttons & UI toggles"]:::ui
    Refresh --> Change["User Edits Child Amount -> Child trigger fires"]:::evt
    Change --> Calc["recalculate_total_expense -> frm.set_value()"]:::ui
    Calc --> Save["User Clicks Save -> JS validate(frm)"]:::evt
    Save --> Server["HTTP POST -> Python Document.validate() (Authoritative)"]:::py
```

---

### Step 9: Quiz

1. In which `frappe.ui.form.on` event should you place `frm.add_custom_button(...)` so buttons update cleanly whenever a document transitions from Draft (`0`) to Submitted (`1`)?
   - A) `setup(frm)`
   - B) `refresh(frm)`
   - C) `before_save(frm)`
   - D) `on_trash(frm)`

2. What is the difference between mutating `frm.doc.total = 100` directly versus calling `frm.set_value("total", 100)`?
   - A) No difference at all
   - B) `frm.set_value()` updates the DOM input, marks the form dirty, and triggers any field-change listeners; direct assignment does not
   - C) `frm.set_value()` skips database saving
   - D) `frm.doc.total = 100` automatically submits the document

3. Which decorator protects custom SQL search callbacks invoked by `frm.set_query` from malformed inputs?
   - A) `@frappe.whitelist()` alone
   - B) `@frappe.validate_and_sanitize_search_inputs`
   - C) `@frappe.only_for("System Manager")`
   - D) `@frappe.cache_result`

4. Why does Frappe provide the `flt()` helper in Desk JavaScript?
   - A) To fetch records from MariaDB
   - B) To parse numeric inputs safely, handle `null`/`undefined`, and apply currency precision rounding without floating-point artifacts
   - C) To format dates into ISO strings
   - D) To filter arrays in `frappe.listview_settings`

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
