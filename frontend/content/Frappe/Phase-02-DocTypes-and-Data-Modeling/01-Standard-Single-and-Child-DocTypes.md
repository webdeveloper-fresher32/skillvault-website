# Standard, Single, and Child DocTypes

> "Picking the right DocType archetype determines how Frappe stores rows, enforces immutability, renders forms, and maintains parent-child integrity in SQL."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Not Every Business Entity Is a Flat Database Table

In enterprise software, entities behave differently:
- A **Trip** has line items (fuel receipts, toll charges) that never exist independently outside the Trip.
- **Fleet Settings** has only 1 global configuration record (API keys, default currency, grace days)—never a list of rows.
- A **Chart of Accounts** or **Organization Territory** is a deep parent-child tree needing fast subtree rollups.
- An **Invoice** or **Journal Entry** must lock permanently once approved—allowing reversal (Cancellation) rather than silent editing (`UPDATE`).
- A **Kubernetes Pod Status** lives in an external API rather than MariaDB.

If you force every concept into a plain CRUD table, you end up hand-coding locking, global singletons, nested-set SQL, and foreign key cascades repeatedly.

#### How Frappe Solves It

Frappe provides **five specialized DocType archetypes** plus the **Submittable (`docstatus`)** ledger pattern natively via boolean flags in the DocType JSON.

---

### Step 2: What Is It?

#### DocType Archetypes Comparison

| DocType Type | Flag in JSON | SQL Storage | Use Case Example |
| :--- | :--- | :--- | :--- |
| **Standard** | *(default)* | Dedicated table `tab<DocType>` | `Vehicle`, `Driver`, `Customer`, `Trip` |
| **Single** | `"issingle": 1` | Key-value rows inside shared `tabSingles` | `Fleet Settings`, `System Settings` |
| **Child Table** | `"istable": 1` | Table `tab<Child>` with `parent`, `parenttype`, `parentfield`, `idx` | `Trip Expense Item`, `Sales Invoice Item` |
| **Tree** | `"is_tree": 1` | Dedicated table + `lft`, `rgt`, `is_group`, `parent_<doctype>` | `Account`, `Department`, `Territory` |
| **Virtual** | `"is_virtual": 1` | **No SQL table** — backed by Python controller methods | Live Stripe Payouts, External ERP API rows |

#### Submittable Workflow (`"is_submittable": 1`)

Financial and operational records that affect ledgers or inventory should never be edited silently after approval. Enabling `is_submittable: 1` introduces a strict 3-state machine tracked via `docstatus`:

| `docstatus` | State | Allowed Operations |
| :---: | :--- | :--- |
| **`0`** | **Draft** | Editable, deletable, validates business rules (`Save`). |
| **`1`** | **Submitted** | Locked & immutable in UI (`Submit`). Posts accounting/stock ledger entries. Only fields marked `allow_on_submit` can change. |
| **`2`** | **Cancelled** | Reverses ledger effects (`Cancel`). Cannot be re-submitted; must be **Amended** (`TRIP-0001-1`) for corrections. |

---

### Step 3: Real-World Example

#### Modeling a Business Trip & Expense Sheet

In a transport accounting app (`fleet_ops`), a **Vehicle Trip** needs:
1. Header fields (`vehicle`, `driver`, `client`, `start_date`, `total_expense`).
2. An embedded grid of expense rows (`Trip Expense Item`: toll, diesel, driver allowance).
3. Financial immutability once approved by accounts (`is_submittable: 1`).
4. Global configuration (`Fleet Settings`: default diesel rate per km) stored as a `Single` DocType.

When a `Vehicle Trip` is submitted (`docstatus = 1`), the `Trip Expense Item` rows automatically inherit `docstatus = 1` from their parent, locking all line items against tampering while keeping a clean parent-child foreign key structure (`parent = "TRIP-2026-00042"`, `parenttype = "Vehicle Trip"`, `parentfield = "expenses"`).

---

### Step 4: How Does It Work?

#### Under the Hood: Child Tables & `tabSingles`

1. **Child Table Columns:** Every Child Table automatically receives 4 hidden structural columns managed by Frappe's ORM:
   - `parent`: Name/ID of the parent document (e.g., `TRIP-2026-00042`).
   - `parenttype`: DocType name of the parent (e.g., `Vehicle Trip`) — allowing the **same** Child Table DocType to be reused across multiple parent DocTypes!
   - `parentfield`: Fieldname of the `Table` field on the parent (e.g., `expenses` or `return_expenses`).
   - `idx`: 1-based row sequence number maintained automatically when rows are dragged/reordered.

2. **Single DocTypes (`tabSingles`):** Instead of creating 1-row tables across MariaDB, `issingle: 1` stores `(doctype, field, value)` tuples in `tabSingles`. Reading via `frappe.get_single("Fleet Settings")` or `frappe.db.get_single_value("Fleet Settings", "fuel_rate")` abstracts this transparently.

3. **Tree DocTypes (`lft` / `rgt` Nested Set Model):** Frappe maintains Modified Preorder Tree Traversal (`lft`, `rgt` integers) via `NestedSet`, allowing O(1) hierarchical descendant queries (`WHERE lft >= parent.lft AND rgt <= parent.rgt`) without recursive SQL CTEs.

---

### Step 5: Code & Metadata Examples

