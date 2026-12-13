# List View, Dialogs, and UI APIs

> "Beyond forms, Frappe Desk lets you inject status badges, quick filters, bulk selection actions, and multi-field modal workflows directly into List Views with declarative JS settings."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Bulk Operations & Prompted Workflows

Imagine an operations dispatcher reviewing 50 Pending `Vehicle Trip` records in List View:
- Clicking into 50 forms one by one just to assign a driver or mark `"Dispatched"` wastes hours.
- Users need color-coded status pills (`In Transit` in Blue, `Delayed` in Red, `Settled` in Green) immediately scannable in the list table, plus a bulk action `"Bulk Assign Driver"` opening a clean modal dialog.

---

### Step 2: What Is It?

#### Frappe Desk Client UI Toolkit

| API / Object | Purpose | Key Options / Methods |
| :--- | :--- | :--- |
| **`frappe.listview_settings[DT]`** | Customizes `<doctype>_list.js` in Desk | `get_indicator(doc)`, `onload(listview)`, `add_fields`, `button`, `formatters` |
| **`frappe.ui.Dialog`** | Rich multi-field modal popups using any DocField types | `fields`, `primary_action_label`, `primary_action(values)` |
| **`frappe.prompt()`** | Shorthand helper for quick 1-to-3 field dialogs | `frappe.prompt([{fieldname, fieldtype, label}], callback)` |
| **`frappe.confirm()`** | Confirmation modal before destructive actions | `frappe.confirm("Cancel 12 trips?", on_yes, on_no)` |
| **`frappe.call()` / `frm.call()`** | Executes `@frappe.whitelist()` Python RPC endpoints cleanly | Automatically attaches CSRF token + handles errors/freeze UI |
| **`frappe.show_alert()` / `msgprint()`** | Non-blocking toast vs modal alert feedback | `{ message: "...", indicator: "green" }` |

---

### Step 3: Real-World Example

#### Custom List View Badges & Bulk Driver Assignment Modal (`vehicle_trip_list.js`)

Create `vehicle_trip_list.js` right alongside `vehicle_trip.js` inside `doctype/vehicle_trip/`:

```javascript
// apps/fleet_ops/fleet_ops/fleet_ops/doctype/vehicle_trip/vehicle_trip_list.js

frappe.listview_settings["Vehicle Trip"] = {
    // Ensure fields needed by `get_indicator` are fetched in List View SQL
    add_fields: ["status", "billing_status", "is_delayed"],

    get_indicator(doc) {
        if (doc.is_delayed) {
            return [__("Delayed"), "red", "is_delayed,=,1"];
        }
        const status_colors = {
            "Draft": "gray",
            "Dispatched": "blue",
            "In Transit": "orange",
            "Completed": "green"
        };
        return [__(doc.status), status_colors[doc.status] || "gray", `status,=,${doc.status}`];
    },

    onload(listview) {
        // Add Bulk Action inside the "Actions" dropdown when rows are checked
        listview.page.add_action_item(__("Assign Driver in Bulk"), () => {
            const selected = listview.get_checked_items();
            if (!selected.length) {
                frappe.msgprint(__("Please select at least one trip."));
                return;
            }

            const d = new frappe.ui.Dialog({
                title: __("Bulk Assign Driver ({0} Trips)", [selected.length]),
                fields: [
                    {
                        label: __("Driver"),
                        fieldname: "driver",
                        fieldtype: "Link",
                        options: "Driver",
                        reqd: 1
                    },
                    {
                        label: __("Dispatch Remarks"),
                        fieldname: "remarks",
                        fieldtype: "Small Text"
                    }
                ],
                primary_action_label: __("Assign"),
                primary_action(values) {
                    frappe.call({
                        method: "fleet_ops.api.bulk_assign_driver",
                        args: {
                            trip_names: selected.map(row => row.name),
                            driver: values.driver,
                            remarks: values.remarks
                        },
                        freeze: true,
                        callback(r) {
                            d.hide();
                            listview.refresh();
                            frappe.show_alert({
                                message: __("Assigned {0} trips successfully", [selected.length]),
                                indicator: "green"
                            });
                        }
                    });
                }
            });
            d.show();
        });
    }
};
```

---

### Step 4: How Does It Work?

#### `frappe.call` vs `frm.call`

1. **`frappe.call({ method, args })`:**
   - Calls any standalone `@frappe.whitelist()` Python function path (`"fleet_ops.api.bulk_assign_driver"`).
   - Sends `POST /api/method/fleet_ops.api.bulk_assign_driver` with the session's `X-Frappe-CSRF-Token`.
