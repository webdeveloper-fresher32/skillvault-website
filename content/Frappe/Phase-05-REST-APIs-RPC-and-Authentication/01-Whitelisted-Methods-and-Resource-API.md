# Whitelisted Methods and Resource API

> "Every DocType automatically exposes a RESTful CRUD API under `/api/resource/<DocType>`, while custom domain operations live under `@frappe.whitelist()` RPC endpoints at `/api/method/<dotted.path>`."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Exposing Business Operations Safely to External Clients

Suppose you have:
- A mobile driver app needing to fetch today's assigned `Vehicle Trip` list and log a GPS check-in.
- An external e-commerce checkout service needing to compute shipping rates and submit an order atomically.

Raw CRUD endpoints (`/api/resource`) work great for simple reads/writes, while multi-step transactional workflows require dedicated server-side RPC endpoints (`@frappe.whitelist()`).

---

### Step 2: What Is It?

#### Frappe's Two Native API Surfaces

| API Surface | URL Pattern | HTTP Verbs | Best For |
| :--- | :--- | :--- | :--- |
| **Resource API** | `/api/resource/<DocType>` & `/api/resource/<DocType>/<name>` | `GET`, `POST`, `PUT`, `DELETE` | Standard DocType CRUD, filtered list queries, mobile sync. |
| **RPC Method API** | `/api/method/<app.module.func>` | `GET` (reads), `POST` (mutations) | Custom domain operations, aggregations, atomic multi-DocType transactions. |

#### Resource API Query Parameters
`GET /api/resource/Vehicle Trip?fields=["name","vehicle","status","freight_amount"]&filters=[["docstatus","=",1],["status","=","In Transit"]]&order_by=modified desc&limit_start=0&limit_page_length=20`

---

### Step 3: Real-World Example

#### 1. Writing a Hardened `@frappe.whitelist()` RPC Endpoint

In Frappe v15+, **type annotations on whitelisted functions are automatically validated at runtime!** You can also pass `methods=["POST"]` to reject accidental `GET` mutations:

```python
# apps/fleet_ops/fleet_ops/api.py
import frappe
from frappe import _
from frappe.utils import flt

@frappe.whitelist(methods=["POST"])
def record_trip_odometer(trip_name: str, reading_km: float, notes: str | None = None) -> dict:
    """
    Validates permissions, updates trip odometer atomically, and returns updated summary.
    Endpoint: POST /api/method/fleet_ops.api.record_trip_odometer
    """
    # 1. Explicit RBAC check before loading/mutating!
    if not frappe.has_permission("Vehicle Trip", "write", doc=trip_name):
        frappe.throw(_("Not permitted to update Trip {0}").format(trip_name), frappe.PermissionError)

    doc = frappe.get_doc("Vehicle Trip", trip_name)
    reading = flt(reading_km)

    if reading < flt(doc.start_odometer):
        frappe.throw(_("Odometer reading cannot be lower than start odometer."))

    doc.end_odometer = reading
    if notes:
        doc.add_comment("Comment", text=notes)

    doc.save()

    return {
        "trip": doc.name,
        "distance_km": reading - flt(doc.start_odometer),
        "status": doc.status,
    }
```

#### 2. Calling the Resource API from `curl` / Frontend
```bash
# Fetch filtered Vehicle Trips using Token Auth
curl -G "https://fleet.example.com/api/resource/Vehicle%20Trip" \
  -H "Authorization: token <api_key>:<api_secret>" \
  --data-urlencode 'fields=["name","vehicle","driver","status"]' \
  --data-urlencode 'filters=[["Vehicle Trip","status","=","Dispatched"]]' \
  --data-urlencode 'limit_page_length=25'
```

---

### Step 4: How Does It Work?

#### Request Dispatch & Security Enforcement

1. **Whitelist Guard:** Python functions *cannot* be called via `/api/method/...` unless explicitly decorated with `@frappe.whitelist()`. Attempting to invoke an undecorated function returns `403 PermissionError`.
2. **Authentication Gate:** By default, `@frappe.whitelist()` requires an authenticated session or API token (`frappe.session.user != "Guest"`). Only passing **`allow_guest=True`** opens an endpoint to unauthenticated internet traffic!
3. **Permission Inheritance in Resource API:** Every `GET /api/resource/<DocType>` automatically invokes `frappe.get_list()`, enforcing Role Permissions, `if_owner`, User Permissions, and `permission_query_conditions`.
4. **Input Validation (`frappe.form_dict` vs Function Params):** Frappe parses JSON bodies and query strings into `frappe.form_dict` and binds matching keys directly to your function signature, enforcing Python type hints (`int`, `float`, `str`, `dict`, `list`) in v15+.

---

### Step 5: Public Guest Endpoint Pattern (`allow_guest=True`)

When exposing a public endpoint (e.g., shipment tracking lookup by tracking token), **never** trust user-supplied DocType names or bypass permissions broadly:

