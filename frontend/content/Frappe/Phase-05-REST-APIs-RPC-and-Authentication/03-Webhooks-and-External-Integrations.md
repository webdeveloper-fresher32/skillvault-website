# Webhooks and External Integrations

> "Webhooks turn Frappe from a passive database into an event-driven hub: verify inbound webhooks with constant-time HMAC-SHA256 signatures and dispatch outbound webhooks reliably with retry logging."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Forged Payloads & Silent Integration Failures

In enterprise integrations:
1. **Inbound Webhooks** (e.g., Razorpay/Stripe notifying Frappe `"payment.captured"`, or a GPS tracker sending geofence alerts): Because external webhooks hit a public `allow_guest=True` URL, **anyone on the internet** could forge a `POST` request claiming `"Order Paid"` unless you verify the cryptographic HMAC signature over the raw request body!
2. **Outbound Webhooks** (Frappe notifying a warehouse ERP or Slack when a `Vehicle Trip` is submitted): If the receiver is down for 5 seconds, firing HTTP requests synchronously inside `on_submit()` blocks users and drops events on failure.

---

### Step 2: What Is It?

#### Outbound vs Inbound Webhooks in Frappe

| Direction | Frappe Mechanism | Delivery Guarantees & Security |
| :--- | :--- | :--- |
| **Outbound (Frappe $\rightarrow$ External)** | Built-in **`Webhook`** DocType | Triggers on DocType events (`on_submit`, `on_update`), executes asynchronously in RQ worker (`frappe.enqueue`), signs payload with `webhook_secret` (`X-Frappe-Webhook-Signature`), logs attempts in `Webhook Request Log`. |
| **Inbound (External $\rightarrow$ Frappe)** | `@frappe.whitelist(allow_guest=True, methods=["POST"])` | Reads raw bytes via `frappe.request.get_data()`, validates HMAC-SHA256 using `hmac.compare_digest()`, logs & processes idempotently. |

---

### Step 3: Real-World Example

#### Hardened Inbound Payment Webhook Receiver

Never verify an HMAC signature against `frappe.form_dict` (parsed/re-serialized JSON changes key order and whitespace!). **Always hash the exact raw HTTP body bytes** via `frappe.request.get_data()`:

```python
# apps/fleet_ops/fleet_ops/webhooks/payment.py
import hashlib
import hmac
import json
import frappe
from frappe import _

@frappe.whitelist(allow_guest=True, methods=["POST"])
def handle_payment_gateway():
    """
    Receives payment webhook, verifies HMAC-SHA256 signature over raw bytes,
    enforces idempotency, and enqueues ledger processing.
    """
    raw_body: bytes = frappe.request.get_data()
    received_sig: str = frappe.get_request_header("X-Razorpay-Signature") or ""

    webhook_secret = frappe.db.get_single_value("Fleet Settings", "webhook_secret", cache=True)
    # Decrypt if stored in a Password field:
    # from frappe.utils.password import get_decrypted_password
    # webhook_secret = get_decrypted_password("Fleet Settings", "Fleet Settings", "webhook_secret")

    if not webhook_secret:
        frappe.throw(_("Webhook secret not configured"), frappe.ValidationError)

    expected_sig = hmac.new(
        webhook_secret.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()

    # Constant-time comparison defeats timing attacks
    if not hmac.compare_digest(expected_sig, received_sig):
        frappe.local.response["http_status_code"] = 401
        return {"status": "unauthorized", "error": "Invalid signature"}

    payload = json.loads(raw_body.decode("utf-8"))
    event_id = payload.get("event_id")

    # Idempotency guard: prevent duplicate ledger postings if gateway retries
    if frappe.db.exists("Webhook Event Log", {"event_id": event_id}):
        return {"status": "already_processed"}

    log_doc = frappe.get_doc({
        "doctype": "Webhook Event Log",
        "event_id": event_id,
        "event_type": payload.get("event"),
        "payload_json": raw_body.decode("utf-8"),
        "status": "Queued",
    }).insert(ignore_permissions=True)

    # Enqueue heavy processing AFTER this transaction commits
    frappe.enqueue(
        "fleet_ops.webhooks.payment.process_payment_event",
        queue="default",
        log_name=log_doc.name,
        enqueue_after_commit=True,
    )

    return {"status": "accepted", "log": log_doc.name}
```

---

### Step 4: How Does It Work?

#### Outbound `Webhook` Configuration & `enqueue_after_commit`

When you create a **`Webhook`** record via Desk UI (and export it cleanly via `fixtures` if desired):
- **Webhook DocType:** `Vehicle Trip`
- **Doc Events:** `on_submit`
- **Condition (Python expression evaluated safely):** `doc.freight_amount > 0`
- **Webhook Headers:** `Content-Type: application/json`
- **Webhook Security:** Enable `enable_security` and store `webhook_secret`. Frappe automatically attaches `X-Frappe-Webhook-Signature` (HMAC-SHA256 Base64 digest of the JSON body).
- **JSON Request Structure (Jinja2 template):**
```json
{
  "event": "trip_submitted",
  "trip_id": "{{ doc.name }}",
  "vehicle": "{{ doc.vehicle }}",
  "freight_amount": {{ doc.freight_amount }}
}
```

Frappe enqueues outbound delivery automatically on the `default` RQ queue *after* the database commit succeeds—meaning rolled-back failed transactions never send false webhooks!

