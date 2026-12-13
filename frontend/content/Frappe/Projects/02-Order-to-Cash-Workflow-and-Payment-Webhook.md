# Project 2: Order-to-Cash Workflow & Payment Webhook

> **Difficulty**: Advanced | **Estimated Time**: 8–10 hours | **Stack**: Submittable DocTypes, Atomic Transactions, HMAC-SHA256 Webhooks, `frappe.enqueue`, WeasyPrint/Jinja PDFs

---

## 1. Project Overview

In this project, you will build a rock-solid **Order-to-Cash & Payment Reconciliation Engine (`fleet_billing`)** modeled after production accounting systems. A Submittable **`Freight Order`** generates an immutable **`Payment Ledger Entry`** upon receiving a cryptographically verified **Razorpay/Stripe Webhook**, enforces strict idempotency against duplicate webhook retries, updates payment status atomically, and emails a generated PDF receipt asynchronously via Redis Queue.

```mermaid
flowchart TD
    classDef doc fill:#0284c7,stroke:#38bdf8,color:#fff,stroke-width:1.5px;
    classDef sec fill:#1e293b,stroke:#f59e0b,color:#f8fafc,stroke-width:1.5px;
    classDef db fill:#064e3b,stroke:#34d399,color:#f8fafc,stroke-width:1.5px;

    Order["Freight Order (is_submittable: 1)"]:::doc -- "on_submit" --> Link["Generate Payment Link & Wait"]:::doc
    Gateway(["Payment Gateway POST Webhook"]):::sec --> Verify["Verify Raw Body HMAC-SHA256 + Compare Digest"]:::sec
    Verify -- "Invalid" --> R401(["HTTP 401"]):::sec
    Verify -- "Valid + New event_id" --> Outbox["Insert Webhook Event Log + enqueue_after_commit"]:::db
    Outbox --> RQ["RQ Worker: Submit Freight Payment Ledger"]:::db
    RQ --> Receipt["Generate Receipt PDF & Email Customer"]:::doc
```

---

## 2. Core Implementation Architecture

### Step 1: Submittable `Freight Order` & `Freight Payment Ledger`

1. **`Freight Order`** (`is_submittable: 1`):
   - `customer` (`Link -> Customer`, `reqd: 1`)
   - `grand_total` (`Currency`, `reqd: 1`)
   - `paid_amount` (`Currency`, `read_only: 1`, `allow_on_submit: 1`)
   - `payment_status` (`Select`: `Unpaid\nPartially Paid\nPaid`, `allow_on_submit: 1`)
2. **`Freight Payment Ledger`** (`is_submittable: 1`):
   - `freight_order` (`Link -> Freight Order`, `reqd: 1`)
   - `amount` (`Currency`, `reqd: 1`)
   - `gateway_payment_id` (`Data`, `unique: 1`) — DB-level uniqueness guarantees zero double-posting even under race conditions!

### Step 2: Atomic Ledger Submission & Cancellation Rollback (`freight_payment_ledger.py`)

```python
import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

class FreightPaymentLedger(Document):
    def validate(self):
        if flt(self.amount) <= 0:
            frappe.throw(_("Payment amount must be greater than zero."))

        order_status = frappe.db.get_value("Freight Order", self.freight_order, "docstatus")
        if order_status != 1:
            frappe.throw(_("Freight Order {0} must be submitted before recording payment.").format(self.freight_order))

    def on_submit(self):
        self.recalculate_order_paid_amount()

        # Dispatch receipt PDF asynchronously AFTER MariaDB commits ledger!
        frappe.enqueue(
            "fleet_billing.tasks.send_payment_receipt",
            queue="short",
            enqueue_after_commit=True,
            job_id=f"receipt::{self.name}",
            ledger_name=self.name,
        )

    def on_cancel(self):
        self.recalculate_order_paid_amount()

    def recalculate_order_paid_amount(self):
        total_paid = frappe.db.sql(
            """
            SELECT COALESCE(SUM(amount), 0)
            FROM `tabFreight Payment Ledger`
            WHERE freight_order = %s AND docstatus = 1
            """,
            (self.freight_order,),
        )[0][0]

        order_total = flt(frappe.db.get_value("Freight Order", self.freight_order, "grand_total"))
        new_status = "Paid" if flt(total_paid) >= order_total else ("Partially Paid" if flt(total_paid) > 0 else "Unpaid")

        frappe.db.set_value(
            "Freight Order",
            self.freight_order,
            {"paid_amount": flt(total_paid), "payment_status": new_status},
        )
```

### Step 3: Hardened Webhook Worker Processing (`fleet_billing/webhooks.py`)

Verify raw bytes (`frappe.request.get_data()`) with `hmac.compare_digest` + `get_decrypted_password`, log `Webhook Event Log` idempotently, and process asynchronously:

```python
def process_captured_payment_event(log_name: str):
    log = frappe.get_doc("Webhook Event Log", log_name)
    if log.status == "Processed":
        return

    data = frappe.parse_json(log.payload_json)
    payment_id = data["payment_id"]
    order_name = data["notes"]["freight_order"]
    amount = flt(data["amount"]) / 100.0  # Convert paise/cents to major currency unit

    if frappe.db.exists("Freight Payment Ledger", {"gateway_payment_id": payment_id, "docstatus": 1}):
        log.db_set("status", "Duplicate Skipped")
        return

    ledger = frappe.get_doc({
        "doctype": "Freight Payment Ledger",
        "freight_order": order_name,
        "amount": amount,
        "gateway_payment_id": payment_id,
    })
    ledger.insert(ignore_permissions=True)
    ledger.submit()
    log.db_set("status", "Processed")
```

---

## 3. Production Verification Checklist

- [ ] Confirm `webhook_secret` is stored as `"fieldtype": "Password"` and fetched via `get_decrypted_password()`.
- [ ] Simulate sending the identical webhook payload twice concurrently and confirm `unique: 1` on `gateway_payment_id` prevents double payment posting.
- [ ] Cancel a submitted `Freight Payment Ledger` and confirm `Freight Order.paid_amount` and `payment_status` revert accurately inside the same transaction.
