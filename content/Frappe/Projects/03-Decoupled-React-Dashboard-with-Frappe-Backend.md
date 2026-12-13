# Project 3: Decoupled React Analytics Dashboard with Frappe Backend

> **Difficulty**: Advanced | **Estimated Time**: 8–10 hours | **Stack**: Frappe v15, Doppio, React + TypeScript, `frappe-react-sdk`, `frappe.qb`, Docker (`frappe_docker`)

---

## 1. Project Overview

In this capstone project, you will pair a sleek **React + TypeScript + Tailwind Executive Dashboard** with a Frappe Framework backend. The React SPA is scaffolded via **Doppio** directly inside your custom app, consumes `@frappe.whitelist()` analytics endpoints powered by `frappe.qb`, enforces branch-level isolation automatically via Frappe **User Permissions**, receives live Socket.IO updates, and ships inside a production **`frappe_docker` Containerfile**.

```mermaid
flowchart LR
    classDef ui fill:#0284c7,stroke:#38bdf8,color:#fff,stroke-width:1.5px;
    classDef api fill:#0f172a,stroke:#38bdf8,color:#f8fafc,stroke-width:1.5px;
    classDef db fill:#064e3b,stroke:#34d399,color:#f8fafc,stroke-width:1.5px;

    SPA["React SPA (frappe-react-sdk + Tailwind)"]:::ui -- "Same-Origin /api/method + CSRF" --> Whitelist["@frappe.whitelist() Analytics API"]:::api
    Whitelist --> RBAC["Enforce User Permissions (Branch Isolation)"]:::api
    RBAC --> QB["frappe.qb Aggregation Queries"]:::db
    QB --> MariaDB[("MariaDB / PostgreSQL")]:::db
```

---

## 2. Step-by-Step Implementation

### Step 1: Scaffold the React SPA with Doppio
```bash
bench get-app https://github.com/NagariaHitesh/doppio.git
bench add-spa --app fleet_ops --name executive-ui
```
Choose **React** + **TypeScript** + **Tailwind CSS**.

### Step 2: Build Permission-Aware Backend Aggregation Endpoint (`fleet_ops/api/analytics.py`)

Notice a crucial detail: `frappe.qb` doesn't apply `User Permission` filters automatically unless we query permitted records via `frappe.get_list`! To preserve row-level branch isolation **and** get fast `SUM()` / `COUNT()` SQL speed, use `frappe.get_list` directly with SQL aggregate functions:

```python
import frappe
from frappe.utils import flt

@frappe.whitelist(methods=["GET"])
def get_branch_kpis(from_date: str, to_date: str) -> dict:
    """
    Aggregates Trip revenue & count while strictly enforcing
    Role Permissions, User Permissions (Branch), and permission_query_conditions!
    """
    rows = frappe.get_list(
        "Vehicle Trip",
        filters={
            "docstatus": 1,
            "start_date": ["between", [from_date, to_date]],
        },
        fields=[
            "branch",
            "COUNT(name) as trip_count",
            "SUM(freight_amount) as total_revenue",
            "SUM(total_expense) as total_expense",
        ],
        group_by="branch",
        order_by="total_revenue desc",
    )

    total_rev = sum(flt(r.total_revenue) for r in rows)
    total_exp = sum(flt(r.total_expense) for r in rows)
    return {
        "kpis": {
            "total_revenue": total_rev,
            "total_expense": total_exp,
            "net_margin": total_rev - total_exp,
            "total_trips": sum(int(r.trip_count) for r in rows),
        },
        "branches": rows,
    }
```

### Step 3: Consume with `useFrappeGetCall` in React (`executive-ui/src/pages/Overview.tsx`)

```tsx
import { useState } from "react";
import { useFrappeGetCall, useFrappeEventListener } from "frappe-react-sdk";

export function Overview() {
  const [range] = useState({ from_date: "2026-12-01", to_date: "2026-12-31" });

  const { data, isLoading, mutate } = useFrappeGetCall(
    "fleet_ops.api.analytics.get_branch_kpis",
    range
  );

  // Live auto-refresh whenever any trip is submitted on the backend!
  useFrappeEventListener("trip_submitted_refresh", () => {
    mutate();
  });

  if (isLoading) return <div className="p-8 text-slate-400">Loading KPIs...</div>;

  const kpis = data?.message?.kpis;
  const branches = data?.message?.branches || [];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard label="Total Freight Revenue" value={`₹${kpis?.total_revenue?.toLocaleString("en-IN")}`} />
        <KpiCard label="Total Expenses" value={`₹${kpis?.total_expense?.toLocaleString("en-IN")}`} />
        <KpiCard label="Net Margin" value={`₹${kpis?.net_margin?.toLocaleString("en-IN")}`} />
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-900 text-slate-400">
            <tr>
              <th className="p-3">Branch</th>
              <th className="p-3 text-right">Trips</th>
              <th className="p-3 text-right">Revenue</th>
              <th className="p-3 text-right">Expense</th>
            </tr>
          </thead>
          <tbody>
            {branches.map((b: any) => (
              <tr key={b.branch} className="border-t border-slate-800">
                <td className="p-3 font-medium">{b.branch || "Unassigned"}</td>
                <td className="p-3 text-right">{b.trip_count}</td>
                <td className="p-3 text-right">₹{Number(b.total_revenue).toLocaleString("en-IN")}</td>
                <td className="p-3 text-right">₹{Number(b.total_expense).toLocaleString("en-IN")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

### Step 4: Verify Catch-All Routing & Production Build
Ensure `fleet_ops/hooks.py` has `{"from_route": "/executive-ui/<path:app_path>", "to_route": "executive-ui"}` in `website_route_rules`, `no_cache = 1` in `www/executive-ui.py`, and rebuild assets cleanly via `npm --prefix apps/fleet_ops/executive-ui run build && bench build --app fleet_ops`.

---

## 3. Production Verification Checklist

- [ ] Create a `User Permission` restricting a test user to `Branch = Hyderabad`, call `get_branch_kpis`, and verify only Hyderabad totals return.
- [ ] Refresh browser directly on `/executive-ui/reports` and verify React Router loads cleanly without Frappe 404.
- [ ] Package `fleet_ops` cleanly via `apps.json` into a `frappe_docker` image and verify all static Vite chunks serve from Nginx `frontend` with HTTP 200.
