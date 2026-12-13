# Docker, `frappe_docker`, and Kubernetes Deployment

> "`frappe_docker` splits a monolithic Bench into immutable, horizontally scalable containers—sharing compiled static `/assets` cleanly between an Nginx frontend container and Gunicorn/RQ backend containers."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Why Naive `Dockerfile` Builds Break Frappe

In standard Python/Node apps, building one Docker container is trivial. In Frappe, three things make naive containerization tricky:
1. Custom apps (`fleet_ops`) must be baked into **both** Python (`env/`) and compiled frontend JS/CSS (`sites/assets/`).
2. Nginx (`frontend` container) needs read access to `sites/assets/` and `sites/files/`, while **Gunicorn (`backend`)** and **RQ workers** run the Python runtime—and running `bench migrate` must execute **once** across the cluster, not concurrently across 5 pods!

#### How `frappe_docker` Solves It

The official **`frappe/frappe_docker`** repository implements a clean **multi-container, shared-assets, init-job architecture** deployable via Docker Compose or Kubernetes Helm charts (`helm/erpnext`).

---

### Step 2: What Is It?

#### Containers in a `frappe_docker` Stack

| Service / Container | Base Image | Responsibility |
| :--- | :--- | :--- |
| **`configurator`** *(Init Job)* | Custom Bench Image | Writes `common_site_config.json` (Redis/DB hostnames) once on boot and exits. |
| **`create-site` / `migrate`** *(Job)* | Custom Bench Image | Runs `bench new-site` or `bench --site all migrate` safely as a single-run job! |
| **`frontend`** | `nginx` + copied `/assets` | Serves `/assets/*` directly from static volume + reverse proxies `/api`, `/`, `/socket.io`. |
| **`backend`** | Custom Bench Image | Runs `gunicorn` WSGI server (`:8000`) statelessly. |
| **`websocket`** | `frappe/frappe-socketio` | Runs Node.js Socket.IO bridge (`:9000`). |
| **`queue-short` & `queue-long`** | Custom Bench Image | Dedicated scalable RQ worker replicas (`bench worker --queue short/long`). |
| **`scheduler`** | Custom Bench Image | Single leader container running `bench schedule`. |

---

### Step 3: Real-World Example

#### Building a Custom App Image with `apps.json` (`frappe_docker`)

1. Define `apps.json` listing all custom apps + Git branches to bake into your immutable production image:
```json
[
  {
    "url": "https://github.com/your-org/fleet_ops.git",
    "branch": "v1.4.0"
  }
]
```

2. Base64-encode `apps.json` and build via `frappe_docker/images/custom/Containerfile`:
```bash
export APPS_JSON_BASE64=$(base64 -w 0 apps.json)

docker build \
  --build-arg=FRAPPE_PATH=https://github.com/frappe/frappe \
  --build-arg=FRAPPE_BRANCH=v15.45.0 \
  --build-arg=APPS_JSON_BASE64=${APPS_JSON_BASE64} \
  --tag=ghcr.io/your-org/fleet-frappe:v1.4.0 \
  --file=images/custom/Containerfile .
```

During this multi-stage build:
- Builder stage installs `frappe` + `fleet_ops` into `/home/frappe/frappe-bench/env` and executes **`bench build --production`**, baking compiled JS/CSS into `sites/assets/`.
- Final slim runtime stage copies `env/`, `apps/`, and prebuilt `sites/assets/`—zero build toolchains or compilers left in production!

---

### Step 4: How Does It Work?

#### Keeping `frontend` Nginx Assets Synced with `backend` Pods

Notice a subtle Docker volume pitfall:
- Inside your new image `v1.4.0`, `sites/assets/` holds brand-new hashed JS files (`fleet_ops.82a91c.js`).
- However, the `frontend` Nginx container mounts `sites` as a **shared Docker volume** (`sites:/home/frappe/frappe-bench/sites`) so Nginx can read uploaded `/files/` and `site_config.json`!
- **Trap:** In Docker, an already-populated named volume overrides new image contents at mount time—meaning Nginx would keep serving v1.3.0's stale `/assets/` unless refreshed!
- **Solution (`frappe_docker` entrypoint):** Both `frontend` and `backend` use an entrypoint or `cp -R /assets-backup/* /home/frappe/frappe-bench/sites/assets/` (or `rsync`) on deploy, OR build a custom Nginx image containing `/assets` directly! Always verify `sites/assets/assets.json` matches across `frontend` and `backend` after upgrades.

---

### Step 5: Minimal Docker Compose Production Snippet (`compose.yaml`)

