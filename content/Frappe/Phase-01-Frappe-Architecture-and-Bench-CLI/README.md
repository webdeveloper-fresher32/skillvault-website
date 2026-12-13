# Phase 1: Frappe Architecture and Bench CLI

## What You'll Learn

Understand why **Frappe Framework** powers enterprise systems like ERPNext with dramatically less boilerplate than traditional web frameworks. You will master Frappe's metadata-driven **DocType** engine, learn how **Bench CLI** orchestrates Python virtual environments, Node asset bundlers, and multi-tenant sites, and dissect the exact anatomy of a Frappe app.

## Learning Objectives

- Contrast metadata-driven application development in Frappe against traditional ORM + controller + view stacks (Django, Spring Boot, Rails).
- Initialize a Frappe workspace (`bench`), create isolated multi-tenant sites, and manage apps across sites.
- Navigate a custom Frappe app's directory structure, `hooks.py`, `modules.txt`, and `patches.txt`.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Metadata-Driven-Architecture-and-MVC.md](01-Metadata-Driven-Architecture-and-MVC.md) | DocTypes as single source of truth, JSON metadata, MVC mapping, Desk vs Web layers | 1 day |
| [02-Bench-CLI-and-Multi-Tenant-Site-Setup.md](02-Bench-CLI-and-Multi-Tenant-Site-Setup.md) | `bench init`, sites, `site_config.json`, `common_site_config.json`, `Procfile`, CLI diagnostics | 1 day |
| [03-Directory-Structure-and-App-Lifecycle.md](03-Directory-Structure-and-App-Lifecycle.md) | Frappe app anatomy, `hooks.py`, module mapping, installing/uninstalling apps safely | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 2: DocTypes and Data Modeling](../Phase-02-DocTypes-and-Data-Modeling/README.md)
