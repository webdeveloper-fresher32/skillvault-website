# Metadata-Driven Architecture and MVC

> "In traditional frameworks, you write models, migrations, serializers, REST endpoints, admin forms, and permission checks separately. In Frappe, you define a **DocType** once, and the framework compiles the database schema, REST API, Desk UI, and RBAC matrix automatically."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Enterprise CRUD Boilerplate Explosion

Imagine building an enterprise ERP or Transport Management System with 150 business entities (Invoices, Trips, Vehicles, Drivers, Purchase Orders, Ledgers). In a conventional MVC framework like Django, Express, or Spring Boot, adding a single field like `gst_number` to a Customer entity touches **6+ separate layers**:

1. SQL / Alembic / Flyway database migration script.
2. ORM Entity / Model class definition.
3. Request/Response DTOs and validation schemas (Pydantic / Zod).
4. REST Controller CRUD routes (`GET`, `POST`, `PUT`, `DELETE`).
5. Frontend form components, tables, filters, and type definitions.
6. Role-Based Access Control (RBAC) guards and audit logging.

When business requirements shift weekly, teams spend 70% of their engineering budget maintaining synchronization across these layers.

#### How Frappe Solves It

**Frappe** (short for *Framework*) is a full-stack, batteries-included Python + JavaScript web framework built around a **metadata-first architecture**. Instead of separating schema, UI, and API into disconnected codebases, everything revolves around a single JSON metadata descriptor called a **DocType** (`Document Type`).

When you define or edit a DocType:
- Frappe immediately generates or alters the physical SQL table (`tabCustomer`).
- Frappe dynamically renders the full Admin Desk Form View, List View, Kanban View, Gantt View, and Report Builder.
- Frappe exposes authenticated REST (`/api/resource/Customer`) and RPC endpoints automatically.
- Frappe enforces Role & Row-Level Permissions natively at both ORM and API boundaries.

---

### Step 2: What Is It?

#### Simple Explanation: Metadata as the Compiler Input

Think of Frappe like a **runtime compiler for business applications**. Rather than hardcoding HTML forms or SQL DDL statements by hand, you store structured JSON blueprints (`doctype.json`) in your Git repository. Frappe's runtime reads those blueprints, caches them in Redis, synchronizes the database schema during `bench migrate`, and executes your custom Python/JS hooks alongside the generated CRUD engine.

#### Core Architecture Mapping

| Traditional Stack (Django / Spring) | Frappe Framework Equivalent | Where It Lives |
| :--- | :--- | :--- |
| **ORM Model + SQL Migration** | **DocType JSON** (`customer.json`) | `app/module/doctype/customer/customer.json` |
| **Service / Domain Logic** | **Document Controller** (`Customer(Document)`) | `app/module/doctype/customer/customer.py` |
| **Frontend Form / Validation** | **Form Client Script** (`frappe.ui.form.on`) | `app/module/doctype/customer/customer.js` |
| **SQL Database Table** | **`tab<DocType>`** (`tabCustomer`) | MariaDB / PostgreSQL site database |
| **App Wiring / Middleware** | **App Hooks** | `app/hooks.py` |
| **Global Admin Console** | **Frappe Desk** (`/app`) | Built-in SPA shipped with `frappe` |

---

### Step 3: Real-World Example

#### Multi-Branch Fleet Management System

Suppose you are building **BNS Fleet Accounts** to manage Trips, Vehicles, Fuel Expenses, and Client Billing:

- **Without Frappe:** Designing 12 database tables, writing 60 REST endpoints, building a React admin panel with search/filter/export/permissions, setting up background PDF invoice generation, and configuring audit logs takes 6–8 weeks before shipping a single business rule.
- **With Frappe:**
  1. You model `Trip`, `Vehicle`, `Driver`, and `Trip Expense` (as a Child Table) via DocTypes in 1 day.
  2. Frappe immediately provides searchable List Views, CSV/Excel import-export, Audit Trail (`Version` tracking), Activity Comments, File Attachments, Print/PDF generation, and Role Permissions out of the box.
  3. Your engineering effort goes 100% into writing clean Python domain logic inside `trip.py` (e.g., validating driver availability and posting ledger entries on `on_submit`).

---

### Step 4: How Does It Work?

Every Frappe request traverses a clear multi-layer pipeline backed by **site-scoped context**:

1. **Host Resolution (`frappe.local`):** Nginx forwards the request with the `Host` header (e.g., `acme.erp.example.com`). Frappe matches this hostname to a specific site directory under `sites/` and binds thread/greenlet-local state (`frappe.local.db`, `frappe.local.conf`, `frappe.local.session`).
2. **Metadata Lookup:** When interacting with a DocType like `Sales Invoice`, Frappe loads the `Meta` object (from Redis cache if warm, or `tabDocType` / `tabDocField` / `tabCustom Field` if cold).
3. **Permission Evaluation:** Before loading or mutating a record, the permission engine validates Roles, Perm Levels, User Permissions, and `has_permission` hooks.
4. **Controller Hydration:** Frappe instantiates the Python controller class (`SalesInvoice(Document)`) with database values, executes lifecycle methods (`validate`, `before_save`, `on_submit`), and commits or rolls back the SQL transaction atomically.

---

### Step 5: Code & Metadata Example

