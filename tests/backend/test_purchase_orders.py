"""
Tests for purchase order API endpoints.
"""
import pytest

from mock_data import purchase_orders


@pytest.fixture(autouse=True)
def reset_purchase_orders():
    """Keep the in-memory purchase order list isolated between tests."""
    purchase_orders.clear()
    yield
    purchase_orders.clear()


def _payload(backlog_item_id="1", **overrides):
    payload = {
        "backlog_item_id": backlog_item_id,
        "supplier_name": "Acme Components",
        "quantity": 350,
        "unit_cost": 12.5,
        "expected_delivery_date": "2025-11-15",
        "notes": "Rush order",
    }
    payload.update(overrides)
    return payload


class TestPurchaseOrdersEndpoints:
    """Test suite for purchase order endpoints."""

    def test_create_purchase_order(self, client):
        """Test creating a purchase order for an existing backlog item."""
        response = client.post("/api/purchase-orders", json=_payload())
        assert response.status_code == 201

        po = response.json()
        assert po["id"].startswith("po-")
        assert po["backlog_item_id"] == "1"
        assert po["supplier_name"] == "Acme Components"
        assert po["quantity"] == 350
        assert abs(po["unit_cost"] - 12.5) < 0.01
        assert po["expected_delivery_date"] == "2025-11-15"
        assert po["status"] == "Pending"
        assert po["notes"] == "Rush order"
        assert "T" in po["created_date"]

    def test_create_purchase_order_without_notes(self, client):
        """Test that notes are optional."""
        payload = _payload()
        del payload["notes"]
        response = client.post("/api/purchase-orders", json=payload)
        assert response.status_code == 201
        assert response.json()["notes"] is None

    def test_create_purchase_order_unknown_backlog_item(self, client):
        """Test creating a PO for a backlog item that doesn't exist."""
        response = client.post("/api/purchase-orders", json=_payload("nonexistent-999"))
        assert response.status_code == 404
        assert "not found" in response.json()["detail"].lower()
        assert purchase_orders == []

    def test_create_duplicate_purchase_order(self, client):
        """Test that a second PO for the same backlog item is rejected."""
        assert client.post("/api/purchase-orders", json=_payload()).status_code == 201
        response = client.post("/api/purchase-orders", json=_payload())
        assert response.status_code == 409
        assert len(purchase_orders) == 1

    @pytest.mark.parametrize("field,value", [
        ("quantity", 0),
        ("quantity", -5),
        ("unit_cost", -1),
        ("supplier_name", ""),
    ])
    def test_create_purchase_order_invalid_values(self, client, field, value):
        """Test validation of quantity, unit cost and supplier name."""
        response = client.post("/api/purchase-orders", json=_payload(**{field: value}))
        assert response.status_code == 422

    def test_create_purchase_order_missing_field(self, client):
        """Test that required fields are enforced."""
        payload = _payload()
        del payload["supplier_name"]
        response = client.post("/api/purchase-orders", json=payload)
        assert response.status_code == 422

    def test_get_purchase_order_by_backlog_item(self, client):
        """Test retrieving the PO created for a backlog item."""
        created = client.post("/api/purchase-orders", json=_payload()).json()

        response = client.get("/api/purchase-orders/1")
        assert response.status_code == 200
        assert response.json() == created

    def test_get_nonexistent_purchase_order(self, client):
        """Test retrieving a PO for a backlog item without one."""
        response = client.get("/api/purchase-orders/1")
        assert response.status_code == 404
        assert "not found" in response.json()["detail"].lower()

    def test_backlog_has_purchase_order_flag(self, client):
        """Test that /api/backlog reflects newly created POs."""
        before = {b["id"]: b for b in client.get("/api/backlog").json()}
        assert before["1"]["has_purchase_order"] is False

        client.post("/api/purchase-orders", json=_payload())

        after = {b["id"]: b for b in client.get("/api/backlog").json()}
        assert after["1"]["has_purchase_order"] is True
        other_ids = [bid for bid in after if bid != "1"]
        for bid in other_ids:
            assert after[bid]["has_purchase_order"] is False
