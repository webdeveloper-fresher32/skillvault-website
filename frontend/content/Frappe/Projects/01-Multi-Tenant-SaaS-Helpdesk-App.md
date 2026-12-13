# Project 1: Multi-Tenant SaaS Helpdesk App

> **Difficulty**: Intermediate | **Estimated Time**: 6–8 hours | **Stack**: Frappe v15, Python Controllers, Child Tables, Socket.IO Realtime, `www/` Portal

---

## 1. Project Overview

In this capstone project, you will build a complete **Enterprise SLA Helpdesk App (`vault_desk`)** on Frappe Framework from scratch. Rather than simple CRUD forms, the system models SLA countdowns, immutable reply timelines, automated round-robin agent assignment, live Desk notifications via Socket.IO, and an authenticated Customer Portal where external clients submit and track tickets without entering Desk.

```mermaid
flowchart TD
    classDef portal fill:#0284c7,stroke:#38bdf8,color:#fff,stroke-width:1.5px;
    classDef core fill:#0f172a,stroke:#38bdf8,color:#f8fafc,stroke-width:1.5px;
    classDef worker fill:#1e293b,stroke:#f59e0b,color:#f8fafc,stroke-width:1.5px;
    classDef db fill:#064e3b,stroke:#34d399,color:#f8fafc,stroke-width:1.5px;

    Customer(["Customer (Website User)"]):::portal --> PortalRoute["www/my_tickets.py + Web Form"]:::portal
    PortalRoute --> TicketDoc["Support Ticket Controller (validate / after_insert)"]:::core
    TicketDoc --> ChildLogs["Child Table: Ticket Timeline Item"]:::db
    TicketDoc -- "after_insert" --> Assign["Round-Robin Agent Assignment + DocShare"]:::core
    TicketDoc -- "enqueue_after_commit" --> EmailRQ["RQ Worker: Send Ack Email & Push Realtime Alert"]:::worker
    Cron["scheduler_events (every 15m)"]:::worker --> SLACheck["Check SLA Breach -> Escalate Priority & Notify"]:::worker
```

---

## 2. Data Model Blueprint

1. **`Support Ticket`** (`Standard DocType`, `autoname: "format:TKT-{YYYY}-{#####}"`, `track_changes: 1`):
   - `subject` (`Data`, `reqd: 1`)
   - `customer` (`Link -> Customer`, `reqd: 1`, `search_index: 1`)
   - `priority` (`Select`: `Low\nMedium\nHigh\nCritical`)
   - `status` (`Select`: `Open\nIn Progress\nWaiting on Customer\nResolved\nClosed`, `search_index: 1`)
   - `assigned_agent` (`Link -> User`, `search_index: 1`)
   - `sla_due_at` (`Datetime`, `read_only: 1`)
   - `sla_breached` (`Check`, `read_only: 1`)
   - `replies` (`Table -> Ticket Reply Item`)
2. **`Ticket Reply Item`** (`Child Table`, `istable: 1`):
   - `sender` (`Link -> User`), `message` (`Text Editor`), `sent_at` (`Datetime`), `is_internal_note` (`Check`)
3. **`Helpdesk SLA Policy`** (`Single DocType`, `issingle: 1`):
   - Response hour targets per priority (`critical_hours`, `high_hours`, `medium_hours`, `low_hours`).

---

## 3. Step-by-Step Implementation

### Step 1: Scaffold App & Module
```bash
bench new-app vault_desk
bench --site fleet.local install-app vault_desk
bench --site fleet.local set-config developer_mode 1
```

### Step 2: Python Controller (`support_ticket.py`)
```python
import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import add_to_date, now_datetime

SLA_HOURS_DEFAULT = {"Critical": 2, "High": 6, "Medium": 24, "Low": 48}

class SupportTicket(Document):
    def before_insert(self):
        hours = SLA_HOURS_DEFAULT.get(self.priority or "Medium", 24)
        self.sla_due_at = add_to_date(now_datetime(), hours=hours)

    def after_insert(self):
        if not self.assigned_agent:
            self.auto_assign_agent()

        # Notify online Support Managers immediately after SQL commit
        frappe.publish_realtime(
            event="new_support_ticket",
            message={"name": self.name, "subject": self.subject, "priority": self.priority},
            after_commit=True,
        )

    def auto_assign_agent(self):
        # Find active Support Agent with fewest Open tickets
        agents = frappe.db.sql_list(
            """
            SELECT u.name
            FROM `tabUser` u
            JOIN `tabHas Role` hr ON hr.parent = u.name
            WHERE hr.role = 'Support Agent' AND u.enabled = 1
            ORDER BY (
                SELECT COUNT(*) FROM `tabSupport Ticket` st
                WHERE st.assigned_agent = u.name AND st.status IN ('Open', 'In Progress')
            ) ASC
            LIMIT 1
            """
        )
        if agents:
            agent = agents[0]
            self.db_set("assigned_agent", agent)
            frappe.share.add_docshare("Support Ticket", self.name, agent, read=1, write=1)
```

### Step 3: Automated SLA Escalation Cron (`vault_desk/tasks.py`)
Register `"*/15 * * * *": ["vault_desk.tasks.flag_sla_breaches"]` inside `hooks.py` under `scheduler_events["cron"]`, then run `bench migrate`:

```python
import frappe
from frappe.utils import now_datetime

def flag_sla_breaches():
    overdue = frappe.get_all(
        "Support Ticket",
        filters={
            "status": ["in", ["Open", "In Progress"]],
            "sla_breached": 0,
            "sla_due_at": ["<", now_datetime()],
        },
        fields=["name", "assigned_agent", "subject"],
        limit=200,
    )
    for t in overdue:
        frappe.db.set_value("Support Ticket", t.name, "sla_breached", 1)
        if t.assigned_agent:
            frappe.publish_realtime(
                event="sla_breach_alert",
                message={"ticket": t.name, "subject": t.subject},
                user=t.assigned_agent,
                after_commit=True,
            )
```

### Step 4: Authenticated Customer Portal (`www/my_tickets.py` & `has_permission`)
Remember to set `no_cache = 1` in `www/my_tickets.py`, strip `is_internal_note = 1` rows from `replies` before rendering to Customers, and enforce `permission_query_conditions` + `has_permission` so Customers only ever access tickets linked to their `Customer` record!

---

## 4. Production Verification Checklist

- [ ] Run `FrappeTestCase` verifying SLA calculation (`Critical` = +2h), round-robin balancing across 2 agents, and `Customer` row-level denial on another customer's ticket.
- [ ] Verify `bench --site fleet.local migrate` registers `flag_sla_breaches` inside `Scheduled Job Type`.
- [ ] Verify `www/my_tickets` has `no_cache = 1` and filters out internal staff notes (`is_internal_note == 0`).
