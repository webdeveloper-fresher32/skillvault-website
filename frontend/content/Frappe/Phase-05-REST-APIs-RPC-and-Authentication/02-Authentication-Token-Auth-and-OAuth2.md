# Authentication, Token Auth, and OAuth 2.0

> "Choosing the right Frappe authentication strategy—Cookie Sessions + CSRF for browsers, `token key:secret` for B2B backend services, and OAuth 2.0 PKCE for mobile/external apps—eliminates insecure credential sharing."

---

### Step 1: Why Do We Need This?

#### The Real Problem: How External Systems Authenticate Without Sharing Passwords

Different clients interact with Frappe differently:
- **Browser Desk / Same-Origin SPA:** Needs `HttpOnly` session cookies (`sid`) guarded against Cross-Site Request Forgery (CSRF).
- **Backend Microservice / ERP Sync Script:** Needs stateless machine credentials that don't expire every few hours like browser sessions and can be rotated per integration user.
- **Mobile App / Third-Party Partner App:** Needs delegated OAuth 2.0 Authorization Code flow so users sign in on Frappe without handing their password to third-party code.

---

### Step 2: What Is It?

#### Frappe's Three Core Auth Mechanisms

| Method | Header / Cookie Format | Best For | CSRF Required? |
| :--- | :--- | :--- | :---: |
| **Session Cookie (`sid`)** | `Cookie: sid=...` + `X-Frappe-CSRF-Token: ...` | Browser Desk UI, Portal `www/`, Same-Origin React/Vue SPAs | **YES (on POST/PUT/DELETE)** |
| **API Key & Secret** | `Authorization: token <api_key>:<api_secret>` | Server-to-server scripts, CI/CD, Postman, microservices | **NO** |
| **OAuth 2.0 Bearer** | `Authorization: Bearer <access_token>` | Native mobile apps, external SaaS integrations ("Login with Frappe") | **NO** |

---

### Step 3: Real-World Example

#### 1. Server-to-Server API Key & Secret Authentication

In Frappe Desk, create a dedicated integration `User` (e.g. `gps-sync-bot@bnslogistics.io`) with minimal Role Permissions (Principle of Least Privilege!), scroll to **API Access** $\rightarrow$ **Generate Keys**:
- Copies `api_key` (stored plaintext on `User`) and `api_secret` (stored Fernet-encrypted via `Password` table `__Auth`).

Calling `/api/method` from a Python microservice:
```python
import os
import requests

FRAPPE_URL = "https://fleet.example.com"
API_KEY = os.environ["FRAPPE_API_KEY"]
API_SECRET = os.environ["FRAPPE_API_SECRET"]

resp = requests.post(
    f"{FRAPPE_URL}/api/method/fleet_ops.api.sync_gps_ping",
    headers={
        "Authorization": f"token {API_KEY}:{API_SECRET}",
        "Content-Type": "application/json",
    },
    json={"vehicle": "TRK-042", "lat": 17.3850, "lng": 78.4867},
    timeout=10,
)
resp.raise_for_status()
print(resp.json()["message"])
```

#### 2. Cookie Session Login & CSRF in a Decoupled Frontend

When a browser app logs in via `POST /api/method/login`:
1. Frappe sets `Set-Cookie: sid=<session_id>; HttpOnly; SameSite=Lax`.
2. Frappe returns user profile details; on HTML/Desk render or session check, `frappe.sessions.get_csrf_token()` issues the per-session CSRF token.
3. Every mutating `POST`/`PUT`/`DELETE` request using cookies **must** send header `X-Frappe-CSRF-Token: <token>`, otherwise Frappe rejects the request with `400 Invalid Request (CSRF)`.

---

### Step 4: How Does It Work?

#### OAuth 2.0 Provider Flow Built Into Frappe

Frappe acts as a full **RFC 6749 OAuth 2.0 Authorization Server** out of the box! You create an **`OAuth Client`** DocType record defining `client_id`, `redirect_uris`, `scopes` (`all`, `openid`), and `grant_type` (`Authorization Code`):

1. Mobile/Partner app redirects user to:
   `GET /api/method/frappe.integrations.oauth2.authorize?client_id=...&response_type=code&redirect_uri=...&scope=all openid`
2. User logs in and clicks **Allow**. Frappe redirects back with `?code=<auth_code>`.
3. Partner backend exchanges `code` via:
   `POST /api/method/frappe.integrations.oauth2.get_token` $\rightarrow$ receives `access_token` (TTL 3600s) + `refresh_token`.
4. Requests execute with `Authorization: Bearer <access_token>`.

---

### Step 5: Built-In Rate Limiting (`@rate_limit`)

