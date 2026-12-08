"""
Tests for restocking order API endpoints.
"""
from datetime import datetime, timedelta

import pytest

from mock_data import submitted_restock_orders


@pytest.fixture(autouse=True)
def reset_restock_orders():
    """Keep the in-memory restock order list isolated between tests."""
    submitted_restock_orders.clear()
    yield
    submitted_restock_orders.clear()


def _line(sku, name, quantity, unit_cost):
    return {"item_sku": sku, "item_name": name, "quantity": quantity, "unit_cost": unit_cost}


class TestRestockOrdersEndpoints:
    """Test suite for restocking order endpoints."""

    def test_demand_forecasts_include_cost_and_lead_time(self, client):
        """Test that demand forecasts expose unit_cost and lead_time_days."""
        response = client.get("/api/demand")
        assert response.status_code == 200

        for forecast in response.json():
            assert isinstance(forecast["unit_cost"], (int, float))
            assert forecast["unit_cost"] > 0
            assert isinstance(forecast["lead_time_days"], int)
            assert forecast["lead_time_days"] > 0

    def test_get_restock_orders_empty(self, client):
        """Test that no restock orders exist initially."""
        response = client.get("/api/restock-orders")
        assert response.status_code == 200
        assert response.json() == []

    def test_create_restock_order(self, client):
        """Test submitting a valid restock order."""
        payload = {
            "budget": 5000,
            "items": [
                _line("WDG-001", "Industrial Widget Type A", 150, 12.5),
                _line("GSK-203", "High-Temperature Gasket", 100, 4.2),
            ],
        }
        response = client.post("/api/restock-orders", json=payload)
        assert response.status_code == 201

        order = response.json()
        assert order["order_number"] == "RST-0001"
        assert order["status"] == "Submitted"
        assert order["budget"] == 5000
        assert abs(order["total_cost"] - (150 * 12.5 + 100 * 4.2)) < 0.01
        assert len(order["items"]) == 2

    def test_create_restock_order_lead_time_is_max_of_skus(self, client):
        """Test that lead time is the longest among ordered SKUs and delivery date follows it."""
        forecasts = {f["item_sku"]: f for f in client.get("/api/demand").json()}
        skus = ["WDG-001", "GSK-203", "FLT-405"]
        expected_lead = max(forecasts[s]["lead_time_days"] for s in skus)

        payload = {
            "budget": 100000,
            "items": [_line(s, forecasts[s]["item_name"], 1, forecasts[s]["unit_cost"]) for s in skus],
        }
        order = client.post("/api/restock-orders", json=payload).json()

        assert order["lead_time_days"] == expected_lead
        submitted = datetime.fromisoformat(order["submitted_date"])
        delivery = datetime.fromisoformat(order["expected_delivery"])
        assert delivery - submitted == timedelta(days=expected_lead)

    def test_create_restock_order_over_budget(self, client):
        """Test that an order exceeding the budget is rejected."""
        payload = {
            "budget": 100,
            "items": [_line("WDG-001", "Industrial Widget Type A", 150, 12.5)],
        }
        response = client.post("/api/restock-orders", json=payload)
        assert response.status_code == 400
        assert "exceeds budget" in response.json()["detail"]

    def test_create_restock_order_unknown_sku(self, client):
        """Test that unknown SKUs are rejected."""
        payload = {"budget": 1000, "items": [_line("NOPE-999", "Unknown", 1, 1.0)]}
        response = client.post("/api/restock-orders", json=payload)
        assert response.status_code == 400
        assert "NOPE-999" in response.json()["detail"]

    def test_create_restock_order_empty_items(self, client):
        """Test that an order with no items fails validation."""
        response = client.post("/api/restock-orders", json={"budget": 1000, "items": []})
        assert response.status_code == 422

    def test_create_restock_order_invalid_quantity(self, client):
        """Test that non-positive quantities fail validation."""
        payload = {"budget": 1000, "items": [_line("WDG-001", "Industrial Widget Type A", 0, 12.5)]}
        response = client.post("/api/restock-orders", json=payload)
        assert response.status_code == 422

    def test_create_restock_order_ignores_client_price(self, client):
        """Test that the server prices lines from forecast data, not the request body."""
        payload = {
            "budget": 1,
            "items": [_line("MTR-304", "Fake name", 1000, 0)],
        }
        response = client.post("/api/restock-orders", json=payload)
        assert response.status_code == 400
        assert "exceeds budget" in response.json()["detail"]

        forecasts = {f["item_sku"]: f for f in client.get("/api/demand").json()}
        payload = {"budget": 100000, "items": [_line("WDG-001", "Fake name", 10, 0.01)]}
        order = client.post("/api/restock-orders", json=payload).json()
        line = order["items"][0]
        assert line["unit_cost"] == forecasts["WDG-001"]["unit_cost"]
        assert line["item_name"] == forecasts["WDG-001"]["item_name"]
        assert abs(order["total_cost"] - 10 * forecasts["WDG-001"]["unit_cost"]) < 0.01

    def test_create_restock_order_duplicate_sku(self, client):
        """Test that the same SKU cannot appear twice in one order."""
        payload = {
            "budget": 10000,
            "items": [
                _line("WDG-001", "Industrial Widget Type A", 1, 12.5),
                _line("WDG-001", "Industrial Widget Type A", 2, 12.5),
            ],
        }
        response = client.post("/api/restock-orders", json=payload)
        assert response.status_code == 400
        assert "Duplicate" in response.json()["detail"]

    def test_restock_orders_listed_newest_first(self, client):
        """Test that the list endpoint returns the most recent order first."""
        for qty in (1, 2):
            client.post(
                "/api/restock-orders",
                json={"budget": 1000, "items": [_line("FLT-405", "Oil Filter Cartridge", qty, 8.95)]},
            )
        data = client.get("/api/restock-orders").json()
        assert [o["order_number"] for o in data] == ["RST-0002", "RST-0001"]

    def test_submitted_order_appears_in_list(self, client):
        """Test that a created order is returned by the list endpoint."""
        payload = {"budget": 1000, "items": [_line("FLT-405", "Oil Filter Cartridge", 10, 8.95)]}
        created = client.post("/api/restock-orders", json=payload).json()

        response = client.get("/api/restock-orders")
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["id"] == created["id"]
