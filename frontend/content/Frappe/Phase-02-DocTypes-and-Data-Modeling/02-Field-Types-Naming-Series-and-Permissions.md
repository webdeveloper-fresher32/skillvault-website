# Field Types, Naming Series, and Schema Indexing

> "Choosing `Link` vs `Dynamic Link`, picking the right `autoname` strategy, and adding `search_index` on hot filter columns makes the difference between a 4ms query and a 4-second table scan."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Relational Integrity & Human-Readable IDs at Scale

Every business application needs:
- Foreign keys that double as searchable autocomplete dropdowns (`Customer`, `Vehicle`, `Driver`).
- Polymorphic references (a `Payment Entry` referencing *either* a `Sales Invoice`, `Purchase Invoice`, or `Vehicle Trip`).
- Human-readable, audit-friendly primary keys (`INV-2026-000142` instead of opaque `UUIDv4` strings) or collision-free high-concurrency IDs.
- Fast list-view filters across 1M+ rows.

---

### Step 2: What Is It?

#### Essential Frappe Field Types & SQL Column Mapping

| Frappe `fieldtype` | Underlying SQL Type | Purpose & UI Behavior |
| :--- | :--- | :--- |
| **`Data`** | `VARCHAR(140)` | Short single-line text (expandable via `length`). |
| **`Link`** | `VARCHAR(140)` | Foreign key pointing to `options: "<TargetDocType>"`. Renders searchable autocomplete + quick-create modal. |
| **`Dynamic Link`** | `VARCHAR(140)` | Polymorphic foreign key whose target DocType comes from another `Link` (to `DocType`) field named in `options`. |
| **`Table`** | *(Virtual — Child rows)* | Embeds a Child Table (`options: "<ChildDocType>"`). |
| **`Table MultiSelect`** | *(Virtual — Child rows)* | Compact tag-input widget backed by a 1-column Child Table. |
| **`Select`** | `VARCHAR(140)` | Dropdown from newline-separated `options` (e.g. `"Draft\nActive\nClosed"`). |
| **`Currency`** | `DECIMAL(21,9)` | High-precision monetary figure formatted according to Currency precision. |
| **`Check`** | `INT(1)` | Boolean (`0` or `1`). |
| **`JSON`** | `LONGTEXT` / `JSON` | Stores structured JSON payloads cleanly. |
| **`Attach` / `Attach Image`** | `TEXT` | Stores file URL (`/files/...` or `/private/files/...`) linked to `File` DocType. |
| **`Fetch From` (`fetch_from`)** | *(Any target type)* | Declarative auto-copy: e.g., `driver.phone_number` auto-populates driver phone on save/change! |

#### Naming Strategies (`autoname`)

Every Frappe DocType primary key is stored in the `VARCHAR(140)` column **`name`**. How `name` gets generated is controlled by `autoname`:

| `autoname` Rule | Example Output | Best For |
| :--- | :--- | :--- |
| **`naming_series:`** | `TRIP-2026-00001` | Sequential statutory documents (Invoices, Trips, POs) using `tabSeries` atomic counter. |
| **`format:TRP-{YYYY}-{MM}-{#####}`** | `TRP-2026-12-00001` | Clean pattern formatting supporting dynamic field values like `INV-{company_abbr}-{####}`. |
| **`field:vehicle_number`** | `KA01AB1234` | Master records with natural unique business keys (Vehicles, SKUs, Roles). |
| **`hash`** | `a8f91c2b0e` | High-concurrency logs/events where sequential counters would cause DB row lock contention! |
| **`UUID`** | `0193c4a2-...` | Distributed/API-first records needing zero central `tabSeries` locking. |
| **`autoincrement`** | `1`, `2`, `3` | Integer sequential IDs (`BIGINT`) for massive append-only ledgers. |

---

### Step 3: Real-World Example

#### Polymorphic Ledger Entry with `Dynamic Link` & `fetch_from`

Imagine a `Payment Ledger` DocType that can settle a `Sales Invoice`, `Purchase Invoice`, or `Vehicle Trip`:
1. Field 1: `reference_doctype` — `fieldtype: "Link"`, `options: "DocType"`.
2. Field 2: `reference_name` — `fieldtype: "Dynamic Link"`, `options: "reference_doctype"`.
3. Field 3: `vehicle` — `fieldtype: "Link"`, `options: "Vehicle"`.
4. Field 4: `vehicle_registration` — `fieldtype: "Data"`, `fetch_from: "vehicle.registration_no"`, `read_only: 1`.

When a user selects `reference_doctype = "Vehicle Trip"`, the `reference_name` dropdown automatically queries `tabVehicle Trip` without writing a single line of Python or JavaScript!

---

### Step 4: How Does It Work?

#### Concurrency & Counter Locking in `naming_series` vs `hash`

- **`naming_series:` & `tabSeries`:** When inserting a document with `TRIP-.YYYY.-.#####`, Frappe executes `SELECT current FROM tabSeries WHERE name = %s FOR UPDATE` and increments it inside the database transaction. Because `FOR UPDATE` acquires a row lock until `COMMIT`, sequential counters are strictly gap-free within committed transactions—**but** under 500 concurrent writes/second to the same series, `tabSeries` becomes a serialization bottleneck!
- **`hash` / `UUID`:** Generates identifiers purely in Python application memory with zero `tabSeries` row locks—scaling horizontally across Gunicorn workers effortlessly.
- **Custom Python `autoname(self)`:** If you leave `autoname` blank or need conditional prefixes (e.g., Domestic vs Export invoice prefixes), implement `def autoname(self):` on your Document controller using `make_autoname("EXP-.YYYY.-.#####")`.

