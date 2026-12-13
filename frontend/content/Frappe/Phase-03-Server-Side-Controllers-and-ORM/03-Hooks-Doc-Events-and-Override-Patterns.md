# Hooks, Doc Events, and Override Patterns

> "When you need to inject custom logic into `Sales Invoice` or override a core method in `erpnext`, Frappe gives you composable `hooks.py` registries (`doc_events`, `override_doctype_class`, `override_whitelisted_methods`) so multiple apps collaborate cleanly without monkey-patching collisions."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Two Custom Apps Extending the Same Core DocType

Suppose your site runs `erpnext`, an official regional tax app (`india_compliance`), and your own transport app (`fleet_ops`). All three need to run custom checks when a `Sales Invoice` is submitted:
- If `fleet_ops` naively overwrites a method via runtime monkey patching, it silently breaks `india_compliance`'s GST hooks!
- If `fleet_ops` copies ERPNext's `sales_invoice.py`, upstream bug fixes disappear.

#### How Frappe Solves It

Frappe provides a clean priority-ordered **Hook & Class Extension Architecture** declared in `hooks.py`.

---

### Step 2: What Is It?

#### Comparing Frappe Extension Mechanisms

| Mechanism in `hooks.py` | Granularity | Multiple Apps Composable? | Best Use Case |
| :--- | :--- | :---: | :--- |
| **`doc_events`** | Specific lifecycle hook (`validate`, `on_submit`, etc.) | **Yes (All execute in app order)** | Adding validations, sync triggers, or ledger side-effects to existing DocTypes. |
| **`override_doctype_class`** | Entire Python `Document` subclass | **Last app wins unless chained via `super()`** | Changing *core behavior* inside an existing controller method where `doc_events` isn't enough. |
| **`override_whitelisted_methods`** | Specific `@frappe.whitelist()` RPC function | **Last app wins** | Replacing a core API endpoint with custom logic. |
| **`extend_bootinfo`** | Desk initial JSON payload (`frappe.boot`) | **Yes (All execute)** | Injecting user/company metadata available immediately on Desk page load. |

---

### Step 3: Real-World Example

#### 1. Composable `doc_events` Across Apps (Preferred Pattern)

In `apps/fleet_ops/fleet_ops/hooks.py`:
```python
doc_events = {
    "Sales Invoice": {
        "validate": "fleet_ops.events.sales_invoice.validate_trip_billing",
        "on_submit": "fleet_ops.events.sales_invoice.mark_trips_billed",
        "on_cancel": "fleet_ops.events.sales_invoice.revert_trips_billed",
    },
    # Wildcard "*" runs on EVERY DocType save/submit across the site—use sparingly!
    "*": {
        "on_update": "fleet_ops.audit.record_webhook_outbox"
    }
}
```

Handler implementation in `fleet_ops/events/sales_invoice.py`:
```python
import frappe
from frappe import _

def validate_trip_billing(doc, method=None):
    """Ensure linked Vehicle Trip is Submitted and not already invoiced."""
    if not doc.get("vehicle_trip"):
        return

    trip_status = frappe.db.get_value(
        "Vehicle Trip", doc.vehicle_trip, ["docstatus", "billing_status"], as_dict=True
    )
    if not trip_status or trip_status.docstatus != 1:
        frappe.throw(_("Linked Vehicle Trip {0} must be submitted first.").format(doc.vehicle_trip))

    if doc.is_new() and trip_status.billing_status == "Billed":
        frappe.throw(_("Vehicle Trip {0} is already billed.").format(doc.vehicle_trip))

def mark_trips_billed(doc, method=None):
    if doc.get("vehicle_trip"):
        frappe.db.set_value("Vehicle Trip", doc.vehicle_trip, "billing_status", "Billed")
```

#### 2. `override_doctype_class` (When `doc_events` Isn't Enough)

Sometimes you must override a specific internal helper method (e.g. `set_missing_values` or `calculate_taxes_and_totals`) on `SalesInvoice`. Register it in `hooks.py`:
```python
override_doctype_class = {
    "Sales Invoice": "fleet_ops.overrides.sales_invoice.CustomSalesInvoice"
}
```

Implement by inheriting directly from the original class and **always calling `super()`**:
```python
from erpnext.accounts.doctype.sales_invoice.sales_invoice import SalesInvoice

class CustomSalesInvoice(SalesInvoice):
    def validate(self):
        # Always preserve parent validations!
        super().validate()
        self.apply_fleet_detention_surcharge()

    def apply_fleet_detention_surcharge(self):
        if self.get("detention_days", 0) > 0:
            self.detention_fee = self.detention_days * 1500
```

---

### Step 4: How Does It Work?

#### Execution Order When Saving a Document

Suppose `Sales Invoice` has:
1. Core `SalesInvoice` controller (`apps/erpnext`)
2. `CustomSalesInvoice` via `override_doctype_class` (`apps/fleet_ops`)
3. `doc_events["Sales Invoice"]["validate"]` in `india_compliance` and `fleet_ops`