2. **`frm.call({ method, doc, args })`:**
   - Calls a `@frappe.whitelist()` **instance method directly on the Python `Document` class** (`class VehicleTrip(Document)`), automatically serializing the current form's unsaved `frm.doc` JSON state to the backend, executing the method, and syncing any modified fields back onto `frm.doc` in the browser!
   - Extremely clean for `"Calculate Taxes"` or `"Fetch GPS Distance"` buttons where the backend needs the current form state without forcing a database save first.

---

### Step 5: Quick Reference Patterns (`frappe.prompt`, `confirm`, `set_route`)

```javascript
// 1. One-liner prompt dialog
frappe.prompt(
    { label: __("Cancellation Reason"), fieldname: "reason", fieldtype: "Small Text", reqd: 1 },
    (values) => {
        frm.call("cancel_with_reason", { reason: values.reason });
    },
    __("Confirm Trip Cancellation"),
    __("Proceed")
);

// 2. Navigating programmatically inside Desk SPA
frappe.set_route("List", "Vehicle Trip", { status: "In Transit" });
frappe.new_doc("Vehicle Trip", { customer: frm.doc.name });
```

---

### Step 6: How Is It Used in Production?

| Scenario | Pitfall | Production Best Practice |
| :--- | :--- | :--- |
| **Missing `add_fields` in List View** | Checking `doc.is_delayed` in `get_indicator()` fails silently (`undefined`) if `is_delayed` isn't marked `in_list_view` or listed in `add_fields`. | Always declare every field referenced by `get_indicator` inside `add_fields: [...]`. |
| **XSS via HTML in `msgprint` / Formatters** | Rendering raw user input in custom List formatters opens Stored XSS vulnerabilities. | Wrap untrusted text with `frappe.utils.escape_html(val)` before building HTML strings. |
| **Long Bulk Loops in Browser** | Firing 50 separate `frappe.call` requests inside a JS `forEach` loop exhausts browser connections and creates partial updates. | Send an array of IDs (`trip_names`) in **one** `frappe.call` to Python, validate atomically (or enqueue if >100 items), and return a summary. |
| **Forgetting `freeze: true`** | Users double-click Dialog primary buttons during slow backend calls, submitting duplicate RPCs. | Always set `freeze: true` (or disable the primary button inside `primary_action`) during mutations. |

---

### Step 7: Quick Revision

- Customize DocType List Views inside `<doctype>_list.js` using `frappe.listview_settings["<DocType>"]`.
- Always include fields used by `get_indicator(doc)` inside `add_fields`.
- Build multi-field interactive modals using `frappe.ui.Dialog` with native Frappe field types (`Link`, `Date`, `Currency`).
- Use `frm.call()` for Document controller instance methods (syncs unsaved `frm.doc` automatically) and `frappe.call()` for module-level whitelisted RPC functions.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef ui fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef modal fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef api fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    List["List View (checked rows)"]:::ui --> Action["Action Menu -> Dialog opens"]:::modal
    Action --> Input["User enters Driver + Remarks"]:::modal
    Input --> RPC["Single frappe.call() with trip_names[] & freeze: true"]:::api
    RPC --> Py["@frappe.whitelist() Python Batch Handler"]:::api
    Py --> Refresh["d.hide() + listview.refresh() + show_alert()"]:::ui
```

---

### Step 9: Quiz

1. Why must you list `status` or custom fields in `add_fields` inside `frappe.listview_settings` if they aren't shown as columns?
   - A) To create a new database index
   - B) So Frappe includes those columns in the List View API `SELECT` payload passed to `get_indicator(doc)`
   - C) To make the columns editable inline
   - D) To export them to `fixtures`

2. What is the key advantage of `frm.call("my_method")` over `frappe.call({ method: "..." })` inside a form script?
   - A) `frm.call` skips `@frappe.whitelist()` checks
   - B) `frm.call` sends the current unsaved `frm.doc` state to a `Document` instance method and automatically merges returned field updates back into the form
   - C) `frm.call` executes locally in WebAssembly
   - D) `frm.call` bypasses CSRF validation

3. Why should bulk list operations send all checked record names in one `frappe.call()` rather than looping `frappe.call()` in JavaScript?
   - A) JavaScript arrays cannot be iterated over
   - B) One backend call guarantees atomic transaction handling (or clean background queueing), avoids browser connection saturation, and eliminates partial-failure states
   - C) MariaDB blocks concurrent browser requests
   - D) `frappe.ui.Dialog` deletes `selected` after 1 call

4. How do you render a clickable filterable status pill in a Frappe List View?
   - A) Implement `get_indicator(doc)` returning `[label, color, filter_query]`
   - B) Edit `apps/frappe/public/js/list_view.js`
   - C) Set `in_list_view: 2` in JSON
   - D) Add a `Virtual` field

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-A) to verify your score!*
