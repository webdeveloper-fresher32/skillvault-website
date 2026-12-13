# User Permissions and Row-Level Security

> "Role Permissions control *which DocTypes* a user can access; User Permissions, `permission_query_conditions`, and `has_permission` hooks control *which specific rows* they are allowed to see or mutate."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Multi-Branch & Multi-Department Data Isolation

Suppose 5 Regional Managers all share the exact same Role (`Fleet Manager`) on `Vehicle Trip`:
- Manager North should **only** see Trips where `branch = "Delhi-North"`.
- Manager South should **only** see Trips where `branch = "Chennai-South"`.
- A Portal Customer logging into a single B2B site should **only** see Trips where `customer = <their_linked_customer>` OR `secondary_client = <their_linked_customer>`.

Role Permissions alone (`if_owner`) fall short whenever records are created by admins/dispatchers or involve complex multi-column ownership rules!

---

### Step 2: What Is It?

#### Frappe's Two Row-Level Security Mechanisms

| Mechanism | How It Works | Best For |
| :--- | :--- | :--- |
| **`User Permission` DocType** | Declarative mapping: *"User X is restricted to `Branch = Delhi-North`"*. Auto-filters any DocType having a `Link` field to `Branch`! | Standard `Company`, `Branch`, `Territory`, `Customer`, `Warehouse` isolation (zero code!). |
| **`permission_query_conditions` + `has_permission`** | Custom Python hooks in `hooks.py` generating dynamic SQL `WHERE` clauses (`get_list`) + boolean record checks (`get_doc` / Form View). | Complex dynamic rules (e.g., *"Show Trip if user is Driver OR Co-Driver OR assigned Branch Manager"*). |

---

### Step 3: Real-World Example

#### Custom Row-Level Security via `hooks.py` (Both Hooks Required!)

A critical rule in Frappe: **`permission_query_conditions` ONLY filters `frappe.get_list()` / List Views!** If a user types `/app/vehicle-trip/TRIP-0099` directly into the browser URL bar, Frappe invokes **`has_permission`**, *not* `permission_query_conditions`! Therefore, you must **always implement both together**.

1. Register both hooks in `apps/fleet_ops/fleet_ops/hooks.py`:
```python
permission_query_conditions = {
    "Vehicle Trip": "fleet_ops.permissions.trip_query_conditions",
}

has_permission = {
    "Vehicle Trip": "fleet_ops.permissions.has_trip_permission",
}
```

2. Implement matching logic in `apps/fleet_ops/fleet_ops/permissions.py`:
```python
import frappe

def trip_query_conditions(user: str) -> str:
    """Returns SQL WHERE clause appended automatically to `frappe.get_list('Vehicle Trip')`."""
    if not user:
        user = frappe.session.user

    # Admins and Fleet Managers see everything
    if user == "Administrator" or "Fleet Manager" in frappe.get_roles(user):
        return ""

    # Safely escape user input for raw SQL condition using frappe.db.escape!
    driver_name = frappe.db.get_value("Driver", {"user_id": user}, "name")
    if not driver_name:
        return "1=0"  # Deny all rows if user is not linked to any Driver profile

    escaped_driver = frappe.db.escape(driver_name)
    return (
        f"(`tabVehicle Trip`.driver = {escaped_driver} "
        f"OR `tabVehicle Trip`.co_driver = {escaped_driver})"
    )


def has_trip_permission(doc, ptype: str = "read", user: str | None = None) -> bool:
    """Enforced on direct Document opens, Form Saves, Submits, and API PUT/DELETE."""
    if not user:
        user = frappe.session.user

    if user == "Administrator" or "Fleet Manager" in frappe.get_roles(user):
        return True

    driver_name = frappe.db.get_value("Driver", {"user_id": user}, "name")
    if not driver_name:
        return False

    # Drivers can only read trips where they are assigned; they cannot cancel/delete!
    if ptype in ("read", "print"):
        return doc.driver == driver_name or doc.co_driver == driver_name

    return False
```

---

### Step 4: How Does It Work?

#### How `User Permission` Works Declaratively

Suppose you create a `User Permission` record:
- **User:** `rahul@bnslogistics.io`
- **Allow:** `Branch`
- **For Value:** `Hyderabad-HQ`
- **Apply To All DocTypes:** Checked

Now, whenever Rahul opens **any** DocType containing a `Link` field pointing to `Branch` (`Vehicle Trip`, `Driver`, `Fuel Expense`, `Sales Invoice`):
1. `frappe.get_list()` automatically injects `` `tabVehicle Trip`.branch = 'Hyderabad-HQ' ``.
2. Link dropdowns automatically show only `Hyderabad-HQ`.
3. Trying to create a Trip for `Mumbai-West` raises `PermissionError` automatically!
4. You can also check `"ignore_user_permissions": 1` on specific fields (like `transfer_to_branch`) where cross-branch reference is intentionally allowed.

