# Phase 8: Custom Reports, Web Portal, and Frappe UI

## What You'll Learn

Build executive financial reports, public-facing SSR customer portals, and decoupled modern React/Vue SPAs backed by Frappe. You will write Python **Script Reports** with KPI summary cards and charts, expose Jinja2 web pages inside `www/`, configure **Web Forms**, and integrate **Frappe UI** / **`frappe-react-sdk`** with Vite.

## Learning Objectives

- Choose accurately between Report Builder, Query Reports, and Python Script Reports (`execute(filters)`).
- Build dynamic portal routes under `www/` using `get_context(context)` and publish customer-facing Web Forms.
- Architect decoupled Vite + Vue/React applications (`doppio`, `frappe-ui`, `frappe-react-sdk`) with seamless CSRF & build integration into Frappe's `www/` + `public/` pipeline.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Script-Reports-Query-Reports-and-Charts.md](01-Script-Reports-Query-Reports-and-Charts.md) | Script Report `execute()`, columns/data/chart/summary tuple, JS filters, Excel export | 1 day |
| [02-Website-Portal-Jinja-and-Web-Forms.md](02-Website-Portal-Jinja-and-Web-Forms.md) | `www/` directory routing, `get_context`, `web_include_js`, Portal menus, Web Forms | 1 day |
| [03-Modern-Frontends-with-Frappe-UI-and-Doppio.md](03-Modern-Frontends-with-Frappe-UI-and-Doppio.md) | `doppio`, `frappe-ui`, `frappe-react-sdk`, Vite dev proxy, production SPA serving inside Frappe | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 9: Testing, Schema Migrations and Patches](../Phase-09-Testing-Schema-Migrations-and-Patches/README.md)
