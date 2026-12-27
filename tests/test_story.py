"""The whole story, through the same API the page uses."""

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from app.data import repository as repo
from app.agent import campaign, store, words
from app.api import routes
from app.config import settings
from app.data.db import tx
from tests.conftest import pick


def test_restaurant_the_offer_goes_on_trial_and_is_narrowed(agent):
    run_id = agent.start("restaurant", "weather")
    events = agent.stream(run_id)
    verdict = pick(events, "verdict")[0]
    assert verdict["chosen"] == "lost_customers" and verdict["guess"]["result"] == "wrong"
    steps = {e["tool"]: e["result"] for e in pick(events, "step_finished")}
    assert steps["test_easy_fix"]["broken"] == ["25% is above the 20% discount limit", "20.0% margin is below the 25% limit"]
    assert len(steps["get_segments"]["segments"]) == 3 and len(steps["compare_targets"]["options"]) == 2

    seen = len(agent.state(run_id)["events"])
    refused = agent.post(run_id, "refuse", text="15% se zyada nahi, budget 40 hazar").json()
    assert refused["understood"] == ["at most 15% off", "budget Rs 40,000"]
    events = agent.stream(run_id, seen)
    assert "24.7%" in pick(events, "blocked")[0]["reasons"][0]
    assert [e["tool"] for e in pick(events, "step_started")] == ["check_offer", "repair_offer"]  # facts are kept
    offer = pick(events, "offer")[0]
    s = offer["summary"]
    assert (s["customers"], s["held_back"], s["discount_pct"], s["min_bill"], s["margin_pct"]) == (143, 71, 15, 1_100, 25.1)
    assert s["max_cost"] <= 40_000

    assert agent.post(run_id, "approve", plan_version=offer["plan_version"]).json()["messages_sent"] == 0
    first = pick(agent.next(run_id), "result")[0]
    m = first["measured"]
    assert first["decision"] == "NARROW" and first["drop"] == ["long_gone"] and first["status"] == "RUNNING"
    assert m["profit"] - m["expected"] == m["extra_profit"] and 0 < m["extra_profit"] < m["profit"] / 2
    view = agent.client.get(f"/api/runs/{run_id}/campaign").json()
    assert view["codes_stopped"] == 55 and view["codes_used"] == 35

    last = agent.next(run_id)
    assert pick(last, "result")[0]["decision"] == "KEEP"
    report = pick(last, "report")[0]
    assert report["extra_profit"] == m["extra_profit"] + pick(last, "result")[0]["measured"]["extra_profit"]
    assert agent.state(run_id)["status"] == "DONE"
    assert agent.post(run_id, "next").status_code == 409


def test_salon_the_agent_stops_its_own_failed_offer(agent):
    run_id, offer = agent.offer("salon", "competitor")
    assert offer["summary"]["day"] == 1 and "Tuesday" in offer["headline"]
    agent.post(run_id, "approve", plan_version=offer["plan_version"])
    result = pick(agent.next(run_id), "result")[0]
    assert result["decision"] == "STOP" and result["measured"]["extra_profit"] < 0
    assert result["measured"]["offered_bought"] > 0
    state = agent.state(run_id)
    assert state["status"] == "DONE"
    assert agent.client.get(f"/api/runs/{run_id}/campaign").json()["example_codes"] == []


def test_clothing_a_smaller_discount_earns_more(agent):
    run_id = agent.start("clothing", "lost_customers")
    events = agent.stream(run_id)
    assert pick(events, "verdict")[0]["headline"] == "Sales went up, but profit went down."
    offer = pick(events, "offer")[0]
    assert offer["summary"]["discount_pct"] == 20 and "Mega sale" in offer["headline"]
    agent.post(run_id, "approve", plan_version=offer["plan_version"])
    result = pick(agent.next(run_id), "result")[0]
    assert result["decision"] == "KEEP" and result["measured"]["signal"] == "clear"
    assert not agent.client.get(f"/api/runs/{run_id}/campaign").json()["uses_codes"]


def test_tea_house_the_agent_tells_the_owner_to_keep_his_money(agent):
    run_id = agent.start("tea", "weather")
    events = agent.stream(run_id)
    verdict = pick(events, "verdict")[0]
    assert verdict["why"] == "weather" and verdict["guess"]["result"] == "right"
    assert not pick(events, "offer") and agent.state(run_id)["status"] == "NO_ACTION"


