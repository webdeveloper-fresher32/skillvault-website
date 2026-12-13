# Frappe Database API and Query Builder

> "Knowing when to hydrate a full `Document` (`frappe.get_doc`), when to run a fast RBAC-safe query (`frappe.get_list`), and when to write type-safe SQL joins with `frappe.qb` prevents N+1 performance collapses and SQL injection vulnerabilities."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Over-Hydration & SQL Injection

Suppose an accounting dashboard needs the sum of freight amounts for 10,000 `Vehicle Trip` rows:
- A junior developer loops over `[frappe.get_doc("Vehicle Trip", name) for name in names]`. Each `get_doc` triggers 3–5 SQL queries (header + child tables + metadata checks), spawning **40,000 SQL roundtrips** and timing out Gunicorn!
- Another developer builds raw SQL via Python f-strings (`f"SELECT * FROM ... WHERE driver = '{driver}'"`), exposing the site to critical SQL injection!

#### How Frappe Solves It

Frappe gives engineers a clean 4-tier query toolkit tailored to exact performance and security needs.

---

### Step 2: What Is It?

#### The 4 Tiers of Frappe Data Access

| API | Enforces RBAC Permissions? | Hydrates Full `Document` + Child Tables? | Best Use Case |
| :--- | :---: | :---: | :--- |
| **`frappe.get_doc()`** | Only on API save; **No** on read in Python unless `check_permission()` called | Yes (Header + Children) | Mutating documents (`insert`/`save`/`submit`) or running controller methods. |
| **`frappe.get_list()`** | **YES** (Roles + User Permissions + `permission_query_conditions`) | No (Dict rows) | User-facing APIs, Desk endpoints, portal pages where tenant/user permissions MUST apply. |
| **`frappe.get_all()`** | **NO** (System privilege) | No (Dict rows) | Background jobs, internal aggregations, cross-user validations in controllers. |
| **`frappe.qb` (PyPika)** | **NO** (Unless `frappe.qb.get_query` is used) | No (Raw tuples/dicts) | Complex JOINs, GROUP BY aggregations, subqueries, dialect-safe MariaDB + Postgres SQL. |

#### Single-Value Fast Shortcuts (`frappe.db`)
- `frappe.db.get_value(doctype, name_or_filters, fieldname)` — ultra-fast `SELECT field FROM tabDocType LIMIT 1` (no object overhead).
- `frappe.db.exists(doctype, name_or_filters)` — returns matching `name` or `None`.
- `frappe.db.count(doctype, filters)` — executes `SELECT COUNT(*)`.
- `frappe.db.set_value(doctype, name, field, val)` — direct SQL `UPDATE` (skips `validate`/`on_update` hooks—use carefully!).

---

### Step 3: Real-World Example

#### Eliminating N+1 Queries in a Fleet Profit Summary

Suppose we want total revenue and trip count per `Vehicle` for submitted trips in December 2026, including the Vehicle's registration number from `tabVehicle`.

With **`frappe.qb`** (Frappe Query Builder powered by PyPika):
```python
import frappe
from frappe.query_builder.functions import Count, Sum

def get_vehicle_revenue_summary(start_date: str, end_date: str):
    Trip = frappe.qb.DocType("Vehicle Trip")
    Vehicle = frappe.qb.DocType("Vehicle")

    query = (
        frappe.qb.from_(Trip)
        .inner_join(Vehicle)
        .on(Trip.vehicle == Vehicle.name)
        .select(
            Vehicle.name.as_("vehicle_id"),
            Vehicle.registration_no,
            Count(Trip.name).as_("trip_count"),
            Sum(Trip.freight_amount).as_("total_revenue"),
            Sum(Trip.total_expense).as_("total_expense"),
        )
        .where(
            (Trip.docstatus == 1)
            & (Trip.start_date >= start_date)
            & (Trip.start_date <= end_date)
        )
        .groupby(Vehicle.name, Vehicle.registration_no)
        .orderby(Sum(Trip.freight_amount), order=frappe.qb.desc)
    )

    return query.run(as_dict=True)
```

This generates **one** parameterized, dialect-portable SQL query with automatic identifier quoting (`tabVehicle Trip`), zero string interpolation, and sub-10ms execution!

---

### Step 4: How Does It Work?

#### `frappe.get_list` vs `frappe.get_all` Under the Hood

Inside `frappe/model/db_query.py`:
1. **`frappe.get_list("Vehicle Trip", ...)`** builds the SQL query **plus** injects `WHERE` clauses from:
   - Role Permission Manager (`if_owner` checks if the user only owns certain records).
   - User Permissions (`tabUser Permission` restricting user to specific `Company` or `Branch`).
   - App-level `permission_query_conditions` hooks in `hooks.py`.
2. **`frappe.get_all("Vehicle Trip", ...)`** skips all permission filters (`ignore_permissions=True` under the hood). **Never expose `frappe.get_all()` output directly from a `@frappe.whitelist()` API endpoint** unless you manually authorize every row—otherwise any logged-in user can read other departments' or tenants' records!

---

### Step 5: `frappe.get_list` Filters & Safe Raw SQL Examples