---

### Step 5: Escaping & Returning Semantics in Permission Hooks

- **`permission_query_conditions` return values:**
  - `""` or `None` $\rightarrow$ No extra restriction added (user sees all Role-permitted rows).
  - `"1=0"` $\rightarrow$ User sees **zero** rows.
  - Always qualify table names (`` `tabVehicle Trip`.field ``) because `frappe.get_list` may `JOIN` Child Tables in the same query, causing `"Column 'status' in where clause is ambiguous"` if unqualified!
  - **Always** wrap interpolated strings with **`frappe.db.escape(val)`**!
- **`has_permission` return values:**
  - Returning `False` immediately denies access (overrides Role Permission!).
  - Returning `None` or `True` allows standard Role evaluation to proceed.

---

### Step 6: How Is It Used in Production?

| Scenario | Vulnerability / Bug | Production Standard |
| :--- | :--- | :--- |
| **Implementing Only `permission_query_conditions`** | Hidden records disappear from List View, **but** any user guessing `/app/vehicle-trip/TRIP-0042` or `GET /api/resource/Vehicle Trip/TRIP-0042` still reads it! | Always pair `permission_query_conditions` with a matching `has_permission` hook. |
| **Unqualified Column Names in `WHERE`** | Writing `"status = 'Active'"` crashes when a user filters by a Child Table column (`JOIN` creates ambiguous `status`). | Always prefix columns with table name: `` "`tabVehicle Trip`.status = 'Active'" ``. |
| **Missing `frappe.db.escape()`** | Interpolating unescaped email/name strings directly into the SQL condition string introduces SQL injection. | Always wrap dynamic values with `frappe.db.escape(val)`. |
| **Allowing `has_permission` Return `True` Blindly** | Returning `True` even on `delete` or `cancel` overrides Role restrictions if not checking `ptype`! | Explicitly inspect `ptype` (`read`, `write`, `submit`, `cancel`, `delete`) inside `has_permission` hooks. |

---

### Step 7: Quick Revision

- Use **`User Permission`** records for clean zero-code isolation by `Company`, `Branch`, `Customer`, or `Territory`.
- Implement **`permission_query_conditions`** (for List Views / `frappe.get_list()`) **together with `has_permission`** (for direct `GET /api/resource/<DocType>/<name>` and Form opens).
- Always table-qualify column names (`` `tabDocType`.col ``) and sanitize interpolated values with **`frappe.db.escape()`**.
- Explicitly inspect `ptype` inside `has_permission` hooks so read-only access doesn't accidentally permit `delete` or `cancel`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef req fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef sql fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef gate fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;

    ListReq(["GET /api/resource/Vehicle Trip (List)"]):::req --> PQC["permission_query_conditions + User Permissions"]:::gate
    PQC --> SQL["Appends AND (`tabVehicle Trip`.driver = ...) to SQL WHERE"]:::sql

    DocReq(["GET /api/resource/Vehicle Trip/TRIP-01"]):::req --> HP["has_permission(doc, ptype, user)"]:::gate
    HP -- "False" --> E403(["403 Forbidden"]):::gate
    HP -- "True / None" --> ReturnDoc(["Return Filtered Document"]):::sql
```

---

### Step 9: Quiz

1. Why is implementing `permission_query_conditions` without `has_permission` a security vulnerability?
   - A) `permission_query_conditions` slows down Redis
   - B) `permission_query_conditions` only filters list queries (`get_list`); users can still fetch specific documents directly via `/api/resource/<DocType>/<name>` unless `has_permission` also blocks it
   - C) `permission_query_conditions` only works for `Administrator`
   - D) `has_permission` creates SQL indexes

2. Why must column names inside `permission_query_conditions` always be table-qualified (e.g., `` `tabVehicle Trip`.driver ``)?
   - A) To avoid SQL `ambiguous column` errors when List View queries JOIN Child Tables containing columns with the same name
   - B) MariaDB rejects unqualified columns
   - C) To enable full-text search
   - D) To make the query run on PostgreSQL only

3. Which built-in Frappe DocType restricts a user to only seeing records linked to a specific `Branch`, `Company`, or `Customer` without writing Python code?
   - A) `DocShare`
   - B) `User Permission`
   - C) `Property Setter`
   - D) `Role Profile`

4. What does `permission_query_conditions` return when a specific non-admin user should be denied **all** rows?
   - A) `"ALL"`
   - B) `False`
   - C) `"1=0"`
   - D) `""`

*Submit your answers (e.g. 1-B, 2-A, 3-B, 4-C) to verify your score!*
