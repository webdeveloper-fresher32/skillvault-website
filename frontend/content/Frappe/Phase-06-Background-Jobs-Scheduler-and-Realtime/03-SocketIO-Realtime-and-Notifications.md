# Socket.IO Realtime and Notifications

> "Close the feedback loop on background jobs: stream live percentage progress bars, push toast alerts, and refresh Desk forms automatically via Frappe's Redis-to-Socket.IO event bus."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Background Jobs Are Invisible to Users

Once you offload a 30-second batch invoice generation or GPS sync to `frappe.enqueue()`, the browser's HTTP request completes immediately—leaving the user staring at a static screen wondering: *"Did my export finish? Do I need to keep hitting F5 refresh?"*

#### How Frappe Solves It

Frappe runs a lightweight **Node.js Socket.IO server** (`socketio` process, default port `9000`) bridged to Python Gunicorn & RQ workers via **Redis Pub/Sub**. Any Python function can call `frappe.publish_realtime()` or `frappe.publish_progress()` to push live WebSocket events straight to specific users, roles, or open DocType rooms!

---

### Step 2: What Is It?

#### Realtime Targeting Scopes (`frappe.publish_realtime`)

| Argument | Target Audience | Example Use Case |
| :--- | :--- | :--- |
| **`user="john@acme.io"`** | All active browser tabs of one specific user | `"Your CSV export is ready to download"` |
| **`doctype="Vehicle Trip", docname="TRIP-0042"`** | Only users currently viewing that exact form | Refreshing `frm.reload_doc()` automatically when background status updates |
| **`room="all"`** *(or omitted `user`)* | Every connected Desk user on that site | Global operational alerts or dispatch board live updates |
| **`after_commit=True`** | Delays Redis Pub/Sub publish until SQL `COMMIT` succeeds | Guarantees client UI never fetches stale pre-commit DB state! |

---

### Step 3: Real-World Example

#### 1. Python Worker Publishing Live Progress & Completion Event

```python
# apps/fleet_ops/fleet_ops/tasks/billing.py
import frappe
from frappe import _

def bulk_generate_trip_invoices(trip_names: list[str], requested_by: str):
    total = len(trip_names)
    created_invoices = []

    for idx, trip_name in enumerate(trip_names, start=1):
        # 1. Stream native Frappe Desk progress bar modal directly to the triggering user!
        frappe.publish_progress(
            percent=int((idx / total) * 100),
            title=_("Generating Trip Invoices"),
            description=_("Processing {0} ({1}/{2})...").format(trip_name, idx, total),
        )

        inv_name = create_invoice_for_trip(trip_name)
        created_invoices.append(inv_name)

    # 2. Push final structured event to user's open browser tabs
    frappe.publish_realtime(
        event="fleet_bulk_invoicing_complete",
        message={
            "count": len(created_invoices),
            "invoices": created_invoices,
        },
        user=requested_by,
        after_commit=True,
    )
```

#### 2. Listening on the Client (`frappe.realtime.on`)

Inside `public/js/fleet_ops.bundle.js` or a Form/Page script:
```javascript
frappe.realtime.on("fleet_bulk_invoicing_complete", (data) => {
    frappe.show_alert({
        message: __("Generated {0} Sales Invoices successfully!", [data.count]),
        indicator: "green"
    }, 8);

    // Automatically reload active list view if user is currently on Vehicle Trip list
    if (cur_list && cur_list.doctype === "Vehicle Trip") {
        cur_list.refresh();
    }
});
```

---

### Step 4: How Does It Work?

#### Python $\rightarrow$ Redis $\rightarrow$ Node.js Socket.IO Bridge

1. **Client Handshake:** When Desk loads in Chrome, Socket.IO connects to `/socket.io` (proxied by Nginx to Node port `9000`), authenticates via the user's `sid` session cookie against Frappe, and joins site-scoped rooms (`<site>:user:<email>`, `<site>:doctype:<dt>/<name>`).
2. **Backend Emit:** Python Gunicorn/RQ executes `frappe.publish_realtime(...)`, serializing `{ event, message, room, namespace }` to Redis Pub/Sub channel `events` on `redis_queue` (or `redis_socketio`).
3. **Broadcast:** The Node.js Socket.IO listener subscribes to Redis Pub/Sub, strips internal routing headers, and emits the event immediately over the open WebSocket connection to matching client sockets.

---

### Step 5: Built-In `Notification` DocType & Email Queue

