# Phase 9: Testing, Schema Migrations, and Patches

## What You'll Learn

Ensure zero regressions and zero-downtime database schema upgrades across production releases. You will write automated unit and integration tests using `FrappeTestCase` / `IntegrationTestCase`, isolate side effects with `unittest.mock`, trace the exact execution sequence of `bench migrate`, and author rock-solid idempotent pre- and post-model-sync migration patches.

## Learning Objectives

- Author deterministic test suites (`test_<doctype>.py`) with `FrappeTestCase`, fixture setup, `frappe.set_user()`, and `bench run-tests`.
- Understand `bench migrate`'s exact order: `[pre_model_sync]` patches $\rightarrow$ DocType schema sync $\rightarrow$ `[post_model_sync]` patches $\rightarrow$ Fixtures $\rightarrow$ `after_migrate`.
- Write safe, resumable, idempotent schema and data migration scripts handling edge cases cleanly.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Unit-and-Integration-Testing-with-FrappeTestCase.md](01-Unit-and-Integration-Testing-with-FrappeTestCase.md) | `FrappeTestCase`, `IntegrationTestCase`, `frappe.set_user`, mocking external APIs, `bench run-tests` | 1 day |
| [02-Database-Migrations-and-Writing-Patches.md](02-Database-Migrations-and-Writing-Patches.md) | `bench migrate` order, `patches.txt`, `[pre_model_sync]` vs `[post_model_sync]`, `frappe.reload_doc` | 1 day |

## Estimated Time

2 days

## Next Phase

→ [Phase 10: Production Deployment and DevOps](../Phase-10-Production-Deployment-and-DevOps/README.md)
