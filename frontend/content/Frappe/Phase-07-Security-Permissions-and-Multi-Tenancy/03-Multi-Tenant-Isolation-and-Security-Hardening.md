# Multi-Tenant Isolation and Security Hardening

> "Enterprise SaaS on Frappe relies on database-per-tenant isolation (`dns_multitenant`), Fernet-encrypted `__Auth` credential storage, zero-trust XSS/SQLi sanitization, and immutable `Version` audit logs."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Protecting Tenant Secrets & Audit Integrity

When hosting multiple clients or processing financial/payment records:
- Storing third-party API keys (Razorpay Secret, AWS Key, SMTP Password) in plain `Data` fields leaks secrets in backups, API responses, and Desk logs.
- Allowing raw HTML inside `Text Editor` or `HTML` fields opens Stored XSS attacks against System Managers.
- Failing to isolate tenant caches or databases can leak one customer's data to another.

---

### Step 2: What Is It?

#### Frappe's Security Hardening Stack

| Security Domain | Frappe Mechanism | Protection Guarantee |
| :--- | :--- | :--- |
| **Multi-Tenant DB Isolation** | Separate `site_config.json` + DB per host (`sites/client-a.app.io`) | Zero shared SQL tables across tenants—cross-tenant SQL leakage is structurally impossible. |
| **Multi-Tenant Cache Isolation** | `frappe.cache().make_key(key)` | Automatically prepends site prefix (`client-a.app.io|...`) to every Redis cache key. |
| **Encrypted Secrets** | `"fieldtype": "Password"` + `get_decrypted_password()` | Encrypts secrets using `site_config.json`'s `encryption_key` (Fernet AES-128-CBC + HMAC) inside `tab__Auth`. |
| **Audit Trail** | `"track_changes": 1` on DocType JSON | Records every field-level diff (`before` $\rightarrow$ `after` + `owner` + timestamp) in immutable `Version` DocType. |

---

### Step 3: Real-World Example

#### Encrypting & Reading Integration Secrets Properly

1. In `fleet_settings.json`, declare your secret field as **`"fieldtype": "Password"`**:
```json
{
  "fieldname": "razorpay_webhook_secret",
  "fieldtype": "Password",
  "label": "Razorpay Webhook Secret"
}
```
Frappe automatically masks the field in Desk UI (`******`), never sends the plaintext value over `/api/resource/Fleet Settings`, and stores the encrypted ciphertext in `tab__Auth`.

2. Retrieve it safely on the server with `get_decrypted_password`:
```python
from frappe.utils.password import get_decrypted_password, set_encrypted_password

def verify_gateway_key():
    secret = get_decrypted_password(
        "Fleet Settings",
        "Fleet Settings",  # For Single DocTypes, `name` equals `doctype`
        "razorpay_webhook_secret",
    )
    return secret
```

#### Sanitizing HTML & Escaping Untrusted Input
```python
from frappe.utils import escape_html, sanitize_html

# Escapes `<script>` into `&lt;script&gt;` for plain text rendered inside HTML strings
safe_name = escape_html(user_input)

# Allows safe rich formatting (`<b>`, `<p>`) while stripping `<script>`, `onerror=`, `javascript:` URIs
safe_bio = sanitize_html(rich_html_input)
```

---

### Step 4: How Does It Work?

#### Multi-Tenant `Host` Routing & Redis Key Namespacing

1. **Nginx `server_name` Routing:** With `dns_multitenant: true` in `common_site_config.json`, Nginx sends `proxy_set_header Host $host;` to Gunicorn.
2. **Site Resolution (`frappe/middlewares.py`):** Frappe inspects `Host` (or `sites/<domain>` symlink / `domains` list in `site_config.json`), binds `frappe.local.site`, opens that site's isolated database pool, and scopes `frappe.cache()` keys with the site hash.
3. **Why Never Use Raw `redis.Redis.get("my_key")`:** Calling raw `redis-py` directly bypasses `frappe.cache()` key prefixing—causing Tenant A and Tenant B on the same bench to overwrite each other's cache keys! Always use `frappe.cache().get_value("my_key")` and `frappe.cache().set_value("my_key", val)`.

---

### Step 5: Security Checklist (`site_config.json` & Session Policies)

