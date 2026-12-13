# Phase 10: Production Deployment and DevOps

## What You'll Learn

Operate Frappe applications reliably in production on bare-metal VMs or cloud-native Kubernetes/Docker clusters. You will configure **Nginx + Gunicorn + Supervisor + Redis + MariaDB**, build immutable custom-app images using **`frappe_docker`**, automate encrypted off-site backups, and diagnose slow SQL/N+1 bottlenecks using Frappe **Recorder** and **`frappe.cache()`**.

## Learning Objectives

- Architect bare-metal production stacks (`bench setup production`) separating Redis Cache (LRU eviction) from Redis Queue (persistent no-eviction).
- Build and deploy custom Frappe apps cleanly with `frappe_docker` (`Containerfile`, `frontend` vs `backend` vs `websocket` vs `queue` containers, `configurator` init job).
- Profile slow requests with Frappe **Recorder**, optimize `MariaDB` InnoDB buffers, and execute verified S3 backup/restore disaster recovery drills.

## Topics

| File | Topic | Time |
|------|-------|------|
| [01-Production-Architecture-Nginx-Gunicorn-Supervisor.md](01-Production-Architecture-Nginx-Gunicorn-Supervisor.md) | Nginx, Gunicorn tuning, Supervisor worker pools, Redis Cache vs Queue separation, MariaDB tuning | 1 day |
| [02-Docker-Frappe-Docker-and-Kubernetes-Deployment.md](02-Docker-Frappe-Docker-and-Kubernetes-Deployment.md) | `frappe_docker`, multi-stage custom app builds, `apps.json`, Kubernetes/Compose microservices | 1 day |
| [03-Observability-Backups-and-Performance-Tuning.md](03-Observability-Backups-and-Performance-Tuning.md) | `bench backup`, S3 off-site snapshots, Frappe `Recorder` & `Monitor`, N+1 & cache invalidation | 1 day |

## Estimated Time

3 days

## Next Step

→ [Capstone Projects](../Projects/01-Multi-Tenant-SaaS-Helpdesk-App.md)