Protect sensitive public or expensive endpoints (OTP verification, report exports, login attempts) using Frappe's Redis-backed `@rate_limit` decorator:

```python
import frappe
from frappe.rate_limiter import rate_limit

@frappe.whitelist(allow_guest=True, methods=["POST"])
@rate_limit(limit=5, seconds=60)
def request_driver_otp(phone_number: str):
    """Limits callers to max 5 OTP requests per 60 seconds."""
    # Sends SMS OTP...
    return {"sent": True}
```

---

### Step 6: How Is It Used in Production?

| Scenario | Security Trap | Production Best Practice |
| :--- | :--- | :--- |
| **Using Administrator API Keys in Integrations** | Using the `Administrator` user's API Key gives an integration unrestricted root access to drop/read everything. | Always create a dedicated **API-only User** (`System User`) with strictly scoped Role Permissions. |
| **Disabling CSRF Globally** | Setting `ignore_csrf: 1` in `site_config.json` exposes logged-in browser users to Cross-Site Request Forgery attacks. | Never disable CSRF globally. Pass `X-Frappe-CSRF-Token` from SPAs, or use `token key:secret` / `Bearer` headers for API clients (which skip CSRF automatically!). |
| **Cross-Origin Cookies (`allow_cors`)** | Setting `allow_cors: "*"` in `common_site_config.json` fails browser `credentials: 'include'` requests AND weakens origin security. | Specify exact trusted origins (`"allow_cors": ["https://portal.bnslogistics.io"]`). |
| **`Expect: 100-Continue` cURL Bug** | Posting large payloads with `requests`/`curl` to Frappe returns `417 Expectation Failed` if `Expect: 100-continue` is sent! | Always send header `"Expect": ""` (empty) or handle `417` cleanly when calling Frappe from PHP/cURL clients. |

---

### Step 7: Quick Revision

- Use **`Authorization: token <api_key>:<api_secret>`** for server-to-server microservices (stateless, skips CSRF).
- Use **OAuth 2.0 Bearer tokens** (`OAuth Client`) for third-party and mobile apps instead of collecting user passwords.
- Cookie-authenticated browser requests require **`X-Frappe-CSRF-Token`** on all `POST`/`PUT`/`DELETE` calls.
- Protect abuse-prone endpoints with Redis-backed **`@rate_limit(limit=..., seconds=...)`**, and never use `Administrator` keys in external integrations.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart TD
    classDef client fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef auth fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ok fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Browser(["Browser / Same-Origin SPA"]):::client --> Cookie["Cookie: sid + X-Frappe-CSRF-Token"]:::auth
    Service(["Backend Microservice"]):::client --> Token["Header: Authorization: token key:secret"]:::auth
    Mobile(["Mobile / Partner App"]):::client --> OAuth["Header: Authorization: Bearer access_token"]:::auth

    Cookie --> AuthEngine["Frappe AuthResolver -> binds frappe.session.user"]:::ok
    Token --> AuthEngine
    OAuth --> AuthEngine
```

---

### Step 9: Quiz

1. What is the exact HTTP header format for authenticating with a Frappe API Key and API Secret?
   - A) `X-API-Key: <key>:<secret>`
   - B) `Authorization: Basic <key>:<secret>`
   - C) `Authorization: token <api_key>:<api_secret>`
   - D) `Cookie: api_token=<key>`

2. Why must browser requests using the `sid` session cookie send `X-Frappe-CSRF-Token` on `POST`/`PUT`/`DELETE` calls, whereas `Authorization: token ...` requests do not?
   - A) Browsers automatically attach cookies on cross-site requests, creating CSRF risk; explicit `Authorization` headers are never auto-sent by third-party sites
   - B) API tokens only work for `GET` requests
   - C) `sid` cookies are unencrypted
   - D) Frappe disables cookies on `POST`

3. How can you limit a public `@frappe.whitelist(allow_guest=True)` endpoint to 10 requests per minute in Frappe?
   - A) Configure a cron job in `hooks.py`
   - B) Apply `@rate_limit(limit=10, seconds=60)` from `frappe.rate_limiter`
   - C) Set `max_requests` in DocType JSON
   - D) Use `frappe.db.count()` on `Error Log`

4. Why does `curl` occasionally receive `417 Expectation Failed` when sending larger JSON bodies to Frappe?
   - A) Because Frappe rejects JSON payloads larger than 1KB
   - B) Because `curl`/HTTP clients may automatically send an `Expect: 100-continue` header which Frappe/Werkzeug rejects unless cleared (`-H "Expect:"`)
   - C) Because the CSRF token expired
   - D) Because MariaDB is locked

*Submit your answers (e.g. 1-C, 2-A, 3-B, 4-B) to verify your score!*
