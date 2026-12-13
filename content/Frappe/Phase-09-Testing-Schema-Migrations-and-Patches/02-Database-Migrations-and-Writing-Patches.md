# Database Migrations and Writing Patches

> "Renaming a field in DocType JSON without a pre-model-sync patch silently leaves existing data behind or drops columns. Mastering `bench migrate` order and idempotent `patches.txt` scripts keeps production upgrades seamless."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Schema Changes vs Live Production Data

Imagine you already have **500,000 `Vehicle Trip` rows** in production MariaDB:
- You decide to rename field `freight_cost` $\rightarrow$ `freight_amount`, OR backfill a brand-new required field `company_currency` across all existing records, OR change a field from `Data` to `Link`.
- `bench migrate` automatically runs `ALTER TABLE` to match your DocType JSON—**but it does NOT magically migrate existing business data from old columns to new columns!**

---

### Step 2: What Is It?

#### Exact `bench migrate` Execution Sequence

When you run `bench --site <site> migrate`, Frappe executes these **5 phases** in strict order:

1. **`before_migrate` hooks** (`hooks.py`)
2. **`[pre_model_sync]` patches** (`patches.txt`) — runs **BEFORE** Frappe alters `tab<DocType>` tables to match new DocType JSONs! *(Ideal for copying/reading old columns that are about to be renamed or removed, or reloading prerequisite DocTypes.)*
3. **Model Sync (`sync_for`)** — compares every DocType JSON in every installed app against MariaDB/PostgreSQL and executes `CREATE TABLE` / `ALTER TABLE ADD/MODIFY COLUMN` / `CREATE INDEX`.
4. **`[post_model_sync]` patches** (`patches.txt`) — runs **AFTER** new tables & columns exist in SQL! *(Ideal for backfilling new columns, updating records with ORM, creating default roles.)*
5. **Sync Fixtures & `after_migrate` hooks** $\rightarrow$ rebuilds search indexes, clears Redis cache, syncs `Scheduled Job Type`.

---

### Step 3: Real-World Example

#### Safe Column Rename Using Pre & Post Patches

Suppose v1.0 had `freight_cost` on `Vehicle Trip`, and v2.0 renames it to `freight_amount`:

#### 1. Register in `apps/fleet_ops/fleet_ops/patches.txt`
```ini
[pre_model_sync]
fleet_ops.patches.v2_0.prepare_freight_rename

[post_model_sync]
fleet_ops.patches.v2_0.backfill_freight_amount
```
*(Frappe tracks every executed patch string inside table **`tabPatch Log`** so each patch runs **exactly once** per site!)*

#### 2. Write the `[post_model_sync]` Idempotent Patch (`backfill_freight_amount.py`)
```python
import frappe

def execute():
    """
    Migrates values from old `freight_cost` column to newly synced `freight_amount`.
    Idempotent & batch-safe: checks column existence before querying!
    """
    # Always reload DocType inside patches if using ORM so metadata matches code!
    frappe.reload_doc("fleet_ops", "doctype", "vehicle_trip")

    if not frappe.db.has_column("Vehicle Trip", "freight_cost"):
        return  # Fresh site installation never had `freight_cost` — exit cleanly!

    frappe.db.sql(
        """
        UPDATE `tabVehicle Trip`
        SET freight_amount = freight_cost
        WHERE (freight_amount IS NULL OR freight_amount = 0)
          AND freight_cost IS NOT NULL
        """
    )
    frappe.db.commit()
```

---

### Step 4: How Does It Work?

#### Critical Rules for Writing Unbreakable Patches

1. **Always Guard for Fresh Installs (`if not frappe.db.has_column(...)`):** Remember that when a brand-new site installs your app in the future, `bench migrate` runs **all** patches from `patches.txt` against freshly created v2.0 tables that *never* had v1.0 columns! Your patch MUST succeed cleanly on both legacy upgrades *and* clean installs!
2. **Always Call `frappe.reload_doc(module, "doctype", doctype_name)` in `[post_model_sync]` or `[pre_model_sync]`** if your patch reads/writes fields via `frappe.get_doc()`, ensuring Frappe's metadata matches the latest schema.
3. **Never Import App Business Helpers Carelessly:** Six months later, `fleet_ops/utils/old_helper.py` might get deleted or refactored, which would break old patches during future migrations! Keep patches self-contained!
4. **Never Edit an Already-Executed Patch Line in `patches.txt`:** `tabPatch Log` records the exact dotted string (e.g. `fleet_ops.patches.v2_0.backfill_freight_amount`). If you need to re-run a modified patch on existing sites, create a new entry or append a comment suffix like `# v2` if needed—or better, write a new patch file!