#### 1. Complex Filters with `frappe.get_list`
```python
trips = frappe.get_list(
    "Vehicle Trip",
    filters={
        "docstatus": 1,
        "freight_amount": [">", 10000],
        "start_date": ["between", ["2026-12-01", "2026-12-31"]],
        "status": ["in", ["Dispatched", "In Transit"]],
    },
    or_filters=[
        ["Vehicle Trip", "driver", "=", current_driver],
        ["Vehicle Trip", "co_driver", "=", current_driver],
    ],
    fields=["name", "vehicle", "freight_amount", "status"],
    order_by="start_date desc",
    limit_start=0,
    limit_page_length=50,
)
```

#### 2. Safe Parameterized `frappe.db.sql` (When Raw SQL Is Required)
If writing window functions or CTEs directly with `frappe.db.sql`, **always** use named (`%(param)s`) or positional (`%s`) bind parameters—never Python string formatting:

```python
# ✅ SAFE: Parameterized binding prevents SQL Injection
rows = frappe.db.sql(
    """
    SELECT name, freight_amount
    FROM `tabVehicle Trip`
    WHERE docstatus = 1
      AND company = %(company)s
      AND start_date >= %(start_date)s
    ORDER BY start_date DESC
    """,
    {"company": company, "start_date": start_date},
    as_dict=True,
)
```

---

### Step 6: How Is It Used in Production?

| Scenario | Security / Performance Mistake | Production Standard |
| :--- | :--- | :--- |
| **Whitelisted APIs** | Calling `frappe.get_all()` inside an HTTP endpoint bypasses RBAC and leaks confidential records across users. | Always use `frappe.get_list()` (or `frappe.has_permission()` checks) in user-facing APIs. |
| **Updating Records via `db.set_value`** | Using `frappe.db.set_value` on a `Sales Invoice` bypasses `validate()`, audit trail (`Version`), and `doc_events`! | Use `doc.save()` for business state updates; reserve `frappe.db.set_value` / `db_set` for lightweight internal flags (`sync_status`). |
| **PostgreSQL Compatibility** | Writing raw MySQL backticks `` `tabVehicle Trip` `` or `IFNULL()` in SQL breaks if a site runs PostgreSQL. | Use `frappe.qb` (PyPika compiles automatically to MariaDB OR PostgreSQL syntax!). |
| **Bulk Fetching in Loops** | Calling `frappe.db.get_value` inside a 1,000-item `for` loop creates 1,000 DB roundtrips. | Fetch all needed records upfront in 1 `frappe.get_all(..., filters={"name": ["in", ids]})` call and build a Python `dict` lookup map. |

---

### Step 7: Quick Revision

- Use **`frappe.get_list()`** whenever a human user requests data (enforces Roles, User Permissions, and `permission_query_conditions`).
- Use **`frappe.get_all()`** strictly for trusted server-side background/system logic.
- Use **`frappe.qb`** for type-safe JOINs, `GROUP BY`, aggregates, and MariaDB/PostgreSQL portability.
- If using **`frappe.db.sql`**, always pass arguments via the parameter dictionary/tuple—never f-strings or `%` string interpolation.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef api fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef check fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef safe fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Need(["Need Data from DB"]):::api --> Mutate{"Mutating or Running Hooks?"}:::check
    Mutate -- "Yes" --> GetDoc["frappe.get_doc() -> save()/submit()"]:::safe
    Mutate -- "No (Read Only)" --> Scope{"User-Facing API?"}:::check
    Scope -- "Yes" --> GetList["frappe.get_list() (RBAC + Row Filters Applied)"]:::safe
    Scope -- "No (Internal System Job)" --> Join{"Complex Joins / Aggregates?"}:::check
    Join -- "Yes" --> QB["frappe.qb Query Builder (Parameterized)"]:::safe
    Join -- "No" --> Shortcut["frappe.get_all() or frappe.db.get_value()"]:::safe
```

---

### Step 9: Quiz

1. What is the critical security difference between `frappe.get_list()` and `frappe.get_all()`?
   - A) `frappe.get_all()` returns JSON strings instead of Python lists
   - B) `frappe.get_list()` enforces Role Permissions, User Permissions, and `permission_query_conditions`; `frappe.get_all()` bypasses permission checks
   - C) `frappe.get_list()` only works on Single DocTypes
   - D) `frappe.get_all()` triggers `validate()` on every returned row

2. Why is `frappe.qb` preferred over `frappe.db.sql` for complex queries with JOINs and GROUP BY?
   - A) `frappe.qb` skips MariaDB completely and reads from JSON files
   - B) `frappe.qb` prevents SQL injection via automatic parameterization and generates dialect-compatible SQL for both MariaDB and PostgreSQL
   - C) `frappe.qb` bypasses `bench migrate`
   - D) `frappe.db.sql` cannot return dictionaries

3. Why should you prefer `doc.save()` over `frappe.db.set_value()` when changing an important business status field?
   - A) `frappe.db.set_value()` cannot write strings
   - B) `frappe.db.set_value()` executes a raw SQL `UPDATE` directly, bypassing controller `validate()`, `doc_events`, and `Version` audit logs
   - C) `frappe.db.set_value()` crashes on Draft records
   - D) `doc.save()` deletes old child rows automatically

4. How do you safely pass user-supplied variables into `frappe.db.sql`?
   - A) Python f-strings (`f"WHERE name = '{user_input}'"`)
   - B) Parameterized placeholders (`%(key)s` or `%s`) passed in the second argument dictionary/tuple
   - C) Concatenating with `+` after `.strip()`
   - D) Storing them in `site_config.json`

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
