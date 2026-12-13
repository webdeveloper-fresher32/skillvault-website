# Phase 6: Background Jobs, Scheduler, and Realtime

## What You'll Learn

Offload slow work out of Gunicorn HTTP threads and stream live updates back to the browser. You will master Redis Queue (`frappe.enqueue`), prevent transaction race conditions with `enqueue_after_commit=True`, build reliable `scheduler_events` cron tasks, and push real-time progress bars and alerts via Socket.IO.

## Learning Objectives

- Dispatch work cleanly across Frappe's `short`, `default`, and `long` RQ queues with job deduplication (`job_id`) and timeouts.
- Eliminate race conditions between DB transactions and worker processes using `enqueue_after_commit=True`.
- Register cron/periodic jobs in `hooks.py` (`scheduler_events`), monitor `Scheduled Job Log`, and push real-time events via `frappe.publish_realtime`.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Redis-Queues-and-Frappe-Enqueue.md](01-Redis-Queues-and-Frappe-Enqueue.md) | `frappe.enqueue`, `short`/`default`/`long` RQ queues, `enqueue_after_commit`, `job_id` dedup | 1 day |
| [02-Scheduler-Events-and-Cron-Jobs.md](02-Scheduler-Events-and-Cron-Jobs.md) | `scheduler_events` (`all`, `hourly`, `daily`, `cron`), `Scheduled Job Type` & `Log` | 1 day |
| [03-SocketIO-Realtime-and-Notifications.md](03-SocketIO-Realtime-and-Notifications.md) | `frappe.publish_realtime`, `publish_progress`, Socket.IO Redis bridge, Email & Desk Notifications | 1 day |

## Estimated Time

3 days

## Next Phase

→ [Phase 7: Security, Permissions and Multi-Tenancy](../Phase-07-Security-Permissions-and-Multi-Tenancy/README.md)
