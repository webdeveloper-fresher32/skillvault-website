# Document Lifecycle Hooks and Controllers

> "Knowing the exact moment `validate`, `before_save`, `on_update`, and `on_submit` fire—and when Frappe auto-commits—prevents duplicate ledger entries, infinite save loops, and subtle race conditions."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Putting Logic in the Wrong Hook Corrupts State

Consider a classic bug in enterprise apps:
- A developer places a field calculation (`self.total = self.qty * self.rate`) inside `on_update` instead of `validate` or `before_save`. Because `on_update` runs **after** the SQL `INSERT`/`UPDATE`, setting `self.total` in `on_update` updates the Python object in memory—but **never persists to MariaDB**!
- Worse, calling `self.save()` inside `on_update` triggers an infinite recursion loop!

---

### Step 2: What Is It?

#### Exact Lifecycle Execution Order

When calling `doc.insert()`, `doc.save()`, or `doc.submit()`, Frappe wraps the entire execution in an implicit database transaction and fires controller methods in a deterministic order:

#### 1. On `doc.insert()` (Brand New Record)
1. `before_insert()`
2. `before_naming()` $\rightarrow$ `autoname()`
3. `before_validate()`
4. `validate()` *(Best place to validate rules AND compute fields on `self` before DB write)*
5. `before_save()` *(Runs right before SQL `INSERT`/`UPDATE`)*
6. **SQL `INSERT INTO tab<DocType>`**
7. `after_insert()` *(Record now has finalized `self.name` in DB; safe for creating linked documents)*
8. `on_update()` *(Fires on both Insert and Update)*
9. `on_change()`

#### 2. On `doc.save()` (Updating Existing Draft)
1. `before_validate()`
2. `validate()`
3. `before_save()`
4. **SQL `UPDATE tab<DocType>`**
5. `on_update()`
6. `on_change()`

#### 3. On `doc.submit()` (`docstatus` 0 $\rightarrow$ 1)
1. `before_validate()` $\rightarrow$ `validate()` $\rightarrow$ `before_submit()`
2. **SQL `UPDATE` (`docstatus = 1`)**
3. `on_update()` $\rightarrow$ **`on_submit()`** *(Best place to post GL Entries, Stock Ledgers, or update status of linked records)*
4. `on_change()`

#### 4. On `doc.cancel()` (`docstatus` 1 $\rightarrow$ 2) & `doc.delete()`
- Cancel: `before_cancel()` $\rightarrow$ SQL `docstatus = 2` $\rightarrow$ `on_cancel()` $\rightarrow$ `on_change()`
- Delete: `on_trash()` *(validate deletion allowed BEFORE SQL `DELETE`)* $\rightarrow$ SQL `DELETE` $\rightarrow$ `after_delete()`

---

### Step 3: Real-World Example

#### Transport Trip Controller Detecting State Transitions

Suppose when a `Vehicle Trip`'s `status` changes from `"Assigned"` to `"Completed"`, we want to log the transition timestamp and notify operations—**only** when `status` actually changed on this save:

```python
import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import now_datetime

class VehicleTrip(Document):
    def validate(self):
        # Compute derived totals BEFORE SQL write
        self.total_expense = sum((row.amount or 0) for row in self.expenses)
        self.net_margin = (self.freight_amount or 0) - self.total_expense

        if self.end_odometer and self.start_odometer and self.end_odometer < self.start_odometer:
            frappe.throw(_("End odometer ({0}) cannot be less than start odometer ({1}).").format(
                self.end_odometer, self.start_odometer
            ))

    def before_save(self):
        # Detect field change safely using `has_value_changed` or `get_doc_before_save`
        if self.has_value_changed("status") and self.status == "Completed":
            self.completed_at = now_datetime()

    def on_submit(self):
        # Lock linked Vehicle status atomically inside the same SQL transaction
        frappe.db.set_value("Vehicle", self.vehicle, "current_trip", self.name)

    def on_cancel(self):
        # Reverse side effects cleanly
        if frappe.db.get_value("Vehicle", self.vehicle, "current_trip") == self.name:
            frappe.db.set_value("Vehicle", self.vehicle, "current_trip", None)

    def on_trash(self):
        if self.docstatus == 1:
            frappe.throw(_("Cannot delete a submitted trip. Cancel it first."))
```

---

### Step 4: How Does It Work?

#### Transaction Boundaries in Frappe

1. **HTTP Requests (`POST` / `PUT`):** Frappe automatically executes `frappe.db.begin()` before dispatching your controller and calls `frappe.db.commit()` at the end of a successful request—or `frappe.db.rollback()` if **any** unhandled exception (`frappe.throw`, `ValidationError`, `ZeroDivisionError`) occurs!
2. **CLI / `bench execute` / Background Jobs:** Background jobs wrap execution similarly, committing on clean return and rolling back on exception. However, in long-running custom scripts (`bench execute`), commit periodically in batches (e.g., every 500 records) so InnoDB undo logs don't bloat.
3. **Never Call `frappe.db.commit()` Inside `validate()` or `on_submit()`!** Doing so splits the transaction prematurely; if a subsequent `doc_event` throws an error, earlier partial writes would remain committed in MariaDB!