On `doc.save()`:
1. Frappe instantiates `CustomSalesInvoice` instead of `SalesInvoice`.
2. Calls `doc.run_method("validate")`:
   - Executes `CustomSalesInvoice.validate()` $\rightarrow$ calls `super().validate()` (`SalesInvoice.validate()`).
   - Iterates through all installed apps' `doc_events["Sales Invoice"]["validate"]` handlers in `apps.txt` order.
   - Iterates through any `doc_events["*"]["validate"]` global handlers.
3. Also fires any enabled database **Server Scripts** (`Server Script` DocType) configured for `Before Save`.

---

### Step 5: `override_whitelisted_methods` & `extend_bootinfo`

```python
# hooks.py
override_whitelisted_methods = {
    "frappe.desk.search.search_link": "fleet_ops.overrides.search.custom_search_link"
}

extend_bootinfo = "fleet_ops.boot.get_bootinfo"
```

```python
# fleet_ops/boot.py
import frappe

def get_bootinfo(bootinfo):
    """Attach fleet settings to `frappe.boot` once per Desk load."""
    bootinfo.fleet_default_currency = frappe.db.get_single_value("Fleet Settings", "default_currency") or "INR"
```

---

### Step 6: How Is It Used in Production?

| Scenario | Hazard | Best Practice |
| :--- | :--- | :--- |
| **Multiple `override_doctype_class` Apps** | App B's `override_doctype_class` completely replaces App A's subclass if App B inherits from `SalesInvoice` directly instead of dynamically chaining! | Prefer `doc_events` over `override_doctype_class` whenever possible (`doc_events` stacks cleanly across *all* apps). |
| **Heavy Wildcard `"*"` Hooks** | Putting slow DB queries in `doc_events["*"]` executes on **every single** DocType write (including `Error Log`, `Version`, `Session`, `Communication`)! | Inside `"*"` handlers, always guard early (`if doc.doctype in IGNORED_DOCTYPES: return`) and keep work near-zero latency. |
| **Forgetting `super()`** | Overriding `validate()` in `override_doctype_class` without calling `super().validate()` disables core accounting/stock validations! | **Always** call `super().<method>()` unless intentionally replacing the entire routine. |
| **Signature Mismatch in `doc_events`** | Defining `def my_hook(doc):` without `method=None` throws `TypeError` because Frappe passes `(doc, method)`. | Always accept `(doc, method=None)` in every `doc_events` handler. |

---

### Step 7: Quick Revision

- Prefer **`doc_events`** first: multiple apps can hook into the same DocType lifecycle cleanly without conflicts.
- Reserve **`override_doctype_class`** for modifying internal helper methods not exposed as lifecycle events, and always invoke `super()`.
- Never forget `(doc, method=None)` parameters in `doc_events` functions.
- Guard `doc_events["*"]` carefully so system log DocTypes (`Error Log`, `Version`, `Activity Log`) do not trigger recursive loops!

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef core fill:#0f172a,stroke:#38bdf8,stroke-width:1.5px,color:#f8fafc;
    classDef hook fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef app fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Call(["doc.run_method('validate')"]):::hook --> Resolve["Resolve Class: override_doctype_class OR Base Controller"]:::core
    Resolve --> ExecClass["Run Class.validate() -> super().validate()"]:::core
    ExecClass --> AppHooks["Run doc_events[DocType]['validate'] across all Apps"]:::app
    AppHooks --> Wildcard["Run doc_events['*']['validate']"]:::app
    Wildcard --> DB["Persist to MariaDB / PostgreSQL"]:::core
```

---

### Step 9: Quiz

1. Which `hooks.py` directive allows multiple independent apps to safely attach `validate` or `on_submit` logic to `Sales Invoice` without overwriting each other?
   - A) `override_doctype_class`
   - B) `doc_events`
   - C) `override_whitelisted_methods`
   - D) `fixtures`

2. What parameters does Frappe pass to every function registered inside `doc_events`?
   - A) `(self)` only
   - B) `(request, response)`
   - C) `(doc, method)`
   - D) `(doctype, name, filters)`

3. What severe bug occurs if you implement `def validate(self):` inside an `override_doctype_class` subclass without calling `super().validate()`?
   - A) Frappe automatically reverts the file on disk
   - B) All core validations in the parent controller (e.g., ERPNext accounting/tax checks) are bypassed
   - C) Gunicorn kills the worker thread
   - D) The DocType becomes read-only

4. Why must `doc_events["*"]` handlers guard against system DocTypes like `Error Log`, `Activity Log`, and `Version`?
   - A) System DocTypes don't exist in MariaDB
   - B) Logging or mutating inside a `"*"` handler triggers another save, risking infinite recursion or massive slowdown on every background log write
   - C) Wildcard hooks only run in `developer_mode`
   - D) Wildcard hooks cannot read `doc.doctype`

*Submit your answers (e.g. 1-B, 2-C, 3-B, 4-B) to verify your score!*
