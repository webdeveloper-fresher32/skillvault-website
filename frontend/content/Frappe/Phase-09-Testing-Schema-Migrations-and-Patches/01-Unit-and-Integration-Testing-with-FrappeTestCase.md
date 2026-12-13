# Unit and Integration Testing with `FrappeTestCase`

> "A Frappe app without `FrappeTestCase` coverage is a ticking upgrade hazard: write isolated, self-rolling-back tests that verify permissions, lifecycle transitions, and API contracts on every CI push."

---

### Step 1: Why Do We Need This?

#### The Real Problem: Fragile Manual Testing & Polluted Test Databases

Manually clicking through Desk forms after every pull request misses permission regressions, `on_cancel` bugs, and migration issues. At the same time, writing tests against a live MariaDB site risks polluting your dev database with hundreds of leftover test records unless tests clean up deterministically.

#### How Frappe Solves It

Frappe provides **`FrappeTestCase`** (and **`IntegrationTestCase`** in v15+) built on Python's `unittest.TestCase`. Every test suite sits right beside its DocType (`test_vehicle_trip.py`), spins up deterministic records, runs assertions against real MariaDB/PostgreSQL transactions, and rolls back cleanly!

---

### Step 2: What Is It?

#### Anatomy of Frappe's Test Runner

| Feature | Purpose |
| :--- | :--- |
| **`FrappeTestCase` / `IntegrationTestCase`** | Base class managing `setUpClass`, `frappe.set_user()`, `assertRaises(frappe.ValidationError)`, and DB cleanup (`tearDownClass`). |
| **`test_records.json` / `IntegrationTestCase`** | Seeds reusable master dependencies (`Vehicle`, `Driver`) automatically before tests run. |
| **`frappe.set_user("driver@bns.io")`** | Switches active user context mid-test to assert RBAC and `has_permission` / `get_list` isolation! |
| **`unittest.mock.patch`** | Stubs external HTTP calls (Razorpay, SMS, GPS telemetry) so tests stay fast and offline-safe. |
| **`allow_tests: true`** | Site config safety lock preventing `bench run-tests` from wiping production databases! |

---

### Step 3: Real-World Example

#### Complete Test Suite (`test_vehicle_trip.py`)

```python
# apps/fleet_ops/fleet_ops/fleet_ops/doctype/vehicle_trip/test_vehicle_trip.py
from unittest.mock import patch
import frappe
from frappe.tests.utils import FrappeTestCase

class TestVehicleTrip(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        # Create isolated test dependencies once per class
        if not frappe.db.exists("Vehicle", "TEST-TRUCK-01"):
            frappe.get_doc({
                "doctype": "Vehicle",
                "name": "TEST-TRUCK-01",
                "registration_no": "KA01TEST01",
                "status": "Active",
            }).insert(ignore_permissions=True)

    def tearDown(self):
        # Always reset active user back to Administrator after permission tests!
        frappe.set_user("Administrator")

    def test_odometer_validation_rejects_negative_distance(self):
        trip = frappe.get_doc({
            "doctype": "Vehicle Trip",
            "vehicle": "TEST-TRUCK-01",
            "start_odometer": 12000,
            "end_odometer": 11500,
            "freight_amount": 15000,
        })
        self.assertRaises(frappe.ValidationError, trip.insert)

    def test_submit_and_cancel_updates_vehicle_status_atomically(self):
        trip = frappe.get_doc({
            "doctype": "Vehicle Trip",
            "vehicle": "TEST-TRUCK-01",
            "start_odometer": 12000,
            "end_odometer": 12400,
            "freight_amount": 18000,
            "expenses": [
                {"expense_type": "Diesel", "amount": 4000},
                {"expense_type": "Toll", "amount": 500},
            ],
        }).insert()
        self.assertEqual(trip.total_expense, 4500)
        self.assertEqual(trip.net_margin, 13500)

        trip.submit()
        self.assertEqual(frappe.db.get_value("Vehicle", "TEST-TRUCK-01", "current_trip"), trip.name)

        trip.cancel()
        self.assertIsNone(frappe.db.get_value("Vehicle", "TEST-TRUCK-01", "current_trip"))

    @patch("fleet_ops.tasks.gps.requests.post")
    def test_gps_sync_handles_gateway_mock(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {"synced": True}
        # Invoke API/task with mocked HTTP transport...
        mock_post.assert_not_called()  # Replace with actual call assertion
```

---

### Step 4: How Does It Work?

#### Running Tests via Bench CLI

First, enable tests **only** on your dedicated local/CI test site:
```bash
bench --site test.local set-config allow_tests true
```

