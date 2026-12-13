# Role-Based Permissions and DocShare

> "Frappe's permission engine evaluates access at two layers: Document-level operations (`read`, `write`, `create`, `delete`, `submit`, `cancel`, `amend`) and Field-level Perm Levels (`0` through `9`)—plus explicit record sharing via `DocShare`."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Granular Enterprise Access Control

Consider a logistics company using `Vehicle Trip`:
- **Trip Dispatchers** need to create and edit Trips (`read`, `write`, `create`), and see customer/route details—but **must NOT see or modify** `client_billing_rate` or `net_profit_margin`!
- **Drivers** should only read Trips assigned to them (`if_owner` or shared via `DocShare`).
- **Fleet Accountants** can **Submit** and **Cancel** Trips—and read/write confidential pricing columns.

---

### Step 2: What Is It?

#### Frappe's Layered RBAC Model

| Layer | Controls What | Where Configured |
| :--- | :--- | :--- |
| **1. Role (`DocPerm`)** | Grants `read`, `write`, `create`, `delete`, `submit`, `cancel`, `amend`, `export`, `print` on a DocType. | DocType Permissions table / **Role Permission Manager** |
| **2. Perm Level (`0–9`)** | Restricts individual fields inside a DocType (`permlevel: 1` for financial fields, `permlevel: 0` for general fields). | Field's `permlevel` property + Role Permission table |
| **3. `if_owner` Flag** | Limits `read`/`write` strictly to documents where `doc.owner == frappe.session.user`. | Role Permission Manager checkbox |
| **4. `DocShare`** | Grants ad-hoc `read`/`write`/`share` permission on a *single* specific record to another user (like Google Docs Share). | Desk "Share" sidebar (`tabDocShare`) |

---

### Step 3: Real-World Example

#### Protecting Sensitive Financial Fields with `permlevel`

In `vehicle_trip.json`:
- Standard fields (`vehicle`, `driver`, `start_date`, `route`) have **`"permlevel": 0`** (default).
- Sensitive pricing fields (`freight_amount`, `net_margin`) have **`"permlevel": 1`**.

In Role Permission Manager:
- **Trip Dispatcher:**
  - `permlevel 0`: `read=1, write=1, create=1`
  - `permlevel 1`: *(no rule)* $\rightarrow$ Frappe hides `freight_amount` and `net_margin` from Desk UI **AND** strips/blocks them from `/api/resource/Vehicle Trip` responses and writes!
- **Fleet Accountant:**
  - `permlevel 0`: `read=1, write=1, submit=1, cancel=1`
  - `permlevel 1`: `read=1, write=1`

#### Programmatically Sharing a Document (`frappe.share`)
When a Manager assigns a Trip or Support Ticket to a specialist who otherwise lacks global Role access or `if_owner` ownership:
```python
import frappe

def share_trip_with_auditor(trip_name: str, auditor_email: str):
    """Grants read + write access on this single Vehicle Trip via DocShare."""
    frappe.share.add_docshare(
        doctype="Vehicle Trip",
        name=trip_name,
        user=auditor_email,
        read=1,
        write=1,
        share=0,
        notify=1,
    )
```

---

### Step 4: How Does It Work?

#### Important Nuances in `frappe.has_permission()`

1. **System Manager Is Not Always Bypassed If Permissions Don't Exist:** Unlike `Administrator` (which bypasses *all* permission checks), `System Manager` is just a Role—it only gets access where `DocPerm` grants it!
2. **Server-Side Python Calls Do NOT Enforce Permissions by Default:**
   - `frappe.get_doc("Vehicle Trip", name).save()` succeeds in Python regardless of the logged-in user unless you check `doc.check_permission("write")` OR the request came through `/api/resource` or `frappe.desk.form.save`!
   - Therefore, inside **every custom `@frappe.whitelist()` function**, call `doc.check_permission("read")` / `frappe.has_permission(..., throw=True)` explicitly!

---

### Step 5: Safe vs Unsafe Permission Handling in Custom APIs

