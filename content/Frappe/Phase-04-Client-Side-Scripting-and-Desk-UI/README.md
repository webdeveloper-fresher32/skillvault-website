# Phase 4: Client-Side Scripting and Desk UI

## What You'll Learn

Build responsive, ergonomic Desk interfaces using Frappe's JavaScript APIs. You will master Form Scripts (`frappe.ui.form.on`), dynamic Link dropdown filtering (`set_query`), Child Table grid triggers, custom List View indicators & bulk actions, interactive `frappe.ui.Dialog` modals, esbuild asset bundling, and Jinja2 Print Formats.

## Learning Objectives

- Implement clean `frappe.ui.form.on` lifecycle scripts (`setup`, `refresh`, field triggers, child row calculations).
- Customize List Views (`frappe.listview_settings`), modal dialogs, and RPC calls (`frm.call` / `frappe.call`).
- Bundle JavaScript/CSS assets cleanly with `bench build` (`esbuild`), build custom Desk Pages, and style PDF Print Formats.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Form-Scripts-and-Client-Lifecycle.md](01-Form-Scripts-and-Client-Lifecycle.md) | `frappe.ui.form.on`, `frm` methods, `set_query`, child table triggers, `add_custom_button` | 1 day |
| [02-List-View-Dialogs-and-UI-APIs.md](02-List-View-Dialogs-and-UI-APIs.md) | `frappe.listview_settings`, `frappe.ui.Dialog`, `frappe.prompt`, `frappe.call` vs `frm.call` | 1 day |
| [03-Bundling-Assets-and-Custom-Pages.md](03-Bundling-Assets-and-Custom-Pages.md) | `public/js` esbuild bundles, `doctype_js`, Custom Desk Pages, Jinja2 + WeasyPrint Print Formats | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 5: REST APIs, RPC and Authentication](../Phase-05-REST-APIs-RPC-and-Authentication/README.md)