For standard alerts ("Notify Fleet Manager via Bell Icon + Email + Slack when a `Vehicle Trip` freight exceeds ₹1,00,000"), you often need **zero code**:
- Configure a **`Notification`** record in Desk (exportable via `fixtures`):
  - **Document Type:** `Vehicle Trip`
  - **Send Alert On:** `Submit`
  - **Condition:** `doc.freight_amount > 100000`
  - **Channel:** `System Notification` (Bell Icon), `Email`, or `Slack`.
- Outgoing emails enter **`Email Queue`** (`status: Not Sent`) and flush reliably via `flush` RQ workers—never blocking HTTP requests!

---

### Step 6: How Is It Used in Production?

| Scenario | Failure Mode | Production Best Practice |
| :--- | :--- | :--- |
| **Nginx Missing WebSocket Upgrade Headers** | Socket.IO falls back to slow HTTP long-polling or throws `400 Bad Request` in browser DevTools. | Ensure Nginx `/socket.io` location includes `proxy_http_version 1.1;`, `Upgrade $http_upgrade;`, and `Connection "upgrade";` (auto-generated by `bench setup nginx`). |
| **Missing `after_commit=True`** | Client receives `realtime` event and immediately calls `frm.reload_doc()`, reading *old* pre-commit DB values! | Always pass `after_commit=True` to `frappe.publish_realtime` when triggered inside a DB transaction. |
| **Publishing Sensitive Data to Global Room** | Calling `frappe.publish_realtime("my_event", secret_data)` without specifying `user=` broadcasts to *every logged-in user* on the site! | Always scope sensitive events explicitly with `user=...` or verify permissions on the document room (`doctype=..., docname=...`). |
| **Memory Leak in `frappe.realtime.on`** | Registering `frappe.realtime.on()` repeatedly inside `refresh(frm)` stacks duplicate event listeners on every save! | Register global listeners once on app boot, or call `frappe.realtime.off("event")` before re-binding inside Desk Page components. |

---

### Step 7: Quick Revision

- Use **`frappe.publish_progress(percent, title, description)`** to render live modal progress bars from RQ background workers.
- Use **`frappe.publish_realtime(event, message, user=..., after_commit=True)`** to notify specific users or open document viewers cleanly after commit.
- Communication bridges Python workers $\rightarrow$ Redis Pub/Sub $\rightarrow$ Node.js Socket.IO $\rightarrow$ Browser WebSockets.
- Never omit `user=` when broadcasting sensitive events, and always register `frappe.realtime.on()` outside `refresh(frm)` (or unregister first) to prevent duplicate listeners.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef py fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef bus fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ui fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;

    Worker["RQ Worker (frappe.publish_realtime)"]:::py --> Redis["Redis Pub/Sub Channel"]:::bus
    Redis --> Node["Node.js Socket.IO Server (:9000)"]:::bus
    Node --> Nginx["Nginx WebSocket Proxy (/socket.io)"]:::ui
    Nginx --> Browser["Desk UI (frappe.realtime.on / Progress Bar)"]:::ui
```

---

### Step 9: Quiz

1. How does a Python RQ worker send a real-time event to a browser connected to the Node.js Socket.IO server?
   - A) By opening a direct TCP connection to Chrome
   - B) By publishing the event payload to Redis Pub/Sub, which the Node.js Socket.IO process subscribes to and pushes over WebSockets
   - C) By writing rows to `tabSingles`
   - D) By restarting Gunicorn

2. What security issue occurs if you call `frappe.publish_realtime("invoice_paid", payload)` without passing `user=` or `doctype`/`docname`?
   - A) Frappe throws a `TypeError`
   - B) The payload is broadcast to the site-wide room (`all`), exposing it to every connected user on that site
   - C) Redis drops the message
   - D) The message is emailed instead

3. Why should `frappe.realtime.on("my_event", handler)` NOT be called unconditionally inside a form's `refresh(frm)` hook?
   - A) `refresh(frm)` runs on every save/reload, stacking duplicate listeners that fire multiple alerts per event
   - B) `frappe.realtime` is undefined inside `refresh`
   - C) It disables CSRF tokens
   - D) It reloads the browser tab infinitely

4. Which helper renders Frappe Desk's built-in animated progress bar modal directly from a background worker?
   - A) `frappe.msgprint_progress()`
   - B) `frappe.publish_progress(percent, title, description)`
   - C) `frappe.enqueue_progress()`
   - D) `frappe.show_alert()`

*Submit your answers (e.g. 1-B, 2-B, 3-A, 4-B) to verify your score!*