```python
import frappe

# ❌ UNSAFE: Any logged-in user can approve ANY trip via /api/method!
@frappe.whitelist(methods=["POST"])
def unsafe_approve(trip_name: str):
    doc = frappe.get_doc("Vehicle Trip", trip_name)
    doc.submit()

# ✅ SAFE: Strictly validates `submit` permission + row-level access!
@frappe.whitelist(methods=["POST"])
def safe_approve(trip_name: str):
    doc = frappe.get_doc("Vehicle Trip", trip_name)
    doc.check_permission("submit")  # Validates Role + User Permissions + has_permission hooks!
    doc.submit()
    return {"status": "submitted", "name": doc.name}
```

---

### Step 6: How Is It Used in Production?

| Scenario | Security Hazard | Production Standard |
| :--- | :--- | :--- |
| **Abusing `ignore_permissions=True`** | Putting `.insert(ignore_permissions=True)` inside user-triggered endpoints lets unprivileged users create protected records. | Use `ignore_permissions=True` strictly for system-generated audit/log tables *after* validating business authorization first. |
| **Using `permlevel 1` for Confidential Data** | Hiding a field via JS (`frm.toggle_display`) only hides DOM elements—API responses still leak the raw JSON field! | **Always** use server-enforced `permlevel: 1+` so Frappe strips confidential fields at the API/serialization boundary itself. |
| **Editing DocType Permissions in Core Apps** | Editing permissions on `Sales Invoice` directly modifies `erpnext`'s JSON if `developer_mode` is on. | Always modify permissions on third-party DocTypes via **Role Permission Manager** (`Custom DocPerm`), which stays safely separated from core JSON. |

---

### Step 7: Quick Revision

- **Role Permissions (`DocPerm` / `Custom DocPerm`)** govern document actions (`read`, `write`, `create`, `submit`, `cancel`, `delete`).
- **Perm Levels (`0–9`)** restrict sensitive fields on both Desk UI and `/api/resource` JSON payloads.
- **`DocShare`** (`frappe.share.add_docshare`) shares individual document instances with specific users cleanly.
- Server-side `frappe.get_doc()` does not block reads/writes by default inside custom Python `@frappe.whitelist()` handlers—always call `doc.check_permission(...)` explicitly!

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef req fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef gate fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ok fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Check(["doc.check_permission('write')"]):::req --> Admin{"Is Administrator?"}:::gate
    Admin -- "Yes" --> Allow(["Allowed"]):::ok
    Admin -- "No" --> Share{"Explicit DocShare Match?"}:::gate
    Share -- "Yes" --> Allow
    Share -- "No" --> Role{"Role Has Perm + if_owner Match?"}:::gate
    Role -- "Yes" --> Field["Filter Out Perm Levels > User Role Access"]:::ok
    Role -- "No" --> Deny(["Throw frappe.PermissionError (403)"]):::gate
```

---

### Step 9: Quiz

1. Why is setting `"permlevel": 1` on a field vastly more secure than hiding it with `frm.toggle_display("margin", false)` in JavaScript?
   - A) JS runs faster
   - B) `permlevel` is enforced on the server, stripping unauthorized fields from `/api/resource` and blocking unauthorized writes; JS hiding only hides DOM elements
   - C) `permlevel` encrypts the field with AES
   - D) `frm.toggle_display` deletes the SQL column

2. What happens inside a custom `@frappe.whitelist()` Python function if you call `frappe.get_doc("Vehicle Trip", name).save()` without calling `check_permission()`?
   - A) Frappe checks permissions automatically before `frappe.get_doc()`
   - B) Any logged-in user can mutate the document regardless of Role Permissions unless `check_permission()` is called explicitly
   - C) MariaDB blocks the query
   - D) `save()` converts the record to a Draft

3. How do you grant one specific user read/write access to a single `Vehicle Trip` without granting them global Role access to all trips?
   - A) Modify `hooks.py`
   - B) Add a `DocShare` record via the Desk Share dialog or `frappe.share.add_docshare()`
   - C) Disable `if_owner`
   - D) Make the DocType Virtual

4. Where should Role Permission changes to core ERPNext DocTypes be made so they don't dirty upstream `apps/erpnext` files?
   - A) Edit `sales_invoice.json` manually
   - B) Use **Role Permission Manager**, which stores rules in `Custom DocPerm`
   - C) Edit `frappe/permissions.py`
   - D) Put `if user == ...` in JS

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