#### 1. Child Table DocType JSON (`trip_expense_item.json`)
```json
{
  "doctype": "DocType",
  "name": "Trip Expense Item",
  "module": "Fleet Operations",
  "istable": 1,
  "fields": [
    {
      "fieldname": "expense_type",
      "fieldtype": "Select",
      "label": "Expense Type",
      "options": "Diesel\nToll\nDriver Allowance\nMaintenance",
      "in_list_view": 1,
      "reqd": 1
    },
    {
      "fieldname": "amount",
      "fieldtype": "Currency",
      "label": "Amount (INR)",
      "in_list_view": 1,
      "reqd": 1
    }
  ]
}
```

#### 2. Accessing Parent, Child, and Single Values in Python
```python
import frappe
from frappe.model.document import Document

class VehicleTrip(Document):
    def validate(self):
        # 1. Read from a Single DocType cleanly (cached by Frappe)
        default_allowance = frappe.db.get_single_value(
            "Fleet Settings", "daily_driver_allowance"
        ) or 500

        # 2. Iterate Child Table rows attached to `self.expenses`
        total = 0.0
        for row in self.expenses:
            if row.amount <= 0:
                frappe.throw(f"Row #{row.idx}: Expense amount must be positive.")
            total += row.amount

        self.total_expenses = total
```

#### 3. Virtual DocType Controller Pattern (`external_webhook_log.py`)
```python
from frappe.model.document import Document

class ExternalWebhookLog(Document):
    """Virtual DocType: no `tabExternal Webhook Log` SQL table created."""

    def db_insert(self, *args, **kwargs):
        raise NotImplementedError("Read-only external telemetry")

    def load_from_db(self):
        data = fetch_from_external_api(self.name)
        super(Document, self).__init__(data)

    @staticmethod
    def get_list(args):
        return fetch_list_from_external_api(
            limit=args.get("page_length", 20),
            offset=args.get("start", 0)
        )

    @staticmethod
    def get_count(args):
        return fetch_count_from_external_api()
```

---

### Step 6: How Is It Used in Production?

| Archetype / Pattern | Production Pitfall | Engineering Best Practice |
| :--- | :--- | :--- |
| **Submittable Amendments** | Amending a cancelled document increments `-1`, `-2`, and sets `amended_from`. | Always use `doc.amended_from` to trace audit lineage and copy only valid financial state, resetting status fields in `before_insert`. |
| **Child Table Performance** | Loading a parent document with 5,000+ child rows causes high Python object hydration overhead and huge JSON payloads. | Avoid giant unbounded child tables; use a separate linked **Standard DocType** (`Trip Ledger Entry` linked via `Link` field) when child counts exceed ~200 rows. |
| **Single DocType Contention** | Updating a Single DocType inside high-concurrency transactions can contend on `tabSingles`. | Store read-mostly config in Single DocTypes; never store high-frequency counters (like running totals) in `tabSingles`. |
| **Allow on Submit** | Marking financial columns `allow_on_submit: 1` compromises audit compliance. | Restrict `allow_on_submit` to non-accounting metadata like `remarks`, `tracking_status`, or `tags`. |

---

### Step 7: Quick Revision

- **Standard DocTypes** create dedicated `tab<DocType>` tables; **Single DocTypes** (`issingle: 1`) share `tabSingles`.
- **Child Tables** (`istable: 1`) belong to parents via `(parent, parenttype, parentfield, idx)` and are rendered as inline grids inside the parent form.
- **Submittable DocTypes** (`is_submittable: 1`) enforce Draft (`0`), Submitted (`1`), and Cancelled (`2`) immutability states.
- **Virtual DocTypes** (`is_virtual: 1`) implement `load_from_db`, `get_list`, and `get_count` in Python to present external APIs or Redis data as native Frappe Desk views.

---

### Step 8: Final Flow Diagram

```mermaid
stateDiagram-v2
    [*] --> Draft: New / Save (docstatus = 0)
    Draft --> Draft: Edit & Re-validate
    Draft --> Submitted: Submit (docstatus = 1)
    Submitted --> Cancelled: Cancel (docstatus = 2)
    Cancelled --> Draft: Amend (creates <NAME>-1 with amended_from)
    Draft --> [*]: Delete (Trash)
```

---

### Step 9: Quiz

1. How does Frappe store rows for a DocType configured with `"issingle": 1`?
   - A) In a separate SQLite file per DocType
   - B) Inside the shared `tabSingles` key-value table
   - C) As JSON blobs in `site_config.json`
   - D) Only in Redis memory without persistence

2. Which four structural fields link a Child Table row (`istable: 1`) back to its parent document?
   - A) `owner`, `creation`, `modified`, `idx`
   - B) `parent`, `parenttype`, `parentfield`, `idx`
   - C) `docstatus`, `amended_from`, `name`, `parent_id`
   - D) `lft`, `rgt`, `is_group`, `parent`

3. What are the valid integer values and meanings of `docstatus` on a Submittable DocType?
   - A) `1 = Draft`, `2 = Active`, `3 = Archived`
   - B) `0 = Draft`, `1 = Submitted`, `2 = Cancelled`
   - C) `0 = Deleted`, `1 = Published`
   - D) `0 = Private`, `1 = Public`, `2 = Shared`

4. Why should you avoid putting 5,000+ rows inside a Child Table attached to one parent document?
   - A) MariaDB limits Child Tables to 100 rows
   - B) Every `frappe.get_doc()` call loads and serializes all child rows into memory and Desk DOM simultaneously; a linked Standard DocType scales far better
   - C) Child Tables do not support `Currency` fields
   - D) Child Tables cannot be exported to CSV

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
