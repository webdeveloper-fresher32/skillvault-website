# Bench CLI and Multi-Tenant Site Setup

> "`bench` is to Frappe what `docker compose` + `poetry` + `alembic` combined are to a Python microservice—it provisions runtimes, manages apps, hosts isolated multi-tenant sites, and runs background workers."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Managing Shared Code Across Isolated Databases

Consider a SaaS accounting vendor serving 50 corporate clients on a single VM or cluster. Each client needs:
- Completely isolated business data (separate database + separate uploaded file storage).
- Potentially different installed custom apps (Client A uses `erpnext` + `fleet_management`, while Client B uses `erpnext` + `healthcare`).
- Zero code duplication of the underlying Python frameworks (`frappe`, `erpnext`).

Without an orchestrator, managing 50 separate virtual environments, 50 Nginx configs, and 50 worker pools becomes an operational nightmare.

#### How Bench Solves It

**Frappe Bench** (`bench` CLI) implements **1 Bench $\rightarrow$ N Apps $\rightarrow$ M Sites** multi-tenancy:
- **Apps** (`apps/`) live once on disk in a shared Python virtual environment (`env/`) and Node bundle (`sites/assets/`).
- **Sites** (`sites/`) each have their own isolated `site_config.json`, separate MariaDB/PostgreSQL database, and private file directory (`private/files` & `public/files`).

---

### Step 2: What Is It?

#### Bench Directory Anatomy

When you run `bench init my-bench`, Bench scaffolds an entire self-contained execution environment:

```text
my-bench/
├── apps/                       # Cloned Python/JS Frappe applications
│   ├── frappe/                 # Core framework (installed as editable package)
│   └── fleet_ops/              # Your custom app
├── config/                     # Generated Supervisor, Nginx & Redis configs
│   ├── redis_cache.conf
│   ├── redis_queue.conf
│   └── supervisor.conf
├── env/                        # Dedicated Python virtualenv for all apps in this bench
├── logs/                       # Worker, web, scheduler, and bench logs
├── Procfile                    # Process definitions for `bench start` (dev mode)
└── sites/
    ├── apps.txt                # Registry of Python apps installed in `env/`
    ├── common_site_config.json # Shared settings (Redis URLs, DB host, ports)
    ├── assets/                 # Compiled JS/CSS bundles served by Nginx
    └── fleet.local/            # Individual tenant site
        ├── site_config.json    # DB credentials, encryption_key, developer_mode
        ├── private/files/      # Auth-gated uploaded files & DB backups
        └── public/files/       # Publicly served media
```

---

### Step 3: Real-World Example

#### Bootstrapping a Local Development Bench

A backend engineer joining a Frappe project sets up their workspace cleanly in 4 commands:

```bash
# 1. Install Bench CLI globally via pipx (recommended)
pipx install frappe-bench

# 2. Initialize a new bench pinned to Frappe v15
bench init frappe-bench --frappe-branch version-15
cd frappe-bench

# 3. Create your custom app
bench new-app fleet_ops

# 4. Create an isolated site and install your custom app onto it
bench new-site fleet.local --admin-password admin --db-root-password root
bench --site fleet.local install-app fleet_ops
bench --site fleet.local set-config developer_mode 1
```

Now running `bench start` launches 6 coordinated processes from `Procfile`:
1. `web`: Gunicorn/Werkzeug dev server on port `8000`.
2. `socketio`: Node.js realtime WebSocket server on port `9000`.
3. `watch`: esbuild file watcher recompiling JS/CSS assets on save.
4. `schedule`: Python cron scheduler dispatcher.
5. `worker`: RQ background job worker(s).
6. `redis_cache` & `redis_queue`: Dedicated Redis instances.

---

### Step 4: How Does It Work?

#### Multi-Tenant Request & Config Resolution

Frappe merges configuration in a strict **two-tier hierarchy**:
1. **`sites/common_site_config.json`** — defines infrastructure shared by every site in the bench (`webserver_port`, `redis_cache`, `redis_queue`, `db_host`, `dns_multitenant`).
2. **`sites/<site_name>/site_config.json`** — overrides or adds site-specific secrets (`db_name`, `db_password`, `encryption_key`, `developer_mode`, API secrets).

When running CLI commands, Bench resolves the target site using:
- Explicit flag: `bench --site fleet.local migrate`
- Default site file: `sites/currentsite.txt` (set via `bench use fleet.local`)
- Multi-site broadcast: `bench --site all migrate` (iterates sequentially over every site in `sites/`!)

---

### Step 5: Essential Bench CLI & Config Examples

