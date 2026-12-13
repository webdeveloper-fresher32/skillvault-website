# Frappe Framework Master Interview Q&A (50 Comprehensive Questions)

Comprehensive architectural, backend, frontend, security, and DevOps interview questions and senior-level answers for Frappe Framework & ERPNext Engineers.

---

## Table of Contents

- [1. Architecture, DocTypes & Bench CLI (Q1–Q10)](#1-architecture-doctypes--bench-cli-q1q10)
- [2. Server Controllers, ORM & Hooks (Q11–Q20)](#2-server-controllers-orm--hooks-q11q20)
- [3. Client Scripting, Reports & Frappe UI (Q21–Q30)](#3-client-scripting-reports--frappe-ui-q21q30)
- [4. Security, Permissions & REST APIs (Q31–Q40)](#4-security-permissions--rest-apis-q31q40)
- [5. Queues, Migrations & Production DevOps (Q41–Q50)](#5-queues-migrations--production-devops-q41q50)

---

## 1. Architecture, DocTypes & Bench CLI (Q1–Q10)

### Q1: What makes Frappe a "metadata-driven" framework compared to Django or Spring Boot?
**A:** In Frappe, entities are modeled once as JSON metadata (**DocTypes**). From that single JSON descriptor, Frappe automatically generates and migrates the SQL table (`tab<DocType>`), builds full Desk Form/List/Kanban UIs, mounts `/api/resource/<DocType>` REST endpoints, and enforces Role/Field permissions—dramatically eliminating boilerplate DTO, serializer, and form code.

### Q2: Explain Frappe's 1 Bench $\rightarrow$ N Apps $\rightarrow$ M Sites multi-tenancy model.
**A:** One Bench shares Python dependencies (`env/`), installed app source code (`apps/`), and compiled frontend assets (`sites/assets/`). Inside `sites/`, each tenant site (`client-a.app.io`) has its own `site_config.json`, completely separate MariaDB/PostgreSQL database, and isolated `public/files` & `private/files` directories. Gunicorn dynamically binds the site context per HTTP `Host` header via `frappe.local`.

### Q3: Why must you never store site-specific mutable state in Python module-level globals?
**A:** A single Gunicorn worker handles sequential HTTP requests for *different* tenant sites hosted on the same Bench. Module-level globals persist across requests in that worker process and would leak Tenant A's data into Tenant B's request. Site-scoped state must always bind to `frappe.local` or site-prefixed `frappe.cache()`.

### Q4: Compare Standard, Single, Child Table, Tree, and Virtual DocTypes.
**A:** 
- **Standard:** Creates a dedicated `tab<DocType>` table.
- **Single (`issingle: 1`):** Stores key-value settings inside shared `tabSingles` (1 logical instance per site).
- **Child Table (`istable: 1`):** Line items attached to parent documents via `parent`, `parenttype`, `parentfield`, and `idx`.
- **Tree (`is_tree: 1`):** Hierarchical Nested Set (`lft`, `rgt`, `is_group`) for O(1) descendant queries (Chart of Accounts, Departments).
- **Virtual (`is_virtual: 1`):** No SQL table; backed by custom `load_from_db`, `get_list`, and `get_count` Python methods.

### Q5: How does Submittable (`docstatus`) immutability work in Frappe?
**A:** Setting `is_submittable: 1` enforces three states: `0` (Draft — editable & deletable), `1` (Submitted — locked; triggers accounting/ledger effects; only `allow_on_submit` fields may edit), and `2` (Cancelled — reverses ledger effects; immutable archive). Corrections require **Amending** (`<NAME>-1` with `amended_from`).

### Q6: When should you choose `autoname: "hash"` or `"UUID"` over `naming_series:`?
**A:** `naming_series:` acquires a `SELECT ... FOR UPDATE` row lock on `tabSeries` until transaction commit. For high-concurrency tables (webhooks, GPS pings, audit logs receiving hundreds of writes/sec), `tabSeries` causes lock contention and deadlocks. `hash` / `UUID` generate unique names in Python memory with zero DB counter locking.

### Q7: Explain the difference between `Link` and `Dynamic Link` fields.
**A:** A `Link` field is a static foreign key pointing to one fixed DocType (`options: "Customer"`). A `Dynamic Link` is a polymorphic foreign key whose `options` points to another field (`party_type`, which itself links to `DocType`), allowing a single column (`party`) to reference a `Customer`, `Supplier`, or `Driver` dynamically.

### Q8: How do you safely add fields or change mandatory rules on core ERPNext DocTypes without touching `apps/erpnext`?
**A:** Use **`Custom Field`** and **`Property Setter`** records (via Customize Form or Python `create_custom_fields`), then export them into your custom app's `fixtures/` directory using filtered `fixtures` in `hooks.py` and `bench export-fixtures`.

### Q9: What happens if you omit `filters` inside `fixtures = ["Custom Field"]` in `hooks.py`?
**A:** Running `bench export-fixtures` dumps **every** Custom Field across all installed apps (including third-party regional apps) into your repository, polluting Git and overwriting unrelated fields on other sites during `bench migrate`.

### Q10: Why should `developer_mode` always be `0` in production?
**A:** With `developer_mode: 1`, saving a DocType or Report in the browser attempts to modify JSON files directly inside `apps/` on disk, and error responses expose detailed Python stack frames to users.

---

## 2. Server Controllers, ORM & Hooks (Q11–Q20)

### Q11: What is the exact hook execution sequence during `doc.insert()` vs `doc.submit()`?
**A:** `insert()`: `before_insert` $\rightarrow$ `before_naming` / `autoname` $\rightarrow$ `before_validate` $\rightarrow$ `validate` $\rightarrow$ `before_save` $\rightarrow$ SQL `INSERT` $\rightarrow$ `after_insert` $\rightarrow$ `on_update` $\rightarrow$ `on_change`.
`submit()`: `before_validate` $\rightarrow$ `validate` $\rightarrow$ `before_submit` $\rightarrow$ SQL `UPDATE (docstatus=1)` $\rightarrow$ `on_update` $\rightarrow$ `on_submit` $\rightarrow$ `on_change`.

### Q12: Why is setting `self.total = 500` inside `on_update()` a bug?
**A:** `on_update()` fires **after** the SQL `INSERT`/`UPDATE` has already executed. Mutating `self` in `on_update` updates only the in-memory Python instance and never persists to MariaDB unless `db_set` is called. Derived values should always be computed in `validate()` or `before_save()`.

### Q13: Why must you NEVER call `frappe.db.commit()` inside `validate()` or `on_submit()`?
**A:** Frappe wraps each HTTP request and background job in an atomic transaction. Calling `frappe.db.commit()` mid-lifecycle splits that transaction; if a downstream `doc_event` throws `frappe.ValidationError`, earlier partial writes remain committed in MariaDB instead of rolling back cleanly.

### Q14: What is the security difference between `frappe.get_list()` and `frappe.get_all()`?
**A:** `frappe.get_list()` enforces Role Permissions, `if_owner`, User Permissions, and `permission_query_conditions` hooks. `frappe.get_all()` bypasses all permission checks (system privilege). User-facing `@frappe.whitelist()` endpoints must use `frappe.get_list()`.

### Q15: Why prefer `frappe.qb` (PyPika Query Builder) over raw `frappe.db.sql`?
**A:** `frappe.qb` constructs parameterized ASTs that prevent SQL injection structurally, handles identifier quoting safely, and compiles cleanly to both **MariaDB** and **PostgreSQL** dialects.

### Q16: When using `frappe.db.set_value()`, what standard controller features are skipped?
**A:** Direct `frappe.db.set_value()` runs a raw `UPDATE` SQL query, bypassing `validate()`, `before_save()`, `on_update()`, `doc_events`, and `Version` audit-trail creation.

### Q17: Compare `doc_events` vs `override_doctype_class` in `hooks.py`.
**A:** `doc_events` composes cleanly across multiple apps (every app's hooked function executes in order). `override_doctype_class` replaces the Python controller class itself—if two apps override the same DocType without dynamic chaining, the last app wins. Prefer `doc_events` whenever lifecycle hooks suffice, and always call `super()` inside `override_doctype_class`.

### Q18: Why is registering heavy logic under `doc_events["*"]` dangerous?
**A:** Wildcard `"*"` hooks fire on **every** DocType insert/save across the framework—including high-frequency internal logs (`Error Log`, `Version`, `Activity Log`, `Access Log`). Always exit early on excluded system DocTypes and keep wildcard handlers fast.

### Q19: How do you check whether a specific field actually changed during `before_save()` or `on_update()`?
**A:** Call `self.has_value_changed("status")` or compare against `self.get_doc_before_save()`.

### Q20: How do you safely rename a Document's primary key (`name`) across a Frappe database?
**A:** Call `frappe.rename_doc(doctype, old_name, new_name)`. Frappe automatically updates the primary row plus every referencing `Link` and `Dynamic Link` column across all tables.

---

## 3. Client Scripting, Reports & Frappe UI (Q21–Q30)

### Q21: In `frappe.ui.form.on`, when do `setup(frm)` vs `refresh(frm)` fire?
**A:** `setup(frm)` fires once when the form controller initializes (best for registering `frm.set_query()` Link filters). `refresh(frm)` fires on every initial load, reload, save, submit, and cancel (best for `frm.add_custom_button()` and visibility toggles).

### Q22: What is the difference between `frm.call()` and `frappe.call()`?
**A:** `frappe.call()` invokes a module-level `@frappe.whitelist()` function path. `frm.call()` invokes a `@frappe.whitelist()` method defined on the Document controller class itself, automatically serializing unsaved `frm.doc` changes and syncing updated server fields back into the browser form.

### Q23: How do you handle Child Table field events in JavaScript?
**A:** Register `frappe.ui.form.on("<ChildDocTypeName>", { <fieldname>(frm, cdt, cdn) { const row = locals[cdt][cdn]; ... } })` alongside the parent form script. Also listen to `<table_fieldname>_add` and `<table_fieldname>_remove`.

### Q24: Why does Frappe provide the `flt()` JavaScript helper?
**A:** `flt(val, precision)` converts falsy/string inputs cleanly to floats, avoids `NaN` propagation on empty inputs, and handles currency precision rounding cleanly.

### Q25: What must you configure in `frappe.listview_settings` if `get_indicator(doc)` checks a field not displayed as a column?
**A:** Add that fieldname to `add_fields: [...]` in `frappe.listview_settings["<DocType>"]`, otherwise Desk omits it from the List View API `SELECT` query.

### Q26: What tuple does a Python Script Report's `execute(filters)` return?
**A:** `(columns, data, message, chart, report_summary)`.

### Q27: How do you prevent multi-minute Script Reports from hitting Nginx gateway timeouts?
**A:** Enable `"prepared_report": 1` on the Report metadata so Frappe executes `execute(filters)` asynchronously in an RQ background worker and saves the snapshot for instant Desk viewing.

### Q28: What happens if you omit `no_cache = 1` in an authenticated `www/<route>.py` portal controller?
**A:** Frappe's website page cache stores the rendered HTML in Redis and can leak User A's personalized portal page to User B.

### Q29: How does **Doppio** + `frappe-react-sdk` / `frappe-ui` eliminate CORS issues for modern SPAs?
**A:** Vite proxies `/api` and `/socket.io` same-origin during local development, and in production the SPA compiles directly into `app/public/<spa>/` served via `www/<spa>.html` with `window.csrf_token` injected dynamically (`no_cache = 1`) and `website_route_rules` handling deep history URLs.

### Q30: Why can `wkhtmltopdf` break modern CSS Grid/Flexbox layouts or fail to load `/files/logo.png` in Docker?
**A:** `wkhtmltopdf` runs an outdated Qt WebKit engine lacking full CSS Grid/gap support, and resolves relative image URLs via `host_name` in `site_config.json`. Setting `host_name` and using Table/Bootstrap layouts—or switching to Frappe's WeasyPrint **Print Designer**—solves both.

---

## 4. Security, Permissions & REST APIs (Q31–Q40)

### Q31: How do Role Permissions and Perm Levels (`0–9`) differ?
**A:** Role Permissions control document-level actions (`read`, `write`, `create`, `submit`, `cancel`, `delete`). Perm Levels control visibility and editability of individual fields within that document across both Desk UI and `/api/resource` JSON payloads.

### Q32: Why is implementing `permission_query_conditions` without `has_permission` incomplete and insecure?
**A:** `permission_query_conditions` only filters list queries (`frappe.get_list`). A user knowing or guessing a record ID can still open `/api/resource/<DocType>/<name>` directly unless `has_permission` also denies direct document access.

### Q33: Why must SQL conditions returned by `permission_query_conditions` always table-qualify columns (`` `tabDocType`.col ``) and call `frappe.db.escape()`?
**A:** Table qualification prevents `ambiguous column` SQL errors when `get_list` joins Child Tables, and `frappe.db.escape()` prevents SQL injection on interpolated usernames/attributes.

### Q34: How does Frappe's `DocShare` work?
**A:** `DocShare` (`frappe.share.add_docshare`) grants per-record `read`/`write`/`share` permissions to specific users without granting global Role access to all records of that DocType.

### Q35: What is the difference between Session Cookie (`sid`), API Key/Secret (`token key:secret`), and OAuth 2.0 Bearer auth?
**A:** Cookies (`sid`) authenticate browser users and require `X-Frappe-CSRF-Token` on mutations. `Authorization: token key:secret` authenticates headless backend integrations statelessly (no CSRF). OAuth 2.0 Bearer tokens (`OAuth Client`) provide delegated user authorization for mobile and third-party apps.

### Q36: How should an external webhook endpoint (`@frappe.whitelist(allow_guest=True)`) verify HMAC-SHA256 signatures safely?
**A:** Read raw untouched HTTP request bytes via `frappe.request.get_data()` (never `frappe.form_dict`), compute the HMAC-SHA256 digest using `get_decrypted_password()` secret, compare using constant-time `hmac.compare_digest()`, enforce idempotency on `event_id`, and enqueue heavy processing with `enqueue_after_commit=True`.

### Q37: How does Frappe protect confidential `Password` fields and private uploaded files?
**A:** `Password` fields are Fernet-encrypted using `site_config.json`'s `encryption_key` in `tab__Auth` and retrieved via `get_decrypted_password()`. Private attachments (`is_private=1`) are permission-checked by Python and streamed directly from disk by Nginx via **`X-Accel-Redirect`**.

### Q38: How does `User Permission` simplify multi-branch or multi-company isolation?
**A:** Assigning a `User Permission` (`Allow: Branch`, `For Value: Hyderabad`) automatically injects SQL `WHERE` restrictions and validates writes on *every* DocType containing a `Link` field to `Branch`—with zero custom Python code.

### Q39: Why must `@frappe.whitelist()` methods call `doc.check_permission()` or `frappe.has_permission(..., throw=True)` when using `frappe.get_doc()` or `frappe.db.set_value()`?
**A:** Calling `frappe.get_doc()` / `frappe.db.set_value()` in Python does not enforce Role Permissions automatically. Without explicit permission checks, any logged-in user hitting `/api/method/...` could mutate unauthorized documents.

### Q40: What does `@rate_limit(limit=5, seconds=60)` use under the hood?
**A:** It uses Frappe's Redis-backed fixed/sliding counter per IP/user inside `frappe.rate_limiter` to return `429 Too Many Requests` when exceeded.

---

## 5. Queues, Migrations & Production DevOps (Q41–Q50)

### Q41: Why is `enqueue_after_commit=True` mandatory when calling `frappe.enqueue()` inside `on_submit()` or `after_insert()`?
**A:** Without `enqueue_after_commit=True`, the RQ background worker frequently starts before Gunicorn commits the SQL transaction, resulting in `DoesNotExistError` or stale reads—and phantom background execution even if the HTTP request rolls back.

### Q42: What happens if you update `scheduler_events` in `hooks.py` without running `bench migrate`?
**A:** Frappe's `bench schedule` process reads schedules from the `tabScheduled Job Type` SQL table rather than importing `hooks.py` dynamically every tick; newly added cron jobs will not run until `bench migrate` syncs them.

### Q43: How does `frappe.publish_realtime(..., after_commit=True)` reach the browser?
**A:** Python publishes an event JSON payload to Redis Pub/Sub; the Node.js Socket.IO service (`:9000`) subscribes to that Redis channel and emits the event over WebSockets (proxied through Nginx `/socket.io`) to matching authenticated user/document rooms.

### Q44: Explain the exact 5-step execution order of `bench migrate`.
**A:** 1) `before_migrate` hooks $\rightarrow$ 2) `[pre_model_sync]` patches (`patches.txt`) $\rightarrow$ 3) Model Sync (`ALTER`/`CREATE TABLE` from DocType JSONs) $\rightarrow$ 4) `[post_model_sync]` patches $\rightarrow$ 5) Fixture imports, `Scheduled Job Type` sync, `after_migrate` hooks, and cache clear.

### Q45: How do you write migration patches that don't crash on future fresh site installations?
**A:** Guard legacy schema reads with `if not frappe.db.has_column("DocType", "old_col"): return`, call `frappe.reload_doc()` when touching ORM models, keep patches self-contained (avoid importing mutable app helpers), and chunk massive `UPDATE`s in batches of 1,000–5,000 rows.

### Q46: Why must `redis_cache` and `redis_queue` NEVER share an instance configured with `allkeys-lru` eviction?
**A:** Under memory pressure, `allkeys-lru` evicts arbitrary keys—including queued RQ background jobs and scheduler state! `redis_cache` should use `allkeys-lru`, while `redis_queue` must use **`noeviction`** with AOF persistence.

### Q47: In `frappe_docker` / Kubernetes, why must `scheduler` stay at `replicas: 1` and `bench migrate` run as a pre-deploy Job?
**A:** Multiple `scheduler` replicas would enqueue duplicate cron runs simultaneously. Running `bench migrate` inside multi-replica `backend` Gunicorn pods causes concurrent DDL lock collisions against MariaDB; running it once in an init/pre-upgrade Job guarantees clean serialized migration.

### Q48: How do you diagnose an N+1 query bottleneck in a slow Frappe endpoint?
**A:** Toggle **Recorder** (`/app/recorder`), execute the slow request once, stop Recorder, sort captured requests by SQL count/duration, identify repeated duplicate queries (`Count > 1`), and refactor loop queries into `frappe.qb` JOINs, `IN (...)` batch fetches, and `frappe.cache()`.

### Q49: Why does `FrappeTestCase` require `allow_tests: true` in `site_config.json`, and what must `tearDown()` reset after permission tests?
**A:** `allow_tests: true` acts as a safety lock preventing `bench run-tests` from running against live production databases. Any test calling `frappe.set_user(...)` must restore `frappe.set_user("Administrator")` in `tearDown()` so subsequent tests aren't left running as the restricted user.

### Q50: What three artifacts must always be preserved together for a complete Frappe disaster recovery backup?
**A:** 1) The MariaDB/PostgreSQL SQL dump, 2) Both `public/files` and `private/files` tarballs (`bench backup --with-files`), and 3) `site_config.json` (specifically `encryption_key` needed to decrypt `tab__Auth` passwords and secrets).
