# Redis Queues and `frappe.enqueue`

> "Never run PDF rendering, bulk invoicing, or external API syncs inside a synchronous Gunicorn HTTP worker. Offload them with `frappe.enqueue(..., enqueue_after_commit=True)` so requests return in 30ms and workers never read uncommitted ghosts."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Gunicorn Worker Exhaustion & Race Conditions

1. **Worker Saturation:** If a Gunicorn deployment has 4 workers and 4 users click "Export 1,000 Invoices to PDF" (taking 25s each), the entire application freezes for everyone else with `504 Gateway Timeout`.
2. **The Transaction Race Condition:** Suppose `on_submit()` calls `frappe.enqueue("send_invoice_email", invoice=self.name)` **without** `enqueue_after_commit=True`. The RQ background worker often picks up the job **before** Gunicorn finishes committing the SQL transaction! Result: the worker throws `DoesNotExistError: Sales Invoice INV-001 not found`, or reads stale uncommitted totals!

---

### Step 2: What Is It?

#### Frappe's 3-Tier RQ Queue Architecture

Frappe uses **Python RQ (Redis Queue)** backed by `redis_queue` with three distinct priority/timeout queues:

| Queue Name | Default Timeout | Worker Purpose | Example Workloads |
| :--- | :---: | :--- | :--- |
| **`short`** | **300s** (5 min) | Latency-sensitive quick async tasks | Sending transactional emails, push alerts, small webhook dispatches |
| **`default`** | **300s** (5 min) | General business background tasks | Single PDF generation, API sync, document ledger updates |
| **`long`** | **1500s** (25 min) | Heavy batch ETL & reporting jobs | Monthly payroll runs, importing 50,000 CSV rows, bulk re-indexing |

---

### Step 3: Real-World Example

#### Safe Enqueue from `on_submit` with `enqueue_after_commit=True`

```python
# apps/fleet_ops/fleet_ops/fleet_ops/doctype/vehicle_trip/vehicle_trip.py
import frappe
from frappe.model.document import Document

class VehicleTrip(Document):
    def on_submit(self):
        # Update fast DB status inside current transaction
        frappe.db.set_value("Vehicle", self.vehicle, "status", "On Trip")

        # Enqueue heavy PDF + Email notification ONLY AFTER MariaDB commits!
        frappe.enqueue(
            method="fleet_ops.tasks.email_trip_dispatch_sheet",
            queue="short",
            timeout=120,
            enqueue_after_commit=True,
            job_id=f"dispatch_email::{self.name}",  # Prevents duplicate job enqueueing
            trip_name=self.name,
        )
```

Worker task implementation (`fleet_ops/tasks.py`):
```python
import frappe

def email_trip_dispatch_sheet(trip_name: str):
    """Executed asynchronously inside an RQ Worker process."""
    trip = frappe.get_doc("Vehicle Trip", trip_name)
    if trip.docstatus != 1:
        return  # Guard: trip might have been cancelled while waiting in queue!

    pdf_bytes = frappe.get_print("Vehicle Trip", trip.name, as_pdf=True)
    frappe.sendmail(
        recipients=[trip.client_email],
        subject=f"Dispatch Confirmation: {trip.name}",
        message=f"Trip {trip.name} has been dispatched on vehicle {trip.vehicle}.",
        attachments=[{"fname": f"{trip.name}.pdf", "fcontent": pdf_bytes}],
    )
```

---

### Step 4: How Does It Work?

#### `enqueue_after_commit=True` Mechanics

Inside Frappe's database transaction manager (`frappe/database/database.py`):
1. When `enqueue_after_commit=True` is passed, Frappe does **not** push the job to Redis immediately. Instead, it appends the call descriptor to `frappe.local.after_commit` (an in-memory post-commit callback queue).
2. If any error occurs later in `on_submit()` or another `doc_event`, `frappe.db.rollback()` clears `frappe.local.after_commit`—**zero phantom jobs ever fire!**
3. Only after `frappe.db.commit()` succeeds in MariaDB/PostgreSQL does Frappe push the serialized job payload to `redis_queue`.
4. Additionally, **`job_id`** with **`frappe.enqueue(..., deduplicate=True)`** (or checking `is_job_enqueued(job_id)`) ensures retrying/double-clicking does not queue 5 identical heavy jobs!

---

### Step 5: Deduplicating Jobs & Monitoring via CLI / Desk

