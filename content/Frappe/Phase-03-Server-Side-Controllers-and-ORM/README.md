# Phase 3: Server-Side Controllers and ORM

## What You'll Learn

Master server-side Python business logic in Frappe. You will trace the exact execution sequence of `Document` lifecycle hooks, write clean and SQL-injection-proof queries using `frappe.get_list`, `frappe.get_all`, and the PyPika-backed `frappe.qb` Query Builder, and cleanly extend external DocTypes using `doc_events` and `override_doctype_class`.

## Learning Objectives

- Implement business validations, computed fields, and atomic transactions across `validate`, `before_save`, `on_update`, `on_submit`, and `on_cancel`.
- Understand when to use `frappe.get_list` (RBAC-enforced) vs `frappe.get_all` (system bypass) vs `frappe.qb` (high-performance joins).
- Hook into external DocType events cleanly in `hooks.py` and properly compose `override_doctype_class` extensions.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Document-Lifecycle-Hooks-and-Controllers.md](01-Document-Lifecycle-Hooks-and-Controllers.md) | `Document` class, exact hook order, `insert` vs `save` vs `submit`, `flags`, `get_doc_before_save` | 1 day |
| [02-Frappe-Database-API-and-Query-Builder.md](02-Frappe-Database-API-and-Query-Builder.md) | `frappe.db` shortcuts, `get_list` vs `get_all`, `frappe.qb` Query Builder, transaction safety | 1 day |
| [03-Hooks-Doc-Events-and-Override-Patterns.md](03-Hooks-Doc-Events-and-Override-Patterns.md) | `doc_events`, `override_doctype_class`, `override_whitelisted_methods`, extending apps safely | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 4: Client-Side Scripting and Desk UI](../Phase-04-Client-Side-Scripting-and-Desk-UI/README.md)
