# Frappe Framework & ERPNext Mastery Curriculum — Complete Zero-to-Hero Guide

Welcome to the **Frappe Framework Mastery Curriculum**, the production-grade engineering guide to building full-stack, metadata-driven enterprise web applications, SaaS platforms, and custom ERPNext extensions with Python, MariaDB/PostgreSQL, Redis, and JavaScript.

---

## 🏗️ Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                        FRAPPE FRAMEWORK ARCHITECTURE                        │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                          CLIENT & DESK LAYER                          │  │
│  │      (Desk Admin SPA • Web Portal / Jinja2 • Frappe UI / React)       │  │
│  │                                                                       │  │
│  │   Form Scripts (`frm`)  •  List Views  •  Web Forms  •  Socket.IO     │  │
│  └──────────────────────────┬─────────────────────────┬──────────────────┘  │
│                             │ HTTP REST / RPC         │ WebSocket           │
│                             ▼                         ▼                     │
│  ┌───────────────────────────────────┐ ┌─────────────────────────────────┐  │
│  │         NGINX REVERSE PROXY       │ │     NODE.JS SOCKET.IO BRIDGE    │  │
│  │    (Static Assets + Routing)      │ │   (Realtime Events & Progress)  │  │
│  └──────────────────┬────────────────┘ └────────────────┬────────────────┘  │
│                     ▼                                   │                   │
│  ┌───────────────────────────────────┐                  │                   │
│  │       GUNICORN WSGI SERVER        │                  │                   │
│  │      (Python App Workers)         │                  │                   │
│  │                                   │                  │                   │
│  │  • Metadata Engine (DocTypes)     │                  │                   │
│  │  • Document Controllers & ORM     │                  │                   │
│  │  • `hooks.py` Event Bus           │                  │                   │
│  │  • RBAC & Row-Level Security      │                  │                   │
│  └────────┬─────────────────┬────────┘                  │                   │
│           │                 │                           │                   │
│           ▼                 ▼                           ▼                   │
│  ┌─────────────────┐ ┌───────────────────────────────────────────────────┐  │
│  │ MariaDB /       │ │           REDIS CLUSTER (3 ROLES)                 │  │
│  │ PostgreSQL      │ │  • Cache (Metadata, Sessions, Bootinfo)           │  │
│  │                 │ │  • Queue (RQ Workers: short, default, long)       │  │
│  │ `tab<DocType>`  │ │  • Pub/Sub (Scheduler & Realtime Event Bus)       │  │
│  └─────────────────┘ └───────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 📚 Complete Learning Path

| Phase | Title | Core Concepts | Files |
|-------|-------|---------------|-------|
| **01** | [Frappe Architecture & Bench CLI](Phase-01-Frappe-Architecture-and-Bench-CLI/README.md) | Metadata-driven MVC, Bench CLI, multi-tenant site isolation, app directory structure, `hooks.py` | 3 Lessons |
| **02** | [DocTypes & Data Modeling](Phase-02-DocTypes-and-Data-Modeling/README.md) | Standard, Single, Child, Virtual & Tree DocTypes; Submittable lifecycle; Link/Dynamic Link; Custom Fields & Fixtures | 3 Lessons |
| **03** | [Server-Side Controllers & ORM](Phase-03-Server-Side-Controllers-and-ORM/README.md) | `Document` lifecycle hooks, `frappe.get_doc`, `frappe.get_list` vs `get_all`, `frappe.qb` PyPika Query Builder, `doc_events` & overrides | 3 Lessons |
| **04** | [Client-Side Scripting & Desk UI](Phase-04-Client-Side-Scripting-and-Desk-UI/README.md) | `frappe.ui.form.on`, `frm` API, child table triggers, `Dialog`, `listview_settings`, esbuild bundling, Jinja Print Formats | 3 Lessons |
| **05** | [REST APIs, RPC & Authentication](Phase-05-REST-APIs-RPC-and-Authentication/README.md) | `@frappe.whitelist()`, `/api/resource`, API Key/Secret tokens, OAuth2, CSRF protection, HMAC-verified Webhooks | 3 Lessons |
| **06** | [Background Jobs, Scheduler & Realtime](Phase-06-Background-Jobs-Scheduler-and-Realtime/README.md) | `frappe.enqueue`, RQ queues (`short`/`default`/`long`), `enqueue_after_commit`, cron `scheduler_events`, `publish_realtime` | 3 Lessons |
| **07** | [Security, Permissions & Multi-Tenancy](Phase-07-Security-Permissions-and-Multi-Tenancy/README.md) | RBAC, Perm Levels, `DocShare`, User Permissions, `permission_query_conditions`, `has_permission`, Fernet secrets | 3 Lessons |
| **08** | [Custom Reports, Web Portal & Frappe UI](Phase-08-Custom-Reports-Web-Portal-and-Frappe-UI/README.md) | Script Reports, Query Reports, `www/` Jinja portal pages, Web Forms, decoupled Vue/React SPAs (`frappe-ui` / `frappe-react-sdk`) | 3 Lessons |
| **09** | [Testing, Schema Migrations & Patches](Phase-09-Testing-Schema-Migrations-and-Patches/README.md) | `FrappeTestCase`, `test_records.json`, mocking, `bench migrate`, pre/post-model-sync patches, idempotent migrations | 2 Lessons |
| **10** | [Production Deployment & DevOps](Phase-10-Production-Deployment-and-DevOps/README.md) | Nginx + Gunicorn + Supervisor, `frappe_docker` & Kubernetes, S3 backups, `Recorder` SQL profiling & caching | 3 Lessons |

---

## 🛠️ Capstone Projects

- **[Project 1: Multi-Tenant SaaS Helpdesk App](Projects/01-Multi-Tenant-SaaS-Helpdesk-App.md)**: Build an end-to-end SLA-tracked support ticketing application with Child Table audit logs, `doc_events` auto-assignment, Customer Portal routes, and live Socket.IO alerts.
- **[Project 2: Order-to-Cash Workflow & Payment Webhook](Projects/02-Order-to-Cash-Workflow-and-Payment-Webhook.md)**: Implement Submittable sales & payment ledger DocTypes, atomic rollback handling, HMAC-SHA256 Razorpay/Stripe webhook ingestion, and background PDF invoicing.
- **[Project 3: Decoupled React Analytics Dashboard with Frappe Backend](Projects/03-Decoupled-React-Dashboard-with-Frappe-Backend.md)**: Pair a modern React/Vite SPA with whitelisted Frappe RPC endpoints, Script Report aggregations, row-level User Permissions, and Docker deployment.

---

## ⚡ Quick Reference & Interview Prep

- **[Frappe Framework Cheatsheet](Quick-Reference/Cheatsheet.md)**: High-density reference for `bench` commands, Document lifecycle execution order, `frappe.db` & `frappe.qb`, Client Form APIs, `hooks.py` directives, and REST endpoints.
- **[Frappe Master Interview Q&A](Quick-Reference/Interview-QA.md)**: 50 in-depth architectural questions and senior-level answers covering metadata internals, multi-tenancy, permissions, queues, migrations, and scaling.
