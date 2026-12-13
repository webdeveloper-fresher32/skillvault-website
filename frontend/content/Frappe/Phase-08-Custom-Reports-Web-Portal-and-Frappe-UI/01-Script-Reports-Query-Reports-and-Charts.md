# Script Reports, Query Reports, and Charts

> "When built-in List Views and Report Builder hit SQL aggregation limits, Python **Script Reports** unlock custom KPI cards, multi-table PyPika joins, inline charts, and native Excel/PDF export in under 60 lines."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Complex Financial Analytics Across Tables

Suppose your CFO asks for a **Monthly Vehicle Profitability Report**:
- Requires joining `Vehicle Trip`, `Trip Expense Item`, and `Vehicle`.
- Needs interactive filters (`Company`, `From Date`, `To Date`, `Vehicle`), top-level KPI summary cards (`Total Revenue`, `Total Diesel Cost`, `Net Margin %`), and a bar chart comparing revenue vs expense per truck.
- Must export cleanly to `.xlsx` / `.csv` / PDF and respect Role Permissions.

---

### Step 2: What Is It?

#### Frappe's Three Report Engines

| Report Type | Stored Where | Best For | Git Version-Controlled? |
| :--- | :--- | :--- | :---: |
| **Report Builder** | `tabReport` (JSON config) | Ad-hoc user column picking, grouping, saving views. | Optional (Fixtures) |
| **Query Report** | SQL query inside `Report` DocType | Simple read-only SQL `SELECT` aggregates without Python post-processing. | Yes (if `is_standard = "Yes"`) |
| **Script Report** | `<module>/report/<report_name>/` (`.json`, `.py`, `.js`) | Full Python logic (`frappe.qb`), computed columns, summary cards, charts, custom cell formatters. | **YES (Standard App Files)** |

---

### Step 3: Real-World Example

#### Building a `Vehicle Profitability` Script Report

Create a standard Report (`is_standard: "Yes"`, `report_type: "Script Report"`) in Developer Mode. Frappe generates three files under `fleet_ops/fleet_ops/report/vehicle_profitability/`:

#### 1. JavaScript Filters & Cell Formatter (`vehicle_profitability.js`)
```javascript
frappe.query_reports["Vehicle Profitability"] = {
    filters: [
        {
            fieldname: "from_date",
            label: __("From Date"),
            fieldtype: "Date",
            default: frappe.datetime.month_start(),
            reqd: 1
        },
        {
            fieldname: "to_date",
            label: __("To Date"),
            fieldtype: "Date",
            default: frappe.datetime.get_today(),
            reqd: 1
        },
        {
            fieldname: "vehicle",
            label: __("Vehicle"),
            fieldtype: "Link",
            options: "Vehicle"
        }
    ],
    formatter(value, row, column, data, default_formatter) {
        value = default_formatter(value, row, column, data);
        if (column.fieldname === "net_margin" && data) {
            const color = data.net_margin >= 0 ? "text-success" : "text-danger";
            value = `<span class="${color} font-weight-bold">${value}</span>`;
        }
        return value;
    }
};
```

#### 2. Python Backend Engine (`vehicle_profitability.py`)
```python
import frappe
from frappe import _
from frappe.query_builder.functions import Count, Sum
from frappe.utils import flt

def execute(filters=None):
    filters = frappe._dict(filters or {})
    columns = get_columns()
    data = get_data(filters)
    chart = get_chart_data(data)
    summary = get_report_summary(data)
    # Standard 5-tuple signature: (columns, data, message, chart, report_summary)
    return columns, data, None, chart, summary

def get_columns():
    return [
        {"label": _("Vehicle"), "fieldname": "vehicle", "fieldtype": "Link", "options": "Vehicle", "width": 160},
        {"label": _("Trips"), "fieldname": "trip_count", "fieldtype": "Int", "width": 90},
        {"label": _("Total Freight"), "fieldname": "total_freight", "fieldtype": "Currency", "width": 150},
        {"label": _("Total Expense"), "fieldname": "total_expense", "fieldtype": "Currency", "width": 150},
        {"label": _("Net Margin"), "fieldname": "net_margin", "fieldtype": "Currency", "width": 150},
    ]

def get_data(filters):
    Trip = frappe.qb.DocType("Vehicle Trip")
    query = (
        frappe.qb.from_(Trip)
        .select(
            Trip.vehicle,
            Count(Trip.name).as_("trip_count"),
            Sum(Trip.freight_amount).as_("total_freight"),
            Sum(Trip.total_expense).as_("total_expense"),
        )
        .where(Trip.docstatus == 1)
        .groupby(Trip.vehicle)
    )
    if filters.get("from_date"):
        query = query.where(Trip.start_date >= filters.from_date)
    if filters.get("to_date"):
        query = query.where(Trip.start_date <= filters.to_date)
    if filters.get("vehicle"):
        query = query.where(Trip.vehicle == filters.vehicle)

    rows = query.run(as_dict=True)
    for row in rows:
        row.net_margin = flt(row.total_freight) - flt(row.total_expense)
    return rows

def get_chart_data(data):
    return {
        "data": {
            "labels": [d.vehicle for d in data[:10]],
            "datasets": [
                {"name": _("Freight"), "values": [flt(d.total_freight) for d in data[:10]]},
                {"name": _("Expense"), "values": [flt(d.total_expense) for d in data[:10]]},
            ],
        },
        "type": "bar",
        "colors": ["#38bdf8", "#f59e0b"],
    }

def get_report_summary(data):
    total_rev = sum(flt(d.total_freight) for d in data)
    total_exp = sum(flt(d.total_expense) for d in data)
    net = total_rev - total_exp
    return [
        {"value": total_rev, "label": _("Total Freight"), "datatype": "Currency", "indicator": "Blue"},
        {"value": total_exp, "label": _("Total Expenses"), "datatype": "Currency", "indicator": "Orange"},
        {"value": net, "label": _("Net Margin"), "datatype": "Currency", "indicator": "Green" if net >= 0 else "Red"},
    ]
```