@pytest.mark.parametrize("business, suspect, expected", [
    ("restaurant", "competitor", "untestable"), ("restaurant", "lost_customers", "right"),
    ("restaurant", "discounts", "wrong"), ("salon", "weather", "untestable"), ("tea", "lost_customers", "partly")])
def test_the_owners_guess_gets_an_honest_answer(agent, business, suspect, expected):
    assert pick(agent.stream(agent.start(business, suspect)), "verdict")[0]["guess"]["result"] == expected


def test_a_vague_refusal_is_asked_again_and_changes_nothing(agent):
    run_id, _ = agent.offer()
    response = agent.post(run_id, "refuse", text="mujhe pasand nahi")
    assert response.status_code == 422 and "clear limit" in response.json()["detail"]
    assert agent.state(run_id)["status"] == "AWAITING_APPROVAL"
    assert agent.post(run_id, "refuse", text="30% is fine").status_code == 409


def test_no_gift_is_respected(agent):
    run_id, _ = agent.offer()
    seen = len(agent.state(run_id)["events"])
    agent.post(run_id, "refuse", text="nothing above 15% and no dessert")
    offer = pick(agent.stream(run_id, seen), "offer")[0]
    assert offer["summary"]["gift"] is False


# Approval

def test_old_blocked_or_changed_offers_cannot_be_approved(agent):
    run_id, first = agent.offer()
    agent.post(run_id, "refuse", text="15%")
    agent.stream(run_id)
    plans = {p["state"]: p["version"] for p in agent.state(run_id)["plans"]}
    for state in ("refused", "blocked"):
        response = agent.post(run_id, "approve", plan_version=plans[state])
        assert response.status_code == 409 and state in response.json()["detail"]
    with tx() as db:
        plan = store.plans(db, run_id)[-1]["plan"] | {"discount_pct": 50}
        db.run("UPDATE plans SET plan = ? WHERE run_id = ? AND version = ?", json.dumps(plan), run_id, plans["proposed"])
    response = agent.post(run_id, "approve", plan_version=plans["proposed"])
    assert response.status_code == 409 and "Margin Guardian" in response.json()["detail"]


def test_nothing_happens_before_approval(agent, client):
    run_id, _ = agent.offer()
    assert agent.post(run_id, "next").status_code == 409
    assert client.get(f"/api/runs/{run_id}/campaign").status_code == 409


# Till

def codes(agent, run_id):
    return agent.client.get(f"/api/runs/{run_id}/campaign").json()["example_codes"]


def test_a_code_works_once(agent):
    run_id = agent.live()
    code = codes(agent, run_id)[0]
    assert "at least" in agent.post(run_id, "redeem", code=code, bill=500).json()["detail"]
    assert agent.post(run_id, "redeem", code=code.lower(), bill=1_500).json()["to_pay"] == 1_200
    assert "already used" in agent.post(run_id, "redeem", code=code, bill=1_500).json()["detail"]
    assert "does not exist" in agent.post(run_id, "redeem", code="NOPE22", bill=1_500).json()["detail"]


def test_twenty_tills_cannot_use_one_code_twice(agent):
    run_id = agent.live()
    code = codes(agent, run_id)[0]
    with ThreadPoolExecutor(20) as pool:
        results = list(pool.map(lambda _: agent.post(run_id, "redeem", code=code, bill=1_500).status_code, range(20)))
    assert sorted(results) == [200] + [409] * 19


def test_a_quiet_day_code_only_works_on_that_day(agent):
    run_id = agent.live("salon")
    code = codes(agent, run_id)[0]
    with pytest.raises(campaign.Refused, match="only works on Tuesday"):
        campaign.redeem(run_id, code, 1_500, today=4)
    assert campaign.redeem(run_id, code, 1_500, today=1)["accepted"]


def test_real_use_at_the_till_counts_in_the_trial(agent):
    run_id = agent.live()
    agent.post(run_id, "redeem", code=codes(agent, run_id)[0], bill=5_000)
    agent.next(run_id)
    with tx() as db:
        assert [o["bill"] for o in store.outcomes(db, run_id)].count(5_000) == 1


def test_stopping_disables_every_code(agent):
    run_id = agent.live()
    code = codes(agent, run_id)[0]
    assert agent.post(run_id, "stop").status_code == 200
    assert agent.post(run_id, "redeem", code=code, bill=1_500).status_code == 409


