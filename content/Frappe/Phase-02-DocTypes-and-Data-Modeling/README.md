# Phase 2: DocTypes and Data Modeling

## What You'll Learn

Master Frappe's core data modeling engine. You will learn how to choose between Standard, Single, Child Table, Tree, and Virtual DocTypes, implement immutable accounting state machines using Submittable DocTypes, design robust `autoname` patterns, and customize upstream apps safely with Custom Fields and exported Fixtures.

## Learning Objectives

- Model relational, hierarchical, singleton, and external-API entities using DocType flags (`istable`, `issingle`, `is_tree`, `is_virtual`, `is_submittable`).
- Configure Frappe field types (`Link`, `Dynamic Link`, `Table`, `Currency`, `Attach`), indexing, and Naming Series patterns.
- Extend core DocTypes cleanly via Custom Fields, Property Setters, and `bench export-fixtures` without modifying upstream apps.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Standard-Single-and-Child-DocTypes.md](01-Standard-Single-and-Child-DocTypes.md) | Standard, Single, Child Table, Tree, Virtual & Submittable DocTypes (`docstatus`) | 1 day |
| [02-Field-Types-Naming-Series-and-Permissions.md](02-Field-Types-Naming-Series-and-Permissions.md) | Link, Dynamic Link, Table MultiSelect, `autoname` rules, DB indexes & schema columns | 1 day |
| [03-Customize-Form-Custom-Fields-and-Fixtures.md](03-Customize-Form-Custom-Fields-and-Fixtures.md) | Custom Fields, Property Setters, `fixtures` in `hooks.py`, `bench export-fixtures` | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 3: Server-Side Controllers and ORM](../Phase-03-Server-Side-Controllers-and-ORM/README.md)
