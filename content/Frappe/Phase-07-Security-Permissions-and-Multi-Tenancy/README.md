# Phase 7: Security, Permissions, and Multi-Tenancy

## What You'll Learn

Implement enterprise-grade access control from broad Role matrices down to dynamic SQL row-level security. You will master Frappe's Role Permission Manager & Perm Levels, `DocShare`, User Permissions for multi-company isolation, `permission_query_conditions` & `has_permission` hooks, encrypted `Password` storage, and multi-tenant site hardening.

## Learning Objectives

- Configure Roles, Perm Levels (0–9), `if_owner` rules, and Submittable Submit/Cancel/Amend permissions accurately.
- Enforce dynamic SQL row-level isolation across branches, departments, or tenants using User Permissions and `permission_query_conditions`.
- Audit and eliminate common Frappe security anti-patterns (`ignore_permissions=True` leaks, XSS in HTML fields, plaintext secrets vs `get_decrypted_password`).

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Role-Based-Permissions-and-DocShare.md](01-Role-Based-Permissions-and-DocShare.md) | Roles, Perm Levels, `if_owner`, Submit/Cancel permissions, `DocShare`, `ignore_permissions` pitfalls | 1 day |
| [02-User-Permissions-and-Row-Level-Security.md](02-User-Permissions-and-Row-Level-Security.md) | `User Permission` scoping, `permission_query_conditions` SQL clauses, `has_permission` hooks | 1 day |
| [03-Multi-Tenant-Isolation-and-Security-Hardening.md](03-Multi-Tenant-Isolation-and-Security-Hardening.md) | DNS multi-tenancy, Fernet `__Auth` secrets, SQLi/XSS protection, audit logging | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 8: Custom Reports, Web Portal and Frappe UI](../Phase-08-Custom-Reports-Web-Portal-and-Frappe-UI/README.md)