---

### Step 5: Making Reliable Outbound Calls with `frappe.integrations`

For custom Python integrations outside the `Webhook` DocType, use `requests.Session` with explicit **connect + read timeouts** inside an RQ background worker (`frappe.enqueue`), and store outbound attempts in **`Integration Request`** (a core Frappe DocType designed specifically for API audit logs & retries!):

```python
import frappe
import requests
from frappe.integrations.utils import create_request_log

def push_trip_to_government_eway_api(trip_name: str):
    doc = frappe.get_doc("Vehicle Trip", trip_name)
    payload = {"trip": doc.name, "vehicle": doc.vehicle}

    integration_req = create_request_log(
        data=payload,
        service_name="EWayBill Gateway",
        reference_doctype="Vehicle Trip",
        reference_docname=trip_name,
    )

    try:
        resp = requests.post("https://eway.example.gov/v1/trips", json=payload, timeout=(5, 15))
        resp.raise_for_status()
        integration_req.db_set({"status": "Completed", "output": resp.text})
    except Exception as exc:
        integration_req.db_set({"status": "Failed", "error": frappe.get_traceback()})
        raise
```

---

### Step 6: How Is It Used in Production?

| Scenario | Production Pitfall | Engineering Standard |
| :--- | :--- | :--- |
| **Hashing `frappe.form_dict` for HMAC** | Re-serializing parsed Python dicts alters whitespace/key order, failing valid HMAC signatures! | Always hash `frappe.request.get_data()` raw bytes before JSON parsing. |
| **Using `==` on Signatures** | String equality (`expected == received`) leaks timing side-channels. | Always use `hmac.compare_digest(expected, received)`. |
| **Synchronous Processing in Inbound Webhook** | Running heavy PDF/SQL work inline inside the webhook endpoint causes gateway timeouts (3–5s) and triggers 10x duplicate retries! | Verify HMAC $\rightarrow$ persist idempotent `Webhook Event Log` $\rightarrow$ `frappe.enqueue(..., enqueue_after_commit=True)` $\rightarrow$ return `200 OK` in <50ms. |
| **Missing `timeout=` in Outbound Requests** | Calling `requests.post(url)` without `timeout` hangs RQ background worker processes indefinitely if an external server stalls. | Always pass `timeout=(connect_secs, read_secs)` (e.g., `timeout=(5, 15)`). |

---

### Step 7: Quick Revision

- Verify inbound webhooks by computing HMAC-SHA256 over **`frappe.request.get_data()`** raw bytes and comparing with **`hmac.compare_digest()`**.
- Enforce **idempotency** using a unique `event_id` logged before enqueueing heavy work with `enqueue_after_commit=True`.
- Use Frappe's built-in **`Webhook`** DocType (with `enable_security`) for standard outbound DocType events, and **`Integration Request`** logs for custom outbound API wrappers.
- Never make blocking outbound HTTP calls inside synchronous `on_submit` handlers or without explicit request `timeout`s.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef ext fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef sec fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ok fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Partner(["Payment Gateway POST Webhook"]):::ext --> Raw["Read frappe.request.get_data() Raw Bytes"]:::sec
    Raw --> HMAC{"hmac.compare_digest(HMAC, Header)"}:::sec
    HMAC -- "Mismatch" --> R401(["Return HTTP 401"]):::sec
    HMAC -- "Valid" --> Idem{"event_id Already Logged?"}:::sec
    Idem -- "Yes" --> R200(["Return 200 (Idempotent No-Op)"]):::ok
    Idem -- "No" --> Insert["Insert Webhook Event Log + enqueue_after_commit"]:::ok
    Insert --> Worker["RQ Worker Processes Payment & Submits Ledger"]:::ok
```

---

### Step 9: Quiz

1. Why must HMAC signature verification use `frappe.request.get_data()` instead of `json.dumps(frappe.form_dict)`?
   - A) `frappe.form_dict` is encrypted
   - B) Re-serializing parsed JSON alters key ordering, escaping, and whitespace, causing the computed HMAC digest not to match the sender's raw-body signature
   - C) `frappe.form_dict` is only populated for `GET` requests
   - D) `get_data()` automatically decrypts passwords

2. Which Python standard-library function prevents timing side-channel attacks when comparing HMAC signatures?
   - A) `hashlib.equals()`
   - B) `hmac.compare_digest()`
   - C) `frappe.utils.cstr()`
   - D) `==`

3. Why should an inbound webhook handler persist an event log and use `frappe.enqueue(..., enqueue_after_commit=True)` instead of doing heavy accounting work inline?
   - A) Payment gateways time out after 3–10 seconds and retry repeatedly; returning `200 OK` immediately after durable queueing eliminates timeouts and duplicate work
   - B) `frappe.get_doc` cannot run inside `@frappe.whitelist()`
   - C) MariaDB forbids `INSERT` inside webhook routes
   - D) Redis RQ deletes logs automatically

4. What core Frappe DocType provides standardized audit logging (`data`, `status`, `output`, `error`) for custom outbound API requests?
   - A) `Webhook Event`
   - B) `Integration Request`
   - C) `Scheduled Job Log`
   - D) `Activity Log`

*Submit your answers (e.g. 1-B, 2-B, 3-A, 4-B) to verify your score!*
