import json
import os

import pytest
from fastapi.testclient import TestClient

from app.agent.runner import Runner
from app.api import routes
from app.config import settings
from app.data import db
from app.main import app, prepare

POSTGRES = os.getenv("TEST_DATABASE_URL", "")


@pytest.fixture(autouse=True)
def storage(tmp_path, monkeypatch):
    """A fresh database for every test: SQLite, or PostgreSQL if TEST_DATABASE_URL is set."""
    monkeypatch.setattr(settings, "database_url", POSTGRES)
    monkeypatch.setattr(settings, "sqlite_path", tmp_path / "test.db")
    monkeypatch.setattr(settings, "project", "")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    if POSTGRES:
        with db.tx() as connection:
            connection.run("DROP TABLE IF EXISTS businesses, limits, sales, days, journeys, lessons, runs, steps, plans, events, trial, "
                           "outcomes, bazaars, office_steps CASCADE")
    prepare()
    yield
    db.close()


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(routes, "runner", Runner())
    with TestClient(app) as c:
        yield c


class Agent:
    """Drives the app the way the browser does."""

    def __init__(self, client):
        self.client = client

    def post(self, run_id, action, **body):
        return self.client.post(f"/api/runs/{run_id}/{action}", json=body)

    def start(self, business="restaurant", suspect="weather") -> str:
        response = self.client.post("/api/runs", json={"business_id": business, "suspect": suspect})
        assert response.status_code == 201, response.text
        return response.json()["run_id"]

    def stream(self, run_id, after=0) -> list[tuple[str, dict]]:
        response = self.client.get(f"/api/runs/{run_id}/stream", params={"after": after})
        assert response.status_code == 200, response.text
        out = []
        for block in response.text.strip().split("\n\n"):
            if block.startswith(":"):
                continue
            fields = dict(line.split(": ", 1) for line in block.split("\n"))
            out.append((fields["event"], json.loads(fields["data"])))
        return out

    def state(self, run_id) -> dict:
        return self.client.get(f"/api/runs/{run_id}").json()

    def offer(self, business="restaurant", suspect="weather") -> tuple[str, dict]:
        run_id = self.start(business, suspect)
        return run_id, pick(self.stream(run_id), "offer")[-1]

    def live(self, business="restaurant") -> str:
        run_id, offer = self.offer(business)
        assert self.post(run_id, "approve", plan_version=offer["plan_version"]).status_code == 200
        return run_id

    def next(self, run_id) -> list[tuple[str, dict]]:
        seen = len(self.state(run_id)["events"])
        assert self.post(run_id, "next").status_code == 200
        return self.stream(run_id, seen)

    def ask(self, run_id, question) -> dict:
        return self.post(run_id, "ask", question=question).json()


@pytest.fixture
def agent(client):
    return Agent(client)


def pick(events, type_):
    return [data for kind, data in events if kind == type_]