---

### Step 5: Code & Metadata Examples

#### 1. Custom `autoname` & `before_naming` in Python
```python
import frappe
from frappe.model.document import Document
from frappe.model.naming import make_autoname

class VehicleTrip(Document):
    def autoname(self):
        prefix = "INT" if self.is_interstate else "LOC"
        # Atomically increments series prefix in `tabSeries`
        self.name = make_autoname(f"{prefix}-.YYYY.-.#####")
```

#### 2. Adding Database Indexes (`search_index` & Custom Composite Indexes)
Every `DocField` has `"search_index": 1` for single-column `CREATE INDEX` creation during `bench migrate`. For high-volume queries filtering by `(vehicle, status, start_date)`, add a **composite index** directly in an `after_migrate` / patch hook:

```python
import frappe

def add_performance_indexes():
    """Creates composite B-Tree index for trip dispatch queries."""
    frappe.db.add_index(
        "Vehicle Trip",
        fields=["vehicle", "docstatus", "start_date"],
        index_name="idx_trip_vehicle_status_date"
    )
```

---

### Step 6: How Is It Used in Production?

| Scenario | Hidden Trap | Production Best Practice |
| :--- | :--- | :--- |
| **High-Volume Log / Telemetry DocTypes** | Using `naming_series:` on a DocType receiving 200 webhooks/sec causes `Lock wait timeout exceeded` on `tabSeries`. | Always use `autoname: "hash"` or `"UUID"` for log, webhook, and event DocTypes. |
| **`fetch_from` Stale Data** | `fetch_from` copies data at form edit/save time; if the master record changes later, historical documents keep the old snapshot unless `fetch_if_empty` is `0` and saved again. | Use `fetch_from` intentionally for point-in-time snapshots (like tax IDs on invoices) and `Link` queries when live lookup is needed. |
| **Missing `search_index`** | List view filters (`status`, `customer`, `posting_date`) run slow full table scans after 100,000+ rows. | Set `"search_index": 1` on every `Link`, `Select`, and date field commonly used in List Filters and Reports. |
| **Renaming Primary Keys** | Calling SQL `UPDATE` on `name` leaves dangling foreign keys across `Link` and `Dynamic Link` fields! | Always use `frappe.rename_doc(doctype, old_name, new_name)`—Frappe automatically cascades updates across every linked table. |

---

### Step 7: Quick Revision

- Every DocType uses `name` (`VARCHAR(140)`) as its primary key, populated via `autoname` (`naming_series:`, `format:`, `field:`, `hash`, `UUID`, or custom `autoname()`).
- **`Link`** creates a typed foreign key to one DocType; **`Dynamic Link`** creates a polymorphic reference whose target DocType is determined dynamically by another `DocType` link field.
- Use `hash` or `UUID` for high-throughput tables to avoid `tabSeries` `FOR UPDATE` row-lock contention.
- Never rename records via raw SQL; use `frappe.rename_doc()` so Frappe updates every incoming `Link` and `Dynamic Link` reference automatically.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef input fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef decision fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef fast fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    NewDoc(["doc.insert() Triggered"]):::input --> Check{"Choose autoname Strategy"}:::decision
    Check -- "Statutory / Human ID" --> Series["Lock row in tabSeries FOR UPDATE -> INV-2026-0001"]:::decision
    Check -- "High-Throughput Logs" --> Hash["Generate In-Memory Hash / UUID (Zero Lock)"]:::fast
    Check -- "Unique Business Key" --> Field["Read field:<fieldname> -> e.g. KA01AB1234"]:::fast
    Series --> Insert["INSERT INTO tabDocType (name, ...)"]:::fast
    Hash --> Insert
    Field --> Insert
```

---

### Step 9: Quiz

1. How do you configure a polymorphic foreign key field in Frappe that can point to different DocTypes depending on the record?
   - A) Set `fieldtype` to `MultiLink`
   - B) Create a `Link` field to `DocType` (e.g. `party_type`) and a `Dynamic Link` field (`party`) whose `options` points to `party_type`
   - C) Use a `JSON` field with custom triggers
   - D) Use `Table MultiSelect`

2. Why can `naming_series:` cause performance bottlenecks on DocTypes receiving hundreds of concurrent inserts per second?
   - A) It stores counters in plain text files on disk
   - B) It locks the corresponding series row in `tabSeries` with `SELECT ... FOR UPDATE` until transaction commit
   - C) It forces Nginx to restart on every insert
   - D) It disables MariaDB InnoDB buffering

3. Which built-in Frappe API safely renames a document's `name` while cascading the update across all referencing `Link` and `Dynamic Link` columns?
   - A) `frappe.db.set_value(doctype, old, "name", new)`
   - B) `frappe.rename_doc(doctype, old_name, new_name)`
   - C) `frappe.db.sql("UPDATE ... SET name = ...")`
   - D) `doc.reload()`

4. Which `fieldtype` should you use for monetary values requiring exact decimal precision without IEEE-754 floating-point rounding drift?
   - A) `Float`
   - B) `Int`
   - C) `Currency` (`DECIMAL(21, 9)`)
   - D) `Data`

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-C) to verify your score!*