```yaml
services:
  backend:
    image: ghcr.io/your-org/fleet-frappe:v1.4.0
    volumes:
      - sites:/home/frappe/frappe-bench/sites

  frontend:
    image: ghcr.io/your-org/fleet-frappe:v1.4.0
    command: ["nginx-entrypoint.sh"]
    environment:
      BACKEND: backend:8000
      SOCKETIO: websocket:9000
    volumes:
      - sites:/home/frappe/frappe-bench/sites
    ports:
      - "80:8080"

  queue-short:
    image: ghcr.io/your-org/fleet-frappe:v1.4.0
    command: ["bench", "worker", "--queue", "short,default"]
    volumes:
      - sites:/home/frappe/frappe-bench/sites

  scheduler:
    image: ghcr.io/your-org/fleet-frappe:v1.4.0
    command: ["bench", "schedule"]
    volumes:
      - sites:/home/frappe/frappe-bench/sites

volumes:
  sites:
```

---

### Step 6: How Is It Used in Production?

| Scenario | Containerization Hazard | Production Standard |
| :--- | :--- | :--- |
| **Scaling `scheduler` Replicas > 1** | Running 2 `scheduler` containers duplicates every cron job (`daily`, `cron`)! | Always keep `scheduler` strictly at **`replicas: 1`**. Scale `backend`, `queue-short`, and `queue-long` instead! |
| **Running `bench migrate` Inside `backend` Entrypoint** | Scaling `backend` to 5 replicas runs 5 simultaneous `bench migrate` processes against MariaDB, corrupting DDL locks! | Run `bench --site all migrate` as a dedicated **single pre-deploy Job** (`docker compose run --rm migrate` or Kubernetes Pre-Upgrade Helm Hook). |
| **Storing `sites/` on Ephemeral Container Disk** | Restarting containers wipes `site_config.json`, `encryption_key`, and uploaded PDFs! | Always mount `sites/` on persistent ReadWriteMany (EFS/NFS in Kubernetes, or named Docker volume on single node) backed up off-site. |

---

### Step 7: Quick Revision

- `frappe_docker` splits Bench cleanly into **`frontend` (Nginx)**, **`backend` (Gunicorn)**, **`websocket` (SocketIO)**, **`queue-short` / `queue-long` (RQ)**, and **`scheduler`**.
- Use **`apps.json`** (`APPS_JSON_BASE64`) with `images/custom/Containerfile` to build immutable versioned Docker images containing your custom apps and prebuilt `bench build` assets.
- Keep `scheduler` at **1 replica**, run **`bench migrate` as a dedicated one-off Job** before rolling out new `backend` pods, and store `sites/` on persistent storage.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef job fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef svc fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef vol fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Deploy(["New Image v1.4.0 Pushed"]):::job --> Migrate["1. Run One-Off Migrate Job (bench --site all migrate)"]:::job
    Migrate --> DB[("External Managed MariaDB + Redis")]:::vol
    Migrate --> Rollout["2. Rollout Stateless Replicas"]:::svc
    Rollout --> FE["frontend (Nginx x2)"]:::svc
    Rollout --> BE["backend (Gunicorn x4)"]:::svc
    Rollout --> Q["queue-short / queue-long (RQ Workers)"]:::svc
    Rollout --> Sched["scheduler (STRICTLY 1 Replica)"]:::svc
    FE & BE & Q --> SharedVol[("Persistent sites/ Volume (RWX /files & site_config.json)")]:::vol
```

---

### Step 9: Quiz

1. Why must the `scheduler` container in a Docker Compose or Kubernetes Frappe cluster ALWAYS run with `replicas: 1`?
   - A) Docker forbids multiple Node.js containers
   - B) Running multiple scheduler pods causes every cron and `daily`/`hourly` job to be queued and executed multiple times simultaneously
   - C) Only 1 container can read `hooks.py`
   - D) Redis crashes with 2 scheduler connections

2. Why should `bench migrate` NEVER be placed inside the `backend` Gunicorn pod's startup command when running multiple replicas?
   - A) Gunicorn pods lack Python
   - B) Launching 5 `backend` replicas simultaneously triggers 5 concurrent `bench migrate` runs, causing MariaDB DDL lock contention and duplicate patch execution attempts
   - C) `bench migrate` deletes Nginx configs
   - D) `sites/` is read-only inside `backend`

3. How does `frappe_docker` install custom apps and precompile JS/CSS bundles cleanly into an immutable container image?
   - A) By running `git clone` manually inside running production containers
   - B) By passing a base64-encoded `apps.json` (`APPS_JSON_BASE64`) into the multi-stage `Containerfile` build
   - C) By mounting developer laptops over SSHFS
   - D) By committing `node_modules` into MariaDB

4. Which persistent volume must be shared (ReadWriteMany in Kubernetes) across `frontend`, `backend`, and `queue-*` containers?
   - A) `/tmp`
   - B) `sites/` (containing `site_config.json`, `assets/`, and uploaded `public/files` + `private/files`)
   - C) `/etc/nginx`
   - D) `apps/frappe/.git`

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