```python
from frappe.utils.background_jobs import is_job_enqueued

job_id = f"sync_gps_route::{trip_name}"
if not is_job_enqueued(job_id):
    frappe.enqueue(
        "fleet_ops.tasks.sync_gps_route",
        queue="long",
        job_id=job_id,
        trip_name=trip_name,
        enqueue_after_commit=True,
    )
```

Inspect active, queued, and failed jobs right in Desk via **`RQ Job`** virtual DocType (`/app/rq-job`) or CLI:
```bash
# Watch live RQ worker logs and queues
bench --site fleet.local doctor
bench show-pending-jobs
```

---

### Step 6: How Is It Used in Production?

| Scenario | Failure Mode | Best Practice |
| :--- | :--- | :--- |
| **Missing `enqueue_after_commit=True`** | Worker sees `DoesNotExistError` or stale pre-commit fields because RQ ran faster than SQL `COMMIT`. | **Always** pass `enqueue_after_commit=True` whenever calling `frappe.enqueue` from inside a DB transaction / Document hook! |
| **Passing Full `Document` Objects** | Passing `doc=self` forces pickle serialization of huge nested objects; by the time worker runs, `doc` may be stale. | Pass lightweight primitive IDs (`trip_name=self.name`) and call `frappe.get_doc("Vehicle Trip", trip_name)` fresh inside the worker. |
| **Silent Worker Failures** | Background job crashes silently if nobody monitors `Error Log` or `RQ Job`. | Inspect `RQ Job` (`status = Failed`) and configure `Error Log` alerting / Sentry (`raven`) integration. |
| **Starving `short` Queue with Heavy Tasks** | Putting 20-minute batch imports on `short` or `default` blocks urgent password reset and OTP emails! | Segregate heavy batch ETL strictly to `queue="long"` and dedicate dedicated Supervisor `long` worker processes. |

---

### Step 7: Quick Revision

- Frappe routes background work through Python RQ across **`short`**, **`default`**, and **`long`** queues.
- **Always** pass **`enqueue_after_commit=True`** when enqueueing from Document hooks (`on_update`, `on_submit`) to eliminate uncommitted-read race conditions and ghost jobs on rollback.
- Pass **string IDs** (`trip_name=self.name`), never entire `Document` objects, to `frappe.enqueue`.
- Use **`job_id`** + `is_job_enqueued()` to prevent duplicate queue flooding, and keep heavy batch jobs isolated on `queue="long"`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef web fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef db fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef rq fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;

    Req(["Doc Submit (Gunicorn)"]):::web --> Enq["frappe.enqueue(..., enqueue_after_commit=True)"]:::web
    Enq --> Buffer["Buffered in frappe.local.after_commit"]:::web
    Buffer --> Commit{"SQL COMMIT Succeeded?"}:::db
    Commit -- "Rollback" --> Discard["Discard Buffered Jobs (Zero Ghosts)"]:::rq
    Commit -- "Committed" --> Redis["Push Job to Redis Queue (short / default / long)"]:::rq
    Redis --> Worker["RQ Worker Fetches Fresh Doc & Sends PDF Email"]:::db
```

---

### Step 9: Quiz

1. What bug happens when calling `frappe.enqueue("my_task", doc_name=self.name)` inside `after_insert` or `on_submit` *without* `enqueue_after_commit=True`?
   - A) Redis drops the job immediately
   - B) The RQ worker may execute before MariaDB commits the transaction, causing `DoesNotExistError` or reading stale values—and if the transaction rolls back, the job runs anyway
   - C) Gunicorn runs the task synchronously on the web thread
   - D) `self.name` becomes `None`

2. Which RQ queue should be used for 15-minute bulk CSV imports or monthly payroll runs so transactional emails aren't blocked?
   - A) `short`
   - B) `realtime`
   - C) `long`
   - D) `sync`

3. Why should you pass `trip_name=self.name` (a string) instead of `doc=self` (a Document object) to `frappe.enqueue()`?
   - A) Strings cannot be pickled
   - B) Passing IDs keeps Redis payloads tiny and forces the worker to load fresh committed state from MariaDB
   - C) `frappe.enqueue` rejects `Document` instances
   - D) Document objects bypass permissions

4. Where in Frappe Desk can administrators inspect queued, running, and failed RQ background jobs?
   - A) `RQ Job` virtual DocType (`/app/rq-job`)
   - B) `Module Def`
   - C) `Property Setter`
   - D) `DocShare`

*Submit your answers (e.g. 1-B, 2-C, 3-B, 4-A) to verify your score!*
