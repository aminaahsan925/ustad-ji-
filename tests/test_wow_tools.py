"""The time machine, the 1,000 futures and the khata photo."""

import base64
import json
from datetime import date, timedelta
from types import SimpleNamespace

import pytest

from app.agent.planners import GeminiPlanner
from app.agent.runner import Runner
from app.api import routes
from app.data import books, repository as repo
from app.domain import futures, simulator, time_machine
from app.domain.overview import Book

JPEG = base64.b64encode(b"\xff\xd8\xff" + b"0" * 40).decode()
LEAK = {"restaurant": "lost_customers", "salon": "quiet_day", "clothing": "discounts"}


# Time machine

@pytest.mark.parametrize("shop,week,waited", [("restaurant", 6, 2), ("salon", 4, 4), ("clothing", 5, 3)])
def test_he_finds_the_week_he_would_have_caught_it(client, shop, week, waited):
    r = client.get(f"/api/businesses/{shop}/time-machine", params={"leak": LEAK[shop]}).json()
    assert (r["caught"]["week"], r["weeks_lost"]) == (week, waited)
    assert r["cost_of_waiting"] == round(r["size_now"] * waited / 4) and len(r["sales"]) == 8


def test_the_past_cannot_see_the_future(client):
    """Changing what happened later must not change what he saw earlier."""
    book = books.get("clothing", repo.limits("clothing"))
    cut = book.weeks[4] + timedelta(days=6)
    plain = [{k: v for k, v in s.items() if k != "date"} for s in book.sales]
    other = [s | {"amount": s["amount"] * 3} if date.fromisoformat(s["day"]) > cut else s for s in plain]
    a, b = (time_machine.replay(Book(x, book.weather, book.limits), "discounts")["looks"][:2] for x in (plain, other))
    assert a == b


def test_an_alarm_that_did_not_come_true_is_not_counted(client):
    looks = client.get("/api/businesses/restaurant/time-machine", params={"leak": "lost_customers"}).json()["looks"]
    assert [x["sure"] for x in looks] == [False, False, True, True, True]
    assert looks[0]["size"] > 0 and looks[0]["stayed_away_pct"] < 80


def test_time_machine_needs_a_real_business_and_leak(client):
    assert client.get("/api/businesses/nobody/time-machine", params={"leak": "discounts"}).status_code == 404
    assert client.get("/api/businesses/salon/time-machine", params={"leak": "rent"}).status_code == 422


# 1,000 futures

@pytest.mark.parametrize("shop", LEAK)
def test_a_rehearsal_is_repeatable_and_changes_nothing(agent, client, shop):
    run_id, _ = agent.offer(shop)
    before = agent.state(run_id)
    r = client.get(f"/api/runs/{run_id}/futures").json()
    assert len(r["outcomes"]) == 1000 and r["outcomes"] == sorted(r["outcomes"])
    assert r["win_pct"] == round(sum(o > 0 for o in r["outcomes"]) / 10) and r["bad"] <= r["middle"] <= r["good"]
    assert client.get(f"/api/runs/{run_id}/futures").json() == r and agent.state(run_id) == before


def test_the_rehearsal_warns_about_the_offer_that_later_fails(agent, client):
    run_id, _ = agent.offer("salon")
    assert client.get(f"/api/runs/{run_id}/futures").json()["win_pct"] < 50


def test_the_rehearsal_never_reads_the_simulators_answers(agent, client, monkeypatch):
    run_id, _ = agent.offer("restaurant")
    before = client.get(f"/api/runs/{run_id}/futures").json()
    monkeypatch.setattr(simulator, "CHANCES", None)
    assert client.get(f"/api/runs/{run_id}/futures").json() == before
    assert not hasattr(futures, "simulator")


def test_break_even_is_right_by_hand(agent, client):
    """Each extra customer earns 250. Each of the 11 who would come anyway costs 250. So 11 extra pay for them."""
    run_id, _ = agent.offer("restaurant")
    r = client.get(f"/api/runs/{run_id}/futures").json()
    assert (r["anyway"], r["break_even"]) == (11, 11) and abs(r["profit_each"] - r["given_each"]) <= 1


def test_no_rehearsal_without_an_offer(agent, client):
    run_id = agent.start("tea")
    agent.stream(run_id)
    assert client.get(f"/api/runs/{run_id}/futures").status_code == 409


# Khata photo

class Reader:
    def __init__(self, reply):
        self.models, self.reply, self.asked = self, reply, None

    def generate_content(self, model, contents, config):
        self.asked = contents
        return SimpleNamespace(text=self.reply, function_calls=None)


def with_reader(monkeypatch, reply):
    reader = Reader(reply if isinstance(reply, str) else json.dumps({"rows": reply}))
    monkeypatch.setattr(routes, "runner", Runner(GeminiPlanner(reader)))
    return reader


ROW = {"date": "2026-12-21", "customer": "Ahmed", "amount": 1450, "offer": "", "discount": 0, "unsure": False}


def test_a_page_becomes_rows_and_doubt_is_marked(client, monkeypatch):
    reader = with_reader(monkeypatch, [ROW, ROW | {"unsure": True}, ROW | {"amount": None}, ROW | {"date": "2099-01-01"},
                                       ROW | {"date": "kal"}, ROW | {"customer": " "}, ROW | {"discount": 400}])
    r = client.post("/api/khata", json={"image": JPEG}).json()
    assert [x["look"] for x in r["rows"]] == [[], ["hard to read"], ["no clear amount"], ["check the date"], ["no clear date"],
                                              ["no customer"], ["check the discount"]]
    assert r["to_check"] == 6 and r["rows"][2]["amount"] is None
    assert reader.asked[0].inline_data.mime_type == "image/jpeg"


@pytest.mark.parametrize("image", ["not a photo at all, sorry", base64.b64encode(b"%PDF-1.7 something else").decode()])
def test_only_photos_reach_gemini(client, monkeypatch, image):
    reader = with_reader(monkeypatch, [ROW])
    assert client.post("/api/khata", json={"image": image}).status_code == 422 and reader.asked is None


def test_an_empty_or_broken_reading_is_admitted(client, monkeypatch):
    with_reader(monkeypatch, [])
    assert client.post("/api/khata", json={"image": JPEG}).status_code == 422
    with_reader(monkeypatch, "sorry")
    assert client.post("/api/khata", json={"image": JPEG}).status_code == 503


def test_without_gemini_he_says_so(client):
    r = client.post("/api/khata", json={"image": JPEG})
    assert r.status_code == 503 and "Gemini" in r.json()["detail"]