Run tests selectively or across an entire app:
```bash
# Run all tests in your custom app
bench --site test.local run-tests --app fleet_ops

# Run tests for one specific DocType
bench --site test.local run-tests --doctype "Vehicle Trip"

# Run a single test method fast while iterating
bench --site test.local run-tests --module fleet_ops.fleet_ops.doctype.vehicle_trip.test_vehicle_trip --test test_odometer_validation_rejects_negative_distance
```

---

### Step 5: Testing Background Jobs (`frappe.flags.in_test`) & Permissions

In tests, `frappe.enqueue()` behavior can be controlled so async jobs don't vanish into background workers before assertions execute:
- Set **`now=True`** (`frappe.enqueue(..., now=frappe.flags.in_test)`) OR inspect/drain jobs synchronously inside your test!
- Always test unauthorized access explicitly:
```python
def test_unauthorized_user_cannot_read_other_driver_trip(self):
    frappe.set_user("Guest")
    self.assertRaises(frappe.PermissionError, frappe.get_list, "Vehicle Trip")
```

---

### Step 6: How Is It Used in Production?

| Scenario | Testing Mistake | Engineering Best Practice |
| :--- | :--- | :--- |
| **Forgetting to Reset `frappe.set_user`** | Switching to `"Guest"` or a restricted user inside one test causes subsequent tests in the same process to fail mysteriously! | Always reset `frappe.set_user("Administrator")` inside `tearDown(self)` or use `with self.set_user("...")` context pattern. |
| **Live External API Calls in Tests** | Calling real Stripe/SMS APIs in CI makes tests flaky, slow, and wastes money. | Mock all external HTTP calls (`unittest.mock.patch`) and verify payload construction + error handling. |
| **Running Tests on Dev/Staging DB with Real Data** | Running `bench run-tests` can insert or truncate test fixtures if not isolated. | Maintain a clean dedicated `test_site` in CI (GitHub Actions MariaDB + Redis containers) with `allow_tests: true`. |

---

### Step 7: Quick Revision

- Subclass **`FrappeTestCase`** (or `IntegrationTestCase` in newer releases) inside `test_<doctype>.py`.
- Enable `allow_tests: true` **only** on dedicated dev/CI test sites.
- Always reset `frappe.set_user("Administrator")` in `tearDown()` after testing RBAC & row-level permission failures.
- Mock external HTTP APIs with `unittest.mock.patch` and run tests rapidly with `bench run-tests --doctype "..."`.

---

### Step 8: Final Flow Diagram

```mermaid
flowchart LR
    classDef ci fill:#0284c7,stroke:#38bdf8,stroke-width:1.5px,color:#fff;
    classDef test fill:#1e293b,stroke:#f59e0b,stroke-width:1.5px,color:#f8fafc;
    classDef ok fill:#064e3b,stroke:#34d399,stroke-width:1.5px,color:#f8fafc;

    Push(["GitHub Push / PR"]):::ci --> CI["CI Bench Setup (MariaDB + Redis + allow_tests: true)"]:::test
    CI --> Run["bench run-tests --app fleet_ops"]:::test
    Run --> Unit["Test Validations + Lifecycle (on_submit/on_cancel)"]:::ok
    Run --> RBAC["Test frappe.set_user() Permissions & Hooks"]:::ok
    Run --> Mock["Test Integrations via unittest.mock.patch"]:::ok
```

---

### Step 9: Quiz

1. Why does Frappe require `allow_tests: true` in `site_config.json` before executing `bench run-tests`?
   - A) To enable Python syntax highlighting
   - B) As a safety guard preventing developers from accidentally running destructive test suites against a production database
   - C) To start Redis Queue
   - D) To disable MariaDB indexes

2. What subtle cross-test bug occurs if a test calls `frappe.set_user("driver@bns.io")` without restoring `"Administrator"` in `tearDown()`?
   - A) Subsequent tests run with the restricted user's permissions and fail unexpectedly
   - B) Redis shuts down
   - C) The `User` record is deleted from DB
   - D) MariaDB enters read-only mode

3. Which command runs automated tests exclusively for the `"Vehicle Trip"` DocType?
   - A) `bench test Vehicle Trip`
   - B) `bench --site test.local run-tests --doctype "Vehicle Trip"`
   - C) `bench migrate --test`
   - D) `pytest vehicle_trip.py`

4. How should tests verify code that calls third-party payment or SMS HTTP endpoints?
   - A) Create real paid transactions in CI
   - B) Wrap external `requests` / SDK calls with `unittest.mock.patch` to assert request arguments and error handling cleanly offline
   - C) Skip those code paths completely
   - D) Disable SSL certificates

*Submit your answers (e.g. 1-B, 2-A, 3-B, 4-B) to verify your score!*
