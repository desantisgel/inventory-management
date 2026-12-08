"""
Tests for CORS and GZip middleware configuration.
"""
import pytest


class TestMiddleware:
    """Test suite for CORS and compression behavior."""

    @pytest.mark.parametrize("origin", ["http://localhost:3000", "http://127.0.0.1:3000"])
    def test_cors_allows_dev_origins(self, client, origin):
        """Dev frontend origins get a matching allow-origin header."""
        response = client.get("/api/orders", headers={"Origin": origin})
        assert response.status_code == 200
        assert response.headers.get("access-control-allow-origin") == origin
        assert "access-control-allow-credentials" not in response.headers

    def test_cors_rejects_unknown_origin(self, client):
        """Unknown origins do not receive an allow-origin header."""
        response = client.get("/api/orders", headers={"Origin": "http://evil.example"})
        assert "access-control-allow-origin" not in response.headers

    def test_cors_preflight_for_allowed_origin(self, client):
        """Preflight from the dev frontend succeeds for POST with Content-Type."""
        response = client.options(
            "/api/restock-orders",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type",
            },
        )
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == "http://localhost:3000"

    def test_gzip_applied_to_large_response(self, client):
        """Large responses are gzip-compressed when the client accepts gzip."""
        response = client.get("/api/orders", headers={"Accept-Encoding": "gzip"})
        assert response.status_code == 200
        assert response.headers.get("content-encoding") == "gzip"
        assert isinstance(response.json(), list)

    def test_cors_headers_present_on_gzipped_response(self, client):
        """CORS headers are still applied when the response is gzipped."""
        response = client.get(
            "/api/orders",
            headers={"Accept-Encoding": "gzip", "Origin": "http://localhost:3000"},
        )
        assert response.headers.get("content-encoding") == "gzip"
        assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"