```python
@frappe.whitelist(allow_guest=True, methods=["GET"])
def track_shipment(tracking_token: str):
    """Public read-only shipment tracker returning strictly sanitized fields."""
    if not tracking_token or len(tracking_token) < 12:
        frappe.throw(_("Invalid tracking token"), frappe.ValidationError)

    # Use get_all ONLY because we filter strictly by unguessable tracking_token
    # and project ONLY non-sensitive public fields!
    trip = frappe.db.get_value(
        "Vehicle Trip",
        {"public_tracking_token": tracking_token, "docstatus": 1},
        ["status", "estimated_arrival", "current_city"],
        as_dict=True,
    )
    if not trip:
        frappe.throw(_("Shipment not found"), frappe.DoesNotExistError)

    return trip
```

---

### Step 6: How Is It Used in Production?

| Risk / Scenario | Vulnerability / Pitfall | Production Standard |
| :--- | :--- | :--- |
| **Overusing `allow_guest=True`** | Putting `allow_guest=True` on endpoints calling `frappe.get_all()` exposes your entire database publicly! | Restrict `allow_guest=True` strictly to login, webhooks (verified by HMAC), or public lookups returning whitelisted non-PII fields. |
| **Calling `GET` for State Changes** | Allowing `GET /api/method/approve_invoice` triggers unintended mutations via email link scanners or browser prefetchers. | Always specify `@frappe.whitelist(methods=["POST"])` on every mutating RPC endpoint. |
| **Field Enumeration in `/api/resource`** | Default `/api/resource/<DocType>` returns only `["name"]` unless `fields=[...]` is provided. | Explicitly pass required `fields` arrays to minimize SQL I/O and JSON payload size; never query `fields=["*"]` in high-traffic mobile APIs. |
| **Ignoring `frappe.has_permission` inside RPCs** | Using `frappe.db.set_value` or `frappe.get_all` inside `@frappe.whitelist()` skips RBAC checks unless you verify `frappe.has_permission()`. | Always call `frappe.has_permission(doctype, ptype, doc=name, throw=True)` inside custom RPC handlers! |

---

### Step 7: Quick Revision

- **`/api/resource/<DocType>`** provides automatic RBAC-enforced CRUD (`GET`, `POST`, `PUT`, `DELETE`).
- **`/api/method/<path>`** invokes Python functions decorated with `@frappe.whitelist()`.
- Specify **`methods=["POST"]`** on state-changing RPC functions and use Python type hints for automatic parameter validation.
- Protect `allow_guest=True` endpoints aggressively—never expose `frappe.get_all()` without strict projections and authorization tokens.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef req fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef gate fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ok fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef err fill:#7f1d1d,stroke:#f87171,stroke-width:1.5px,color:#fff;

    Req(["HTTP Request: /api/method/... or /api/resource/..."]):::req --> Auth{"Valid Session, Token, or OAuth2?"}:::gate
    Auth -- "No (Guest)" --> CheckGuest{"allow_guest=True?"}:::gate
    CheckGuest -- "No" --> E403["403 Forbidden"]:::err
    CheckGuest -- "Yes" --> Exec["Execute Controller / Whitelisted Func"]:::ok
    Auth -- "Yes" --> MethodCheck{"Decorator + HTTP Verb Allowed?"}:::gate
    MethodCheck -- "No" --> E405["403 / 405 Rejected"]:::err
    MethodCheck -- "Yes" --> RBAC["Enforce RBAC (get_list / has_permission)"]:::ok
    RBAC --> Exec
```

---

### Step 9: Quiz

1. What HTTP status / error occurs if a client attempts to call a Python function under `/api/method/...` that lacks the `@frappe.whitelist()` decorator?
   - A) `200 OK`
   - B) `403 PermissionError`
   - C) `500 SyntaxError`
   - D) Automatic redirect to `/login`

2. How do you restrict a `@frappe.whitelist()` endpoint so it only accepts HTTP `POST` requests (blocking accidental `GET` invocations)?
   - A) `@frappe.whitelist(methods=["POST"])`
   - B) `@frappe.post_only`
   - C) Put `"method": "POST"` in `hooks.py`
   - D) Use `allow_guest=False`

3. By default, which fields does `GET /api/resource/Customer` return if no `fields` query parameter is passed?
   - A) All 50+ columns including child tables
   - B) Only `[{"name": "..."}]`
   - C) Only `creation` and `owner`
   - D) An empty array

4. Inside a `@frappe.whitelist()` function that reads data using `frappe.db.get_value`, what must you verify explicitly to prevent privilege escalation?
   - A) That `developer_mode` is `1`
   - B) `frappe.has_permission(doctype, "read", doc=name, throw=True)`
   - C) That the client sent a `User-Agent` header
   - D) That `frappe.db.commit()` runs first

*Submit your answers (e.g. 1-B, 2-A, 3-B, 4-B) to verify your score!*