---

### Step 4: How Does It Work?

#### Query Report Engine (`frappe.desk.query_report.run`)

1. Frappe verifies the user holds `read` permission on the report's **`ref_doctype`** (`Vehicle Trip`) and matches any explicit Roles listed on the `Report` DocType!
2. Loads `execute(filters)` from Python (or executes `prepared_report` asynchronously if `"prepared_report": 1` is enabled for massive 100k+ row datasets).
3. Renders columns using high-speed `frappe-datatable` (virtualized grid rendering thousands of rows smoothly in Chrome), attaches the **Frappe Chart**, and draws **KPI Summary Cards** across the top.
4. Supports **`Prepared Report`** mode for multi-minute reports: runs execution in an RQ `long` worker and emails/alerts the user via `publish_realtime` when ready to inspect!

---

### Step 5: Enabling `Prepared Report` for Heavy Datasets

In `vehicle_profitability.json`, setting `"prepared_report": 1` causes Frappe Desk to automatically enqueue `execute(filters)` onto the background queue instead of blocking Gunicorn HTTP threads—essential for Year-End General Ledger reports spanning millions of rows!

---

### Step 6: How Is It Used in Production?

| Scenario | Production Pitfall | Engineering Best Practice |
| :--- | :--- | :--- |
| **Multi-Minute Reports Timing Out Nginx** | Running 45-second ledger aggregations synchronously hits Nginx's 120s gateway timeout and blocks Gunicorn workers. | Enable `"prepared_report": 1` on heavy reports so execution runs asynchronously via RQ workers. |
| **Bypassing Row-Level Security in Reports** | `frappe.qb` inside Script Reports does **not** automatically inject User Permissions! | Call `frappe.get_list(..., filters=...)` or explicitly apply `frappe.permissions.get_user_permissions()` filters inside `get_data()`. |
| **Formatting Currency Manually as Strings** | Returning `"₹10,000"` as a string column breaks sorting and Excel SUM formulas! | Keep raw numeric `float`/`Decimal` values in `data` and set `"fieldtype": "Currency"` in `columns` so Desk & Excel preserve numeric behavior. |

---

### Step 7: Quick Revision

- Standard **Script Reports** store `.json`, `.js` (filters & formatters), and `.py` (`execute(filters)`) directly in your app's Git repo.
- `execute(filters)` returns `(columns, data, message, chart, report_summary)`.
- Keep cell values as raw numbers and declare `"fieldtype": "Currency"` in `columns` so sorting and Excel exports work properly.
- Turn on **`prepared_report: 1`** for massive analytical datasets so report generation runs cleanly on RQ background workers.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef ui fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef py fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;
    classDef cache fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;

    User(["Desk Query Report View"]):::ui --> JS["vehicle_profitability.js (Filters + Formatters)"]:::ui
    JS -- "POST query_report.run" --> Check{"prepared_report == 1?"}:::cache
    Check -- "No (Fast)" --> Exec["execute(filters) -> frappe.qb SQL"]:::py
    Check -- "Yes (Heavy)" --> RQ["Enqueue RQ Worker -> Save Prepared Report JSON"]:::cache
    Exec --> Render["DataTable + Chart + KPI Summary Cards"]:::ui
    RQ --> Render
```

---

### Step 9: Quiz

1. What are the five elements in the standard tuple returned by a Frappe Script Report's `execute(filters)` function?
   - A) `(rows, html, css, js, status)`
   - B) `(columns, data, message, chart, report_summary)`
   - C) `(headers, body, footer, page_count, pdf)`
   - D) `(filters, queries, permissions, errors, summary)`

2. Why should Script Report `data` dictionaries contain raw numbers (e.g. `12500.50`) paired with `"fieldtype": "Currency"` in `columns`, rather than pre-formatted `"₹ 12,500.50"` strings?
   - A) Strings crash MariaDB
   - B) Raw numbers preserve numeric sorting in Frappe DataTable and remain numeric formulas when exported to Excel
   - C) Jinja2 rejects formatted strings
   - D) Currency symbols break JSON encoding

3. What built-in Frappe feature prevents heavy 3-minute analytical Script Reports from hitting Nginx HTTP 504 timeouts?
   - A) `Prepared Report` (`"prepared_report": 1`), which executes the report asynchronously in an RQ background worker
   - B) Increasing `developer_mode`
   - C) Converting the report to a Single DocType
   - D) Running `bench clear-cache` before every query

4. Which property in a Report's JSON/DocType tells Frappe which DocType's Role Permissions control access to view the report?
   - A) `module`
   - B) `ref_doctype`
   - C) `parenttype`
   - D) `is_standard`

*Submit your answers (e.g. 1-B, 2-B, 3-A, 4-B) to verify your score!*
