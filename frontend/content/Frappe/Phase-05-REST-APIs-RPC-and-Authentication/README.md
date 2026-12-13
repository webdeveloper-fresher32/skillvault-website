# Phase 5: REST APIs, RPC, and Authentication

## What You'll Learn

Expose secure, production-ready HTTP APIs from your Frappe backend for mobile apps, SPAs, and B2B partner integrations. You will master Frappe's auto-generated Resource REST API (`/api/resource`), typed `@frappe.whitelist()` RPC endpoints (`/api/method`), API Key/Secret token authentication, OAuth 2.0 Bearer flows, CSRF rules, and HMAC-verified inbound/outbound webhooks.

## Learning Objectives

- Query, filter, paginate, and mutate DocTypes securely via `/api/resource/<DocType>` and `@frappe.whitelist()` methods.
- Enforce strict argument validation, type checking, and guest restrictions (`allow_guest`) on public RPC endpoints.
- Configure Token Auth (`Authorization: token key:secret`), OAuth 2.0 clients, Rate Limiting, and cryptographically signed Webhooks.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Whitelisted-Methods-and-Resource-API.md](01-Whitelisted-Methods-and-Resource-API.md) | `/api/resource`, `@frappe.whitelist()`, `allow_guest`, type hints & strict validation | 1 day |
| [02-Authentication-Token-Auth-and-OAuth2.md](02-Authentication-Token-Auth-and-OAuth2.md) | Session cookies, CSRF token, API Key/Secret tokens, OAuth2 Bearer, rate limiting | 1 day |
| [03-Webhooks-and-External-Integrations.md](03-Webhooks-and-External-Integrations.md) | Outbound Webhooks, inbound `frappe.request.data`, HMAC-SHA256 verification, idempotency | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 6: Background Jobs, Scheduler and Realtime](../Phase-06-Background-Jobs-Scheduler-and-Realtime/README.md)