#### `sites/common_site_config.json` (Shared Infrastructure)
```json
{
  "background_workers": 2,
  "dns_multitenant": true,
  "file_watcher_port": 6787,
  "frappe_user": "frappe",
  "gunicorn_workers": 4,
  "redis_cache": "redis://127.0.0.1:13000",
  "redis_queue": "redis://127.0.0.1:11000",
  "serve_default_site": true,
  "socketio_port": 9000,
  "webserver_port": 8000
}
```

#### `sites/fleet.local/site_config.json` (Tenant Secrets)
```json
{
  "db_name": "_8f3a1c92e041b2c7",
  "db_password": "STRONG_AUTO_GENERATED_PASSWORD",
  "db_type": "mariadb",
  "developer_mode": 1,
  "encryption_key": "FernetBase64SecretKey==",
  "maintenance_mode": 0
}
```

#### Daily Developer Bench Commands
```bash
# Set default site so you can omit --site on every command
bench use fleet.local

# Interactive Python shell pre-loaded with frappe.db & site context
bench console

# Direct MariaDB / PostgreSQL prompt for the active site
bench mariadb

# Execute a specific whitelisted or internal Python function directly
bench execute fleet_ops.tasks.sync_vehicles --kwargs '{"force": true}'

# Run schema sync + patches + fixture imports after pulling git changes
bench migrate

# Rebuild frontend JS/CSS bundles (esbuild)
bench build --app fleet_ops

# Clear Redis metadata & website cache
bench clear-cache && bench clear-website-cache
```

---

### Step 6: How Is It Used in Production?

| Scenario | Operational Risk | Production Best Practice |
| :--- | :--- | :--- |
| **Cloning a Site for Staging** | Restoring a production SQL backup onto staging still has production outgoing email/webhook configs active. | Immediately run `bench --site staging.local set-config pause_scheduler 1` and disable `Email Account` records after restore. |
| **Multi-Tenant Domain Routing** | Accessing a site via raw IP instead of domain fails if `dns_multitenant` is enabled without a default site. | Enable `dns_multitenant: true` and map custom domains via `bench setup add-domain app.client.com --site client.local`. |
| **Sharing `encryption_key`** | Losing `site_config.json`'s `encryption_key` permanently corrupts all `Password` fields stored in MariaDB. | Back up `site_config.json` alongside every database dump; restore both together when provisioning disaster recovery nodes. |
| **Zero-Downtime Migrations** | Running `bench migrate` while workers process old code throws `Unknown column` errors. | Toggle `maintenance_mode: 1` (`bench set-maintenance-mode on`), run `bench --site all migrate`, restart Supervisor, then disable maintenance mode. |

---

### Step 7: Quick Revision

- A single **Bench** holds shared `apps/` and `env/` Python dependencies while serving completely isolated tenant `sites/`.
- `common_site_config.json` stores bench-wide infrastructure addresses (Redis ports, Gunicorn worker counts); `site_config.json` stores per-site DB credentials and the Fernet `encryption_key`.
- `bench console` gives you a live Python REPL already connected to the site's database—invaluable for debugging ORM queries.
- Always run `bench migrate` after pulling code changes that alter DocType JSONs or add entries to `patches.txt`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef cli fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef shared fill:#1e293b,stroke:#94a3b8,stroke-width:1.5px,color:#f8fafc;
    classDef site fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Bench["Bench Workspace (my-bench)"]:::cli --> Apps["apps/ (frappe, erpnext, fleet_ops)"]:::shared
    Bench --> Env["env/ (Shared Python Virtualenv)"]:::shared
    Bench --> Sites["sites/"]:::shared

    Sites --> Common["common_site_config.json (Redis & Ports)"]:::shared
    Sites --> SiteA["client-a.local (DB_A + files_A)"]:::site
    Sites --> SiteB["client-b.local (DB_B + files_B)"]:::site
```

---

### Step 9: Quiz

1. Which file stores the database name, database password, and Fernet encryption key for an individual tenant site?
   - A) `sites/common_site_config.json`
   - B) `apps/frappe/hooks.py`
   - C) `sites/<site_name>/site_config.json`
   - D) `Procfile`

2. What command launches an interactive Python REPL pre-connected to a Frappe site's database and `frappe` runtime?
   - A) `bench python`
   - B) `bench console`
   - C) `bench mariadb`
   - D) `bench shell-env`

3. When you add a new site in an existing Bench, which components are isolated exclusively per site?
   - A) Installed Python libraries inside `env/`
   - B) Source code inside `apps/`
   - C) Database schema/data, `site_config.json`, and uploaded `files/`
   - D) Redis binary installation

4. Which command applies DocType JSON changes, executes data patches, and syncs fixtures across every site in a bench?
   - A) `bench --site all migrate`
   - B) `bench start --migrate`
   - C) `bench build --all`
   - D) `bench clear-cache`

*Submit your answers (e.g. 1-C, 2-B, 3-C, 4-A) to verify your score!*