---

### Step 5: Advanced Controller Patterns (`flags`, `db_set`, `get_doc_before_save`)

```python
# 1. Inspecting what changed compared to database state
old_doc = self.get_doc_before_save()
if old_doc and old_doc.driver != self.driver:
    frappe.msgprint(f"Driver reassigned from {old_doc.driver} to {self.driver}")

# 2. Updating a single field after submit WITHOUT full save validation
# Useful in background jobs updating `sync_status` on an immutable submitted invoice
doc.db_set("eway_bill_status", "Generated", update_modified=False)

# 3. Temporary runtime flags (not saved to DB) to bypass permissions or checks
invoice.flags.ignore_permissions = True
invoice.flags.ignore_validate = False
invoice.insert()
```

---

### Step 6: How Is It Used in Production?

| Scenario | Anti-Pattern | Production Standard |
| :--- | :--- | :--- |
| **Premature Commits** | Calling `frappe.db.commit()` inside `validate()` or `on_submit()` breaks rollback atomicity. | Let Frappe's request/worker middleware manage `commit()` and `rollback()`. Only call `commit()` in custom batch CLI scripts or before triggering external API retries intentionally. |
| **Recursive Saves** | Calling `self.save()` inside `on_update()` triggers infinite recursion. | Compute fields on `self` in `validate()`/`before_save()`; if an external hook *must* update DB in `on_update()`, use `frappe.db.set_value(...)` or `self.db_set(...)`. |
| **External HTTP Calls Inside Transactions** | Calling a slow 3-second external payment/SMS API inside `on_submit()` holds DB row locks open for 3 seconds! | Dispatch slow external I/O via `frappe.enqueue(..., enqueue_after_commit=True)` from `on_submit()`! |
| **Duplicate Submits on Retries** | Double-clicking Submit or network retries trigger concurrent `on_submit()`. | Frappe wraps submissions with row versioning (`modified` timestamp optimistic locking + `TimestampMismatchError`). |

---

### Step 7: Quick Revision

- Mutate fields on `self` inside `validate()` or `before_save()` so they persist automatically in the upcoming `INSERT`/`UPDATE`.
- Perform cross-document ledger or status side effects in `on_submit()` and reverse them symmetrically in `on_cancel()`.
- Use `self.has_value_changed("field")` or `self.get_doc_before_save()` to inspect state transitions cleanly.
- Never call `frappe.db.commit()` inside controller lifecycle hooks (`validate`, `on_update`, `on_submit`), and never block DB locks with slow HTTP requests—defer them with `enqueue_after_commit=True`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef hook fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef sql fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef err fill:#7f1d1d,stroke:#f87171,stroke-width:1.5px,color:#fff;

    Start(["doc.save() / doc.submit()"]):::hook --> BV["before_validate() -> validate() -> before_save()"]:::hook
    BV -- "frappe.throw()" --> Rollback["Auto DB Rollback + HTTP 417"]:::err
    BV -- "Valid" --> Write[("SQL INSERT / UPDATE tabDocType")]:::sql
    Write --> Post["on_update() -> on_submit() (if submitted)"]:::hook
    Post -- "Exception" --> Rollback
    Post -- "Success" --> Commit(["Middleware commits DB + fires enqueue_after_commit jobs"]):::sql
```

---

### Step 9: Quiz

1. Which lifecycle method is the ideal place to calculate derived totals (`self.total = ...`) so they save in the exact same SQL write without an extra query?
   - A) `on_update()`
   - B) `validate()` or `before_save()`
   - C) `on_change()`
   - D) `after_delete()`

2. Why is calling `frappe.db.commit()` inside `validate()` or `on_submit()` dangerous?
   - A) MariaDB rejects commits inside Python
   - B) It prematurely commits partial database changes; if a later hook fails and rolls back, earlier changes remain orphaned and inconsistent
   - C) It deletes Redis sessions
   - D) It resets `docstatus` back to `0`

3. How can you inspect the previous database value of a field while inside `before_save()`?
   - A) `self.get_doc_before_save()` or `self.has_value_changed("field")`
   - B) `frappe.reload_doc()`
   - C) `self.db_set()`
   - D) `self.as_dict(prev=True)`

4. What happens if you call `self.save()` inside a controller's `on_update()` method?
   - A) Frappe ignores it silently
   - B) It creates an infinite recursion loop because `save()` invokes `on_update()` again
   - C) It converts the DocType to a Single DocType
   - D) It commits the transaction immediately

*Submit your answers (e.g. 1-B, 2-B, 3-A, 4-B) to verify your score!*