Configure strong enterprise policies via **System Settings** (global) or `site_config.json`:
```json
{
  "developer_mode": 0,
  "allow_tests": false,
  "server_script_enabled": false,
  "deny_multiple_sessions": 0,
  "session_expiry": "24:00",
  "force_user_to_reset_password": 90
}
```
Notice `"server_script_enabled": false`: Frappe v15 disables Python `Server Script` DocTypes (executable code stored in DB) by default as a defense-in-depth security measure unless explicitly enabled! Keep complex logic in version-controlled Python files inside your app instead.

---

### Step 6: How Is It Used in Production?

| Scenario | Vulnerability / Incident | Production Hardening |
| :--- | :--- | :--- |
| **Storing Secrets in `Data` Fields** | Secrets leak via `/api/resource`, `Version` diff logs, and Desk form HTML! | Always store tokens/keys in `"fieldtype": "Password"` and read via `get_decrypted_password()`. |
| **Using Raw `redis-py` Keys** | Tenant A sees Tenant B's cached pricing or dashboard summary! | Always use `frappe.cache().get_value()` / `set_value()` which automatically namespace by `frappe.local.site`. |
| **Exposing Tracebacks in Prod** | With `developer_mode: 1` in production, full Python stack traces (with local vars and paths) leak to API callers. | Enforce `developer_mode: 0` in all production `site_config.json` files. |
| **Public `/private/files` Leak** | Saving sensitive KYC/invoice PDFs with `is_private: 0` puts them in `public/files/`, accessible without login! | Always set `is_private: 1` when attaching sensitive files—Frappe routes `/private/files/*` through Nginx `X-Accel-Redirect` only after checking document read permissions! |

---

### Step 7: Quick Revision

- Frappe multi-tenancy isolates **both** SQL databases (separate DB per site) and Redis keys (via `frappe.cache()` site prefixes).
- Store all API secrets in `"fieldtype": "Password"` (encrypted via `site_config.json`'s `encryption_key` in `tab__Auth`) and decrypt with `get_decrypted_password()`.
- Always upload confidential documents (invoices, IDs) with **`is_private: 1`** so Nginx enforces session authorization via `X-Accel-Redirect`.
- Keep `developer_mode: 0` and `server_script_enabled: false` in production, and enable `"track_changes": 1` for immutable `Version` audit trails.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef req fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef sec fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef store fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Req(["GET /private/files/invoice_42.pdf"]):::req --> Auth["Frappe Checks Session & Attached Doc Read Permission"]:::sec
    Auth -- "Authorized" --> XAccel["Return Header: X-Accel-Redirect: /protected/files/invoice_42.pdf"]:::sec
    XAccel --> Nginx["Nginx Streams File Directly from Disk (Zero Python Memory Cost)"]:::store
    Auth -- "Unauthorized" --> E403(["HTTP 403 Forbidden"]):::sec
```

---

### Step 9: Quiz

1. Which Frappe field type encrypts values at rest in `tab__Auth` using the site's `encryption_key` and masks them in API/UI responses?
   - A) `Secret`
   - B) `Password`
   - C) `Hidden`
   - D) `JSON`

2. Why must developers use `frappe.cache().get_value()` instead of connecting directly via `redis.Redis().get()` in a multi-tenant Frappe bench?
   - A) `redis.Redis` doesn't support strings
   - B) `frappe.cache()` automatically namespaces keys with the current site identifier, preventing cross-tenant cache poisoning/leakage
   - C) `frappe.cache()` persists data in MariaDB
   - D) `redis-py` is not installed in Frappe

3. How does Frappe serve confidential attachments uploaded with `is_private = 1` efficiently without buffering large files inside Python Gunicorn workers?
   - A) It stores them as Base64 in `site_config.json`
   - B) Python verifies document permissions and returns an `X-Accel-Redirect` header telling Nginx to stream the protected file directly from disk
   - C) It makes them temporarily public for 60 seconds
   - D) It converts them to PNGs

4. Why should `"server_script_enabled"` remain `false` in production unless explicitly required?
   - A) Server Scripts slow down `bench build`
   - B) Disabling DB-stored executable Python snippets reduces remote code execution attack surface; production logic belongs in version-controlled app code
   - C) Server Scripts overwrite `hooks.py`
   - D) Server Scripts disable OAuth2

*Submit your answers (e.g. 1-B, 2-B, 3-B, 4-B) to verify your score!*