A DocType combines declarative JSON metadata with an object-oriented Python controller and an event-driven JavaScript form script:

#### 1. Metadata Blueprint (`vehicle_trip.json` excerpt)
```json
{
  "doctype": "DocType",
  "name": "Vehicle Trip",
  "module": "Fleet Operations",
  "autoname": "naming_series:",
  "is_submittable": 1,
  "track_changes": 1,
  "fields": [
    {
      "fieldname": "naming_series",
      "fieldtype": "Select",
      "label": "Series",
      "options": "TRIP-.YYYY.-.#####"
    },
    {
      "fieldname": "vehicle",
      "fieldtype": "Link",
      "label": "Vehicle",
      "options": "Vehicle",
      "reqd": 1,
      "in_list_view": 1
    },
    {
      "fieldname": "freight_amount",
      "fieldtype": "Currency",
      "label": "Freight Amount",
      "reqd": 1
    }
  ]
}
```

#### 2. Python Document Controller (`vehicle_trip.py`)
```python
import frappe
from frappe import _
from frappe.model.document import Document

class VehicleTrip(Document):
    def validate(self):
        if self.freight_amount <= 0:
            frappe.throw(_("Freight amount must be greater than zero."))

    def on_submit(self):
        frappe.db.set_value("Vehicle", self.vehicle, "status", "On Trip")
```

#### 3. Client Form Script (`vehicle_trip.js`)
```javascript
frappe.ui.form.on("Vehicle Trip", {
    refresh(frm) {
        if (frm.doc.docstatus === 1) {
            frm.add_custom_button(__("Mark Completed"), () => {
                frm.call("mark_completed");
            });
        }
    }
});
```

---

### Step 6: How Is It Used in Production?

| Architectural Concern | Behavior in Production | Best Practice |
| :--- | :--- | :--- |
| **Developer Mode vs Production Mode** | Editing DocTypes via Desk UI writes JSON files to disk only when `developer_mode: 1` is set in `site_config.json`. | Enable `developer_mode: 1` strictly in local dev benches; disable it (`0`) in production so users cannot mutate app source files. |
| **Metadata Caching** | `frappe.get_meta(doctype)` caches merged DocType + Custom Field definitions in Redis (`frappe.cache()`). | Always run `bench migrate` or `bench clear-cache` after pulling schema updates on production nodes. |
| **Database Engine Support** | Frappe primarily targets **MariaDB** (v10.6+) and also supports **PostgreSQL** (v14+). | Stick to `frappe.qb` (Query Builder) instead of dialect-specific raw SQL so apps stay portable and injection-safe. |
| **Stateless Workers** | Gunicorn workers share no Python memory across sites; `frappe.local` isolates each request's DB connection. | Never store site-specific state in Python module-level globals—always bind to `frappe.local` or Redis with site prefixes. |

---

### Step 7: Quick Revision

- A **DocType** is the atomic building block of Frappe: it defines schema, UI layout, validation metadata, and permissions in JSON.
- SQL tables generated by DocTypes are always prefixed with `tab` (e.g., DocType `Vehicle Trip` maps to table `tabVehicle Trip`).
- `frappe.local` uses Werkzeug/ContextVar-style thread-local storage to isolate multi-tenant database connections per HTTP request.
- Business logic lives in Python `Document` subclasses (`<doctype>.py`), UI interactions in `<doctype>.js`, and cross-app extensions in `hooks.py`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef req fill:#0284c7,stroke:#38bdf8,stroke-width:2px,color:#fff;
    classDef core fill:#0f172a,stroke:#38bdf8,stroke-width:1.5px,color:#f8fafc;
    classDef store fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Client(["HTTP / Desk Request (Host: acme.app.io)"]):::req --> Resolver["Site Resolver (binds frappe.local)"]:::core
    Resolver --> Auth["Session / Token Auth + RBAC Guard"]:::core
    Auth --> Meta["Redis Metadata Cache (DocType + Custom Fields)"]:::store
    Meta --> Controller["Python Document Controller (validate / on_submit)"]:::core
    Controller --> DB[("MariaDB / PostgreSQL (tabDocType)")]:::store
    Controller --> Queue["Redis RQ (enqueue_after_commit)"]:::store
```

---

### Step 9: Quiz

1. What prefix does Frappe automatically apply to SQL database tables created for a DocType?
   - A) `frappe_`
   - B) `doc_`
   - C) `tab`
   - D) `tbl_`

2. Why should `developer_mode` be set to `0` in production environments?
   - A) To disable REST APIs
   - B) To prevent users from modifying core JSON metadata files on disk and exposing tracebacks
   - C) To turn off Redis caching
   - D) To run Gunicorn in single-threaded mode

3. Why must you avoid storing site-specific data in Python module-level global variables?
   - A) Python does not support global variables in Gunicorn
   - B) A single Gunicorn worker serves requests for multiple tenant sites sequentially; globals cause cross-tenant data leakage
   - C) Redis automatically deletes global variables
   - D) Global variables slow down MariaDB indexing

4. Which file inside a DocType directory defines the fields, permissions, and naming rules?
   - A) `<doctype>.py`
   - B) `<doctype>.js`
   - C) `<doctype>.json`
   - D) `hooks.py`

*Submit your answers (e.g. 1-C, 2-B, 3-B, 4-C) to verify your score!*
