# Scheduler Events and Cron Jobs

> "Frappe ships a built-in distributed cron runner driven by `scheduler_events` in `hooks.py` and tracked in SQL via `Scheduled Job Type` and `Scheduled Job Log`."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Ad-Hoc Crontab Scripts Drift and Fail Silently

In traditional server setups, developers SSH into production and add shell scripts to Linux `crontab -e`:
- Multi-tenant sites don't automatically get the cron job.
- There is no audit trail of when a job started, finished, or threw an exception.
- Overlapping cron runs pile up on top of each other if a daily report runs slowly.

#### How Frappe Solves It

Frappe abstracts scheduling inside **`hooks.py`** (`scheduler_events`), tracks every registered schedule in **`Scheduled Job Type`**, records execution statuses in **`Scheduled Job Log`**, and executes jobs safely via Redis Queue (`short`, `default`, `long`) workers!

---

### Step 2: What Is It?

#### Supported `scheduler_events` Frequencies in `hooks.py`

| Key | Frequency | Target RQ Queue | Best For |
| :--- | :--- | :---: | :--- |
| **`all`** | Every ~4 minutes (`scheduler_tick_interval`) | `short` | Lightweight outbox polling, quick cache refreshes |
| **`hourly`** / **`hourly_long`** | Once per hour | `default` / `long` | Syncing external telemetry, SLA breach escalations |
| **`daily`** / **`daily_long`** | Once per day (midnight) | `default` / `long` | Daily digests, permit expiry alerts, invoice reminders |
| **`weekly`** / **`weekly_long`** | Once per week | `default` / `long` | Weekly analytics rollups, archive cleanup |
| **`monthly`** / **`monthly_long`** | Once per month | `default` / `long` | Monthly billing cycles, ledger statements |
| **`cron`** | Standard 5-field cron (`"*/15 * * * *"`) | `default` (or `long` via `Scheduled Job Type`) | Exact wall-clock billing cutoffs or 15-min intervals |

---

### Step 3: Real-World Example

#### Registering Permit Expiry Alerts & 15-Minute Telemetry Sync

In `apps/fleet_ops/fleet_ops/hooks.py`:
```python
scheduler_events = {
    "daily": [
        "fleet_ops.tasks.alerts.notify_expiring_vehicle_permits"
    ],
    "daily_long": [
        "fleet_ops.tasks.billing.generate_monthly_retainer_invoices"
    ],
    "cron": {
        "*/15 * * * *": [
            "fleet_ops.tasks.gps.sync_active_trip_coordinates"
        ]
    }
}
```

Task implementation (`fleet_ops/tasks/alerts.py`) with **idempotency** and **batch error isolation**:
```python
import frappe
from frappe.utils import add_days, today

def notify_expiring_vehicle_permits():
    """
    Runs daily. Finds permits expiring in 7 days and dispatches alerts.
    Idempotent: tracks `last_expiry_alert_date` so re-runs never spam twice!
    """
    cutoff = add_days(today(), 7)
    vehicles = frappe.get_all(
        "Vehicle",
        filters={
            "status": ["!=", "Retired"],
            "permit_expiry_date": ["<=", cutoff],
            "last_expiry_alert_date": ["!=", today()],
        },
        fields=["name", "registration_no", "permit_expiry_date", "fleet_manager_email"],
        limit=500,
    )

    for v in vehicles:
        try:
            frappe.sendmail(
                recipients=[v.fleet_manager_email],
                subject=f"Permit Expiring Soon: {v.registration_no}",
                message=f"Permit for {v.registration_no} expires on {v.permit_expiry_date}.",
            )
            frappe.db.set_value("Vehicle", v.name, "last_expiry_alert_date", today())
            frappe.db.commit()  # Checkpoint per record in long batch loops!
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Permit Alert Failed: {v.name}", message=frappe.get_traceback())
```

---

### Step 4: How Does It Work?

#### How `bench schedule` Dispatches Across All Sites

1. A single `schedule` process runs continuously in `Procfile` / Supervisor (`frappe.utils.scheduler.start_scheduler()`).
2. On every tick (~60–240s), the scheduler loops across active sites where `enable_scheduler` is enabled (`bench --site <site> enable-scheduler`).
3. It checks **`Scheduled Job Type`** records synced during `bench migrate` (note: **you must run `bench migrate`** after adding or editing `scheduler_events` in `hooks.py`!).
4. If a job's `last_execution` + frequency is due—and the site isn't paused (`pause_scheduler: 1`)—it pushes the job onto the target RQ queue and writes a **`Scheduled Job Log`** (`Queued` $\rightarrow$ `Complete` / `Failed`).

