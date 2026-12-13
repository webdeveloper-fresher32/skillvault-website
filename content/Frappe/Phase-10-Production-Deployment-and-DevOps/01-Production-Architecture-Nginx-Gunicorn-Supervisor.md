# Production Architecture: Nginx, Gunicorn, Supervisor, and Redis

> "Moving from `bench start` (development) to production requires replacing single-threaded dev watchers with Nginx static caching, tuned Gunicorn WSGI workers, Supervisor auto-restarting queues, and properly configured Redis eviction policies."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Never Run `bench start` in Production

`bench start` runs `werkzeug` reloaders, live `esbuild` file watchers, and un-proxied ports (`8000`, `9000`):
- A single slow query stalls all incoming connections.
- If a worker crashes from OOM, it stays dead until someone logs in manually.
- Static JS/CSS assets get served slowly through Python instead of zero-copy Nginx.

---

### Step 2: What Is It?

#### The Production Process Topology

| Process / Service | Role in Production | Managed By |
| :--- | :--- | :--- |
| **Nginx (`:80 / :443`)** | TLS termination, gzip/brotli, serves `/assets` & `/files` directly, handles `X-Accel-Redirect`, proxies `/` to Gunicorn (`:8000`) & `/socket.io` to Node (`:9000`). | systemd (`nginx`) |
| **Gunicorn (`frappe-web`)** | Pre-fork Python WSGI workers (`2 * CPU + 1` or tuned RAM formula) serving HTTP APIs & Desk requests. | Supervisor |
| **Node.js SocketIO** | Dedicated real-time WebSocket relay subscribing to Redis Pub/Sub. | Supervisor |
| **RQ Workers (`short`, `default`, `long`)** | Background task processors scaled independently by queue type. | Supervisor |
| **Schedule (`frappe-schedule`)** | Cron tick dispatcher pushing `Scheduled Job Type` runs onto RQ queues. | Supervisor |
| **Redis Cache (`redis_cache`)** | Stores metadata, sessions, and page caches (`maxmemory-policy allkeys-lru`). | Redis / Supervisor |
| **Redis Queue (`redis_queue`)** | Stores RQ jobs & Pub/Sub (`maxmemory-policy noeviction` — **NEVER LRU!**). | Redis / Supervisor |

---

### Step 3: Real-World Example

#### Bootstrapping & Tuning a Single-VM Production Server

```bash
# 1. Generate Nginx + Supervisor configs cleanly via Bench
sudo bench setup production frappe

# 2. Configure Gunicorn worker count & timeout inside sites/common_site_config.json
bench config set-common-config -c gunicorn_workers 5
bench config set-common-config -c http_timeout 120

# 3. Enable HTTPS TLS via Certbot / Let's Encrypt
sudo bench setup lets-encrypt fleet.bnslogistics.io

# 4. Standard Zero-Friction Deployment Cycle (Update + Migrate + Restart Workers)
git -C apps/fleet_ops pull origin main
bench build --app fleet_ops --production
bench --site all set-maintenance-mode on
bench --site all migrate
sudo supervisorctl restart frappe-bench-workers: frappe-bench-web:
bench --site all set-maintenance-mode off
```

---

### Step 4: How Does It Work?

#### Critical Redis Separation (`allkeys-lru` vs `noeviction`)

A common beginner mistake is pointing both `redis_cache` and `redis_queue` to the **same** Redis instance with `allkeys-lru` eviction:
- If cache fills up under load, Redis with `allkeys-lru` silently **evicts queued RQ background jobs** (invoices, emails, webhooks disappear silently)!
- **Production rule:**
  - `redis_cache`: `maxmemory 512mb`, `maxmemory-policy allkeys-lru` (safe to evict cold metadata/page cache).
  - `redis_queue`: `maxmemory-policy noeviction`, `appendonly yes` (AOF persistence so queued jobs survive Redis restarts!).

#### MariaDB Essential Tuning (`my.cnf`)
Frappe requires **`utf8mb4`** (`utf8mb4_unicode_ci`) and **`innodb_file_per_table = 1`**. On an 8GB RAM DB node, allocate ~50–65% RAM to `innodb_buffer_pool_size = 4G` so `tabDocType` and hot operational indexes stay pinned in RAM rather than hitting SSD I/O.

---

### Step 5: Supervisor Worker Separation (`config/supervisor.conf`)

Inspect how Supervisor partitions workers cleanly into dedicated pools so long batch exports never starve password reset emails:

```ini
[program:frappe-bench-frappe-short-worker]
command=/home/frappe/frappe-bench/env/bin/python -m frappe.utils.bench_helper frappe worker --queue short
numprocs=2
autostart=true
autorestart=true

[program:frappe-bench-frappe-long-worker]
command=/home/frappe/frappe-bench/env/bin/python -m frappe.utils.bench_helper frappe worker --queue long
numprocs=1
autostart=true
autorestart=true
stopwaitsecs=1560 ; Give long jobs 25+ mins to finish cleanly during restarts!
```

---

### Step 6: How Is It Used in Production?

| Scenario | Operational Incident | Production Best Practice |
| :--- | :--- | :--- |
| **Combining `redis_cache` & `redis_queue` with LRU** | Queued billing jobs silently vanish when cache hits memory ceiling! | Run two separate Redis configurations/ports: Cache (`allkeys-lru`) and Queue (`noeviction` + AOF). |
| **Killing Supervisor Workers Mid-Job (`stopwaitsecs` too short)** | Restarting Supervisor during deploys kills running `long` payroll jobs mid-execution (`SIGKILL` after 10s). | Set `stopwaitsecs=300` (or `1500` on `long` workers) and enable warm graceful shutdown (`supervisorctl restart`). |
| **Insufficient Gunicorn Timeout (`30s` default)** | Valid 40-second PDF batch downloads drop with `502 Bad Gateway` while Gunicorn kills the worker. | Match `http_timeout` in `common_site_config.json` with Nginx `proxy_read_timeout` (e.g. `120s`) and offload >10s tasks to RQ. |

---

### Step 7: Quick Revision

- Replace `bench start` in production with **Nginx + Gunicorn + Supervisor + separate Redis Cache & Queue instances**.
- Configure `redis_cache` with `allkeys-lru`, and `redis_queue` with **`noeviction`** so background jobs are never dropped.
- Tune `innodb_buffer_pool_size` (~50–65% of DB RAM) and verify `utf8mb4` character set in MariaDB.
- Always toggle `maintenance_mode` during schema migrations (`bench migrate`) and gracefully restart Supervisor process groups afterward.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef edge fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef proc fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef store fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    HTTPS(["HTTPS Clients"]):::edge --> Nginx["Nginx Reverse Proxy (:443 TLS)"]:::edge
    Nginx -- "/assets & /files" --> Disk["Static Assets & X-Accel-Redirect Disk"]:::store
    Nginx -- "/socket.io" --> SocketIO["Node.js SocketIO (:9000)"]:::proc
    Nginx -- "/ & /api/*" --> Gunicorn["Supervisor: Gunicorn Workers (:8000)"]:::proc
    Gunicorn --> RedisC[("Redis Cache (allkeys-lru)")]:::store
    Gunicorn --> RedisQ[("Redis Queue (noeviction + AOF)")]:::store
    RedisQ --> Workers["Supervisor: Short / Default / Long RQ Workers"]:::proc
    Gunicorn & Workers --> MariaDB[("MariaDB (InnoDB Buffer Tuned)")]:::store
```

---

### Step 9: Quiz

1. Why must `redis_queue` NEVER share an `allkeys-lru` eviction policy with `redis_cache` in production?
   - A) `allkeys-lru` disables WebSockets
   - B) Under memory pressure, Redis with `allkeys-lru` will evict pending RQ background jobs, causing silent loss of emails, webhooks, and billing tasks
   - C) Redis `noeviction` rejects connections from Gunicorn
   - D) Python RQ requires `volatile-ttl`

2. Which Supervisor setting prevents deploying a restart from forcefully `SIGKILL`-ing a running `long` background worker too early?
   - A) `numprocs`
   - B) `stopwaitsecs`
   - C) `http_timeout`
   - D) `developer_mode`

3. What character set and collation should MariaDB databases use for Frappe & ERPNext deployments?
   - A) `latin1_swedish_ci`
   - B) `utf8mb4` / `utf8mb4_unicode_ci`
   - C) `ascii_general_ci`
   - D) `utf16_bin`

4. Why does Nginx handle `/private/files/*` downloads via `X-Accel-Redirect` instead of letting Python stream file bytes?
   - A) Python cannot read binary files
   - B) Gunicorn checks authorization in milliseconds and hands file streaming off to Nginx's zero-copy event loop, freeing expensive Python workers immediately
   - C) Nginx compresses PDFs into ZIPs automatically
   - D) `X-Accel-Redirect` encrypts files in the browser

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