def test_spending_never_passes_the_budget(agent):
    for business in ("restaurant", "salon", "clothing"):
        run_id = agent.live(business)
        agent.next(run_id)
        if agent.state(run_id)["status"] == "RUNNING":
            agent.next(run_id)
        with tx() as db:
            offered = {p["customer_id"] for p in store.trial(db, run_id) if not p["held_back"]}
            spent = sum(o["discount"] + o["gift"] for o in store.outcomes(db, run_id) if o["customer_id"] in offered)
        assert 0 < spent <= agent.state(run_id)["limits"]["budget"]


# Questions

@pytest.mark.parametrize("question, answered, expected", [
    ("What does my competitor charge?", False, "no competitor data"), ("Was it the rain?", True, "2.1%"),
    ("Why not bring back the old offer?", True, "20.0% margin"), ("Who are you targeting?", True, "214 people"),
    ("Are you sure?", True, "No."), ("Why are people held back?", True, "71"),
    ("Will this work?", False, "can't promise"), ("What is the capital of France?", False, "can't answer that")])
def test_questions_use_only_collected_evidence(agent, question, answered, expected):
    run_id, _ = agent.offer()
    reply = agent.ask(run_id, question)
    assert reply["answered"] is answered and expected in reply["answer"]


# Many servers

def test_replay_repeats_nothing(agent):
    run_id = agent.live()
    agent.next(run_id)
    before = agent.state(run_id)
    assert agent.stream(run_id) == agent.stream(run_id)
    assert agent.state(run_id) == before


def test_an_interrupted_run_continues_and_old_servers_cannot_write(agent):
    run_id = agent.start()
    with tx() as db:
        store.take_lease(db, run_id, "one")
    for _ in range(5):
        routes.runner.advance(run_id, "one")
    with tx() as db:
        store.update_run(db, run_id, lease_until=time.time() + 1)
    events = agent.stream(run_id)  # waits for the lease to end, then takes over
    steps = [e["step"] for e in pick(events, "step_started")]
    assert steps == list(range(1, len(steps) + 1)) and pick(events, "offer")
    with pytest.raises(store.LostLease):
        routes.runner.advance(run_id, "one")


def test_two_viewers_see_one_run(agent):
    run_id = agent.start()
    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(agent.stream, [run_id, run_id])
    assert first == second


@pytest.mark.parametrize("path, body, status", [
    ("/api/runs", {"business_id": "zzz"}, 404), ("/api/runs", {"business_id": "tea", "suspect": "aliens"}, 422),
    ("/api/runs/nope/approve", {"plan_version": 1}, 404), ("/api/runs/nope/next", {}, 404),
    ("/api/runs/nope/ask", {"question": "x" * 201}, 422)])
def test_bad_requests_are_rejected(client, path, body, status):
    assert client.post(path, json=body).status_code == status


def test_visitor_limit(agent, client, monkeypatch):
    monkeypatch.setattr(settings, "runs_per_visitor_hour", 1)
    agent.start()
    assert client.post("/api/runs", json={"business_id": "tea"}).status_code == 429


def test_the_agent_cannot_see_the_simulator_or_the_story():
    for path in [*Path("app/agent").glob("*.py"), *Path("app/domain").glob("*.py")]:
        code = path.read_text()
        assert "samples" not in code, path
        if path.name not in ("campaign.py", "simulator.py"):
            assert "simulator" not in code, path
        assert not re.search(r"business_id\s*(==|!=|in)\s*[\"'(\[{]", code), path


def test_generated_wording_is_checked():
    facts = {"extra": "Rs 2,736", "expected": "Rs 7,424"}
    need = ("extra", "expected")
    assert words.usable("Really it added {{extra}}, since {{expected}} would have come anyway.", facts, need)
    for bad in ("It added {{extra}}, or 25%. {{expected}}", "{{extra}} {{expected}} {{secret}}",
                "This proves {{extra}} and {{expected}}.", "About half: {{extra}} {{expected}}", "It worked."):
        assert not words.usable(bad, facts, need), bad


def test_lost_customers_are_really_lost_and_get_a_clue_from_their_own_sales(client):
    people = client.get("/api/businesses/restaurant/lost").json()
    assert len(people) == 8 and [p["spent"] for p in people] == sorted((p["spent"] for p in people), reverse=True)
    sales = repo.sales("restaurant")
    for p in people:
        own = [s for s in sales if s["customer_id"] == p["customer"]]
        assert len(own) >= 2 and max(s["day"] for s in own) == p["last_order"] and sum(s["amount"] for s in own) == p["spent"]
        assert p["clue"].startswith("Clue: ")
    assert client.get("/api/businesses/salon/lost").json() == []
    assert client.get("/api/businesses/nothing/lost").status_code == 404
