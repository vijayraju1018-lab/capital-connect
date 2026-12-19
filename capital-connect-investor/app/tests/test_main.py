import json
import unittest

from main import app, health_live, health_ready, home, investor_dashboard


class InvestorDemoRouteTests(unittest.TestCase):
    def test_existing_get_routes_are_registered(self):
        routes = {
            route.path: route
            for route in app.routes
            if hasattr(route, "methods")
        }

        self.assertIn("/", routes)
        self.assertEqual(routes["/"].methods, {"GET"})
        self.assertIn("/investor/dashboard", routes)
        self.assertEqual(routes["/investor/dashboard"].methods, {"GET"})

    def test_home_response_shape(self):
        self.assertEqual(
            home(),
            {
                "message": "Capital Connect Investor Backend",
                "status": "Running",
            },
        )

    def test_dashboard_response_contains_demo_metrics(self):
        response = investor_dashboard()

        self.assertEqual(response["message"], "Welcome to Investor Dashboard")
        for field in ("total_businesses", "saved_businesses", "active_proposals"):
            with self.subTest(field=field):
                self.assertIsInstance(response[field], int)
                self.assertGreaterEqual(response[field], 0)

    def test_liveness_endpoint_is_available(self):
        self.assertEqual(health_live(), {"status": "alive"})

    def test_readiness_is_explicit_when_dependencies_are_missing(self):
        response = health_ready()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            json.loads(response.body),
            {
                "status": "not_ready",
                "dependencies": {
                    "database": "not_configured",
                    "authentication": "not_configured",
                },
            },
        )


if __name__ == "__main__":
    unittest.main()