---

### Step 5: Managing & Triggering Scheduled Jobs via CLI

```bash
# Sync newly added hooks.py scheduler_events into `tabScheduled Job Type`
bench --site fleet.local migrate

# Enable/disable scheduler on a specific site (ALWAYS disable on staging clones!)
bench --site fleet.local enable-scheduler
bench --site staging.local disable-scheduler

# Check scheduler status
bench --site fleet.local doctor

# Trigger a single Scheduled Job immediately for testing
bench --site fleet.local trigger-scheduler-event notify_expiring_vehicle_permits
```

---

### Step 6: How Is It Used in Production?

| Scenario | Operational Risk | Production Best Practice |
| :--- | :--- | :--- |
| **Added `scheduler_events`, Never Ran `migrate`** | Newly added cron functions never execute because `tabScheduled Job Type` wasn't updated! | Always run `bench migrate` whenever modifying `scheduler_events` in `hooks.py`. |
| **Non-Idempotent Billing Crons** | If a cron crashes midway or an admin manually retries it, half the customers get double-invoiced! | Store idempotency markers (`last_billed_month`, unique composite keys, or `DocType` existence checks) before creating invoices. |
| **One Bad Row Aborts 500 Emails** | An invalid email address on row #3 raises an exception, rolling back and aborting rows #4–500. | Wrap each independent batch item in `try/except`, `frappe.log_error()`, and `frappe.db.commit()` / `rollback()` cleanly per item. |
| **Dormant Site Throttling** | By default, Frappe pauses scheduler events on sites with no recent user activity (`dormant` status in multi-tenant SaaS). | Keep `"dormant"` thresholds tuned in `System Settings` or explicitly monitor `Scheduled Job Log` in production. |

---

### Step 7: Quick Revision

- Register periodic and cron tasks inside `hooks.py` under `scheduler_events` (`all`, `hourly`, `daily`, `weekly`, `monthly`, `*_long`, `cron`).
- Always run **`bench migrate`** after editing `scheduler_events` so Frappe registers the **`Scheduled Job Type`** records.
- Isolate each record inside batch loops with `try/except` + `frappe.log_error()` + per-item idempotency checks.
- Always disable the scheduler on restored staging backups (`bench --site staging.local disable-scheduler`) so staging doesn't send duplicate alerts or webhooks to real customers!

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef sched fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef db fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef worker fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;

    Hooks["hooks.py scheduler_events"]:::sched -- "bench migrate" --> SJT[("tabScheduled Job Type")]:::db
    Daemon["bench schedule Process"]:::sched -- "Checks Due Jobs" --> SJT
    Daemon -- "Enqueues Due Job" --> RQ["Redis Queue (default / long)"]:::worker
    RQ --> Worker["RQ Worker Executes Function"]:::worker
    Worker --> Log[("tabScheduled Job Log (Complete / Failed)")]:::db
```

---

### Step 9: Quiz

1. After adding a new cron job to `scheduler_events` in `hooks.py`, what command must you run before Frappe's scheduler recognizes it?
   - A) `bench clear-cache` only
   - B) `bench --site <site> migrate` (syncs `Scheduled Job Type`)
   - C) `bench build`
   - D) `bench setup nginx`

2. Which key inside `scheduler_events` runs a task on a 15-minute schedule (`*/15 * * * *`)?
   - A) `all`
   - B) `periodic`
   - C) `cron`
   - D) `interval`

3. Why should you immediately run `bench --site staging.local disable-scheduler` right after restoring a production database backup onto a staging server?
   - A) To save MariaDB disk space
   - B) To prevent staging background crons from emailing real customers or syncing production external APIs
   - C) To allow `developer_mode`
   - D) To stop Nginx from crashing

4. Which `scheduler_events` variant routes a daily task to the long-running 25-minute timeout queue (`long`) instead of the 5-minute `default` queue?
   - A) `daily_batch`
   - B) `daily_long`
   - C) `long_daily`
   - D) `cron_long`

*Submit your answers (e.g. 1-B, 2-C, 3-B, 4-B) to verify your score!*