---

### Step 5: Batching Large Table Backfills (Avoiding Table Locks)

If a table has **2,000,000 rows**, a single huge `UPDATE` locks InnoDB rows and spikes replication lag. Chunk updates in batches of 5,000 rows:

```python
import frappe

def execute():
    batch_size = 5000
    while True:
        names = frappe.db.sql_list(
            """
            SELECT name FROM `tabVehicle Trip`
            WHERE company_currency IS NULL
            LIMIT %s
            """,
            (batch_size,),
        )
        if not names:
            break

        frappe.db.sql(
            """
            UPDATE `tabVehicle Trip`
            SET company_currency = 'INR'
            WHERE name IN %s
            """,
            (tuple(names),),
        )
        frappe.db.commit()
```

---

### Step 6: How Is It Used in Production?

| Scenario | Production Disaster | Engineering Standard |
| :--- | :--- | :--- |
| **Patch Crashes on Fresh Install** | Patch unconditionally selects old removed column `freight_cost`, breaking CI fresh-site setup! | Guard every legacy column access with `if frappe.db.has_column("DocType", "old_col"):`. |
| **Skipping `reload_doc` Before ORM Write** | A `[pre_model_sync]` patch saves a document using stale DB schema before sync runs, throwing `Unknown column`. | Call `frappe.reload_doc(...)` explicitly or use safe `frappe.db.sql` checks. |
| **Massive Unchunked `UPDATE` During Deploy** | Updating 5M rows inside one transaction exhausts MariaDB InnoDB buffer/lock timeout. | Batch large backfills (`LIMIT 5000`) with `frappe.db.commit()` per batch. |
| **Running Old `patches.txt` Legacy Format** | Frappe v14+ requires `[pre_model_sync]` and `[post_model_sync]` sections in `patches.txt`. | Always separate patches explicitly into `[pre_model_sync]` and `[post_model_sync]`. |

---

### Step 7: Quick Revision

- `bench migrate` runs `[pre_model_sync]` patches $\rightarrow$ DocType SQL schema sync $\rightarrow$ `[post_model_sync]` patches $\rightarrow$ Fixtures $\rightarrow$ `after_migrate`.
- Every patch implements `def execute():` and is recorded once per site in **`tabPatch Log`**.
- Always make patches **idempotent** and **fresh-install safe** (`frappe.db.has_column()`, `frappe.db.exists()`), keep them self-contained, and batch massive updates in chunks of 1,000–5,000 rows.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef phase fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef sql fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef patch fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;

    Start(["bench migrate"]):::phase --> Pre["1. [pre_model_sync] patches (not in tabPatch Log)"]:::patch
    Pre --> Sync["2. Model Sync: ALTER/CREATE tabDocType from JSON"]:::sql
    Sync --> Post["3. [post_model_sync] patches (Backfill new columns)"]:::patch
    Post --> Fix["4. Import Fixtures + Sync Scheduled Job Types"]:::sql
    Fix --> Cache["5. Clear Metadata Cache & Search Indexes"]:::phase
```

---

### Step 9: Quiz

1. When do `[pre_model_sync]` patches in `patches.txt` execute relative to Frappe altering SQL tables to match updated DocType JSONs?
   - A) After fixtures are imported
   - B) **Before** Frappe synchronizes DocType JSON schemas (`ALTER TABLE`) to MariaDB/PostgreSQL
   - C) Only during `bench new-site`
   - D) Only when `developer_mode` is enabled

2. Why must a patch migrating data from an old column `freight_cost` always check `if frappe.db.has_column("Vehicle Trip", "freight_cost"):`?
   - A) Because MariaDB drops columns randomly
   - B) Because on future brand-new site installs, `tabVehicle Trip` starts with the latest schema and never had `freight_cost`—unchecked queries would crash installation
   - C) Because `has_column` creates the column automatically
   - D) To skip `tabPatch Log`

3. Which database table records every patch executed on a Frappe site so it is not re-run on subsequent `bench migrate` calls?
   - A) `tabVersion`
   - B) `tabPatch Log`
   - C) `tabMigration History`
   - D) `tabScheduled Job Log`

4. Why should patches avoid importing volatile application utility functions (or calling `doc.save()` without `reload_doc()`)?
   - A) Python cannot import modules inside `patches/`
   - B) Future refactors that move or delete app helpers would break historical patches when upgrading older sites later; self-contained patches stay reliable permanently
   - C) `reload_doc()` deletes old records
   - D) `tabPatch Log` compiles Python code to C

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
