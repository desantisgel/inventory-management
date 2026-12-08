"""
Tests for task API endpoints.
"""
import pytest

import main


@pytest.fixture(autouse=True)
def reset_tasks():
    """Keep the in-memory task list isolated between tests."""
    main.tasks.clear()
    yield
    main.tasks.clear()


def _create(client, title="Review stock levels", priority="high", due="2025-10-20"):
    response = client.post("/api/tasks", json={"title": title, "priority": priority, "dueDate": due})
    assert response.status_code == 201
    return response.json()


class TestTasksEndpoints:
    """Test suite for task endpoints."""

    def test_get_tasks_empty(self, client):
        """Test that no tasks exist initially."""
        response = client.get("/api/tasks")
        assert response.status_code == 200
        assert response.json() == []

    def test_create_task(self, client):
        """Test creating a task."""
        task = _create(client)
        assert isinstance(task["id"], str)
        assert task["id"].startswith("task-")
        assert task["title"] == "Review stock levels"
        assert task["priority"] == "high"
        assert task["dueDate"] == "2025-10-20"
        assert task["status"] == "pending"

    def test_create_task_default_priority(self, client):
        """Test that priority defaults to medium."""
        response = client.post("/api/tasks", json={"title": "Call supplier", "dueDate": "2025-10-21"})
        assert response.status_code == 201
        assert response.json()["priority"] == "medium"

    def test_get_tasks_newest_first(self, client):
        """Test that tasks are listed newest first."""
        first = _create(client, title="First")
        second = _create(client, title="Second")

        data = client.get("/api/tasks").json()
        assert [t["id"] for t in data] == [second["id"], first["id"]]

    def test_task_ids_unique(self, client):
        """Test that each created task gets a distinct id."""
        ids = {_create(client, title=f"Task {i}")["id"] for i in range(5)}
        assert len(ids) == 5

    @pytest.mark.parametrize("payload", [
        {"title": "", "dueDate": "2025-10-20"},
        {"title": "No due date"},
        {"title": "Bad priority", "priority": "urgent", "dueDate": "2025-10-20"},
    ])
    def test_create_task_invalid(self, client, payload):
        """Test validation of task payloads."""
        response = client.post("/api/tasks", json=payload)
        assert response.status_code == 422

    def test_toggle_task(self, client):
        """Test toggling a task to completed and back to pending."""
        task = _create(client)

        response = client.patch(f"/api/tasks/{task['id']}")
        assert response.status_code == 200
        assert response.json()["status"] == "completed"

        response = client.patch(f"/api/tasks/{task['id']}")
        assert response.status_code == 200
        assert response.json()["status"] == "pending"

        assert client.get("/api/tasks").json()[0]["status"] == "pending"

    def test_toggle_nonexistent_task(self, client):
        """Test toggling a task that doesn't exist."""
        response = client.patch("/api/tasks/nonexistent-999")
        assert response.status_code == 404
        assert "not found" in response.json()["detail"].lower()

    def test_delete_task(self, client):
        """Test deleting a task."""
        keep = _create(client, title="Keep")
        remove = _create(client, title="Remove")

        response = client.delete(f"/api/tasks/{remove['id']}")
        assert response.status_code == 200
        assert response.json()["id"] == remove["id"]

        data = client.get("/api/tasks").json()
        assert [t["id"] for t in data] == [keep["id"]]

    def test_delete_nonexistent_task(self, client):
        """Test deleting a task that doesn't exist."""
        response = client.delete("/api/tasks/nonexistent-999")
        assert response.status_code == 404
        assert "not found" in response.json()["detail"].lower()
