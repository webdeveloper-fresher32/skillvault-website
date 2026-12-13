# Observability, Backups, and Performance Tuning

> "A 4-second page load in Frappe almost always traces back to an N+1 SQL loop or missing `search_index`. Use Frappe **Recorder**, structured logging, and automated S3 off-site backups to keep systems fast and recoverable."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Silent Slowdowns & Unverified Backups

Two production failures hit teams hardest after launch:
1. **Gradual Performance Decay:** Endpoints that ran in 40ms with 100 test rows crawl to 6 seconds with 200,000 production rows because of unindexed `Link` filters or `frappe.get_doc()` inside loops.
2. **Broken Disaster Recovery:** Taking local backups on the same VM disk without restoring `site_config.json` or uploading off-site means a single EBS/disk failure wipes out years of accounting data!

---

### Step 2: What Is It?

#### Frappe's Built-In Observability & DR Toolkit

| Tool / Feature | Purpose | Where / How Accessed |
| :--- | :--- | :--- |
| **`Recorder` DocType** | Captures every HTTP request's exact SQL queries, execution counts, explain plans, and duplicate N+1 calls! | Desk `/app/recorder` (toggle Capture on demand) |
| **`Monitor` (`monitor: 1`)** | Emits structured JSON request duration, SQL time, and Redis time logs to `logs/frappe.log` / `monitor.json.log`. | `site_config.json` (`"monitor": 1`) |
| **`bench backup --with-files`** | Generates consistent SQL dump + tarballs of `public/files` & `private/files` + `site_config.json`. | Scheduled `System Settings` S3 backup or cron |
| **`frappe.cache()`** | Multi-tenant Redis caching API (`get_value`, `set_value`, `delete_key`). | Python controllers & whitelisted APIs |

---

### Step 3: Real-World Example

#### 1. Diagnosing & Fixing an N+1 Query with `Recorder` & `frappe.cache()`

Suppose **Recorder** reveals `fleet_ops.api.get_active_trips` executes **121 SQL queries** for 40 trips (`1` trip query + `40` `frappe.db.get_value("Vehicle", ...)` + `40` `Driver` + `40` `Settings` reads!).

**Optimized Version (2 SQL Queries + Redis Cache):**
```python
import frappe

@frappe.whitelist()
def get_active_trips_fast():
    # 1. Cache rarely-changing Single settings in Redis (invalidated on Settings save)
    allowance = frappe.cache().get_value("fleet_default_allowance")
    if allowance is None:
        allowance = frappe.db.get_single_value("Fleet Settings", "daily_driver_allowance") or 500
        frappe.cache().set_value("fleet_default_allowance", allowance, expires_in_sec=3600)

    # 2. Fetch trips AND joined vehicle/driver columns in ONE query via frappe.qb!
    Trip = frappe.qb.DocType("Vehicle Trip")
    Vehicle = frappe.qb.DocType("Vehicle")
    Driver = frappe.qb.DocType("Driver")

    rows = (
        frappe.qb.from_(Trip)
        .left_join(Vehicle).on(Trip.vehicle == Vehicle.name)
        .left_join(Driver).on(Trip.driver == Driver.name)
        .select(
            Trip.name,
            Trip.status,
            Vehicle.registration_no,
            Driver.full_name.as_("driver_name"),
        )
        .where(Trip.docstatus == 1)
        .limit(40)
        .run(as_dict=True)
    )
    return {"default_allowance": allowance, "trips": rows}
```

And invalidate the cache cleanly inside `FleetSettings.on_update`:
```python
class FleetSettings(Document):
    def on_update(self):
        frappe.cache().delete_value("fleet_default_allowance")
```

#### 2. Automated Backups & Verified Restore Drill
```bash
# 1. Take complete site backup (SQL + private/public files)
bench --site fleet.bnslogistics.io backup --with-files

# 2. Restore onto a disaster-recovery / staging verification site monthly!
bench --site dr-verify.local restore \
  sites/fleet.bnslogistics.io/private/backups/20261210_020000-fleet-database.sql.gz \
  --with-public-files .../public-files.tar \
  --with-private-files .../private-files.tar
```
*(In Desk, configure **S3 Backup Settings** DocType to stream encrypted daily backups automatically to AWS S3 / Cloudflare R2 / MinIO!)*

---

### Step 4: How Does It Work?

#### `frappe.logger()` Structured Logging

Instead of scattering `print()` statements (which get lost or swallowed by Gunicorn), create dedicated rotating loggers per module using `frappe.logger("fleet_ops")`:

```python
import frappe

logger = frappe.logger("fleet_ops", allow_site=True, file_count=10)

def process_gps_batch(batch_id: str, count: int):
    logger.info({"event": "gps_batch_processed", "batch_id": batch_id, "points": count})
```
Frappe automatically writes rotated logs under `logs/<site>-fleet_ops.log` (or stdout when `FRAPPE_LOGGING_STDOUT=1` in Docker!).

---

### Step 5: `Recorder` Profiling Checklist

When a Desk view or API feels slow:
1. Open **`/app/recorder`** $\rightarrow$ click **Start**.
2. Trigger the slow action once in another tab, then click **Stop** in Recorder.
3. Sort captured requests by **Duration (ms)** or **Queries (count)**:
   - Look for **Duplicate Queries** (`Count > 1` with identical SQL) $\rightarrow$ replace loop lookups with batched `IN (...)` or `frappe.qb` JOINs.
   - Look for high **SQL Time** on a single query $\rightarrow$ inspect its `EXPLAIN` plan right inside Recorder and add missing `search_index: 1` or composite indexes (`frappe.db.add_index`).

---

### Step 6: How Is It Used in Production?

| Scenario | Operational Trap | Best Practice |
| :--- | :--- | :--- |
| **Leaving `Recorder` Enabled 24/7** | `Recorder` captures full stack traces & SQL queries in Redis for every request, consuming massive RAM/CPU! | Enable `Recorder` **only** temporarily while debugging (`15 mins`), then click **Stop** and **Clear**. Use `"monitor": 1` for lightweight 24/7 metrics. |
| **Forgetting `site_config.json` in Backups** | Restoring a SQL dump without `encryption_key` from `site_config.json` breaks all decrypted `Password` fields and OAuth secrets! | Enable `"backup_encryption_key"` or securely back up `site_config.json` in your encrypted vault alongside SQL backups. |
| **Unbounded `Error Log` & `Version` Growth** | Millions of `Scheduled Job Log` or `Webhook Request Log` rows bloat MariaDB over years. | Configure Frappe's **`Log Settings`** DocType retention periods (`Error Log`: 30 days, `Scheduled Job Log`: 7 days) so daily cleanup keeps tables lean! |

---

### Step 7: Quick Revision

- Use **`Recorder`** (`/app/recorder`) to catch N+1 SQL query loops and inspect slow `EXPLAIN` plans directly in Desk; keep it off during normal traffic.
- Replace per-row `frappe.db.get_value()` / `frappe.get_doc()` loops with single **`frappe.qb` JOINs** and site-scoped **`frappe.cache()`** caching.
- Configure **S3 Backup Settings** + retention policies in **Log Settings**, and verify backup integrity periodically with `bench restore` drills (preserving `encryption_key`!).

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef perf fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef diag fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef fix fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Slow(["Slow API / Page (>1s)"]):::perf --> Rec["Enable Recorder -> Inspect Duplicate & Slow Queries"]:::diag
    Rec --> N1{"N+1 Loop Detected?"}:::diag
    N1 -- "Yes" --> QB["Rewrite with frappe.qb JOIN / IN Batching"]:::fix
    N1 -- "Repeated Config Read" --> Cache["Cache in frappe.cache() + Invalidate in on_update"]:::fix
    N1 -- "Full Table Scan in EXPLAIN" --> Idx["Add search_index or Composite frappe.db.add_index"]:::fix
```

---

### Step 9: Quiz

1. Which built-in Frappe tool captures exact SQL queries, duplicate N+1 counts, and `EXPLAIN` plans per HTTP request directly inside Desk?
   - A) `Error Log`
   - B) `Recorder` (`/app/recorder`)
   - C) `Property Setter`
   - D) `Scheduled Job Type`

2. Why should `Recorder` never be left running permanently in a high-traffic production environment?
   - A) It disables Nginx TLS
   - B) Recording every query, stack trace, and `EXPLAIN` plan in Redis consumes significant CPU and memory overhead; use lightweight `"monitor": 1` instead
   - C) It locks `tabDocType`
   - D) It clears `frappe.cache()` every minute

3. Where do you configure automatic retention cleanup periods for high-volume system logs like `Error Log`, `Scheduled Job Log`, and `Activity Log`?
   - A) `System Settings` -> Mail tab
   - B) `Log Settings` DocType
   - C) `patches.txt`
   - D) `sites/common_site_config.json`

4. Why must your disaster recovery backup strategy save `site_config.json` (specifically `encryption_key`) alongside SQL dumps and `files/` tarballs?
   - A) `bench restore` refuses to run without `developer_mode`
   - B) All `Password`-type fields stored in `tab__Auth` (API secrets, SMTP passwords, OAuth secrets) are encrypted with that `encryption_key` and cannot be decrypted on another host without it
   - C) Nginx reads `site_config.json` for port 443 SSL certs
   - D) `tabSeries` is stored inside `site_config.json`

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
