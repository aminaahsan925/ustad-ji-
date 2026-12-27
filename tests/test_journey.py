"""The agent stays with a business: it moves from leak to leak, remembers failures and learns from real sales."""

import csv
import io
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.data import importer, repository as repo
from app.data.db import tx
from app.domain import playbook
from tests.conftest import pick
from tests.test_upload import upload


def finish(agent, run_id):
    """Approve the waiting offer and let time pass until the agent is done with it."""
    offer = [e["data"] for e in agent.state(run_id)["events"] if e["type"] == "offer"][-1]
    assert agent.post(run_id, "approve", plan_version=offer["plan_version"]).status_code == 200
    while agent.state(run_id)["status"] == "RUNNING":
        agent.next(run_id)
    return offer


def keep_going(agent, run_id):
    response = agent.post(run_id, "continue")
    assert response.status_code == 201, response.text
    following = response.json()["run_id"]
    return following, agent.stream(following)


def test_the_bakery_journey(agent):
    run_id = agent.start("bakery")
    agent.stream(run_id)
    offers = [finish(agent, run_id)]
    while True:
        run_id, events = keep_going(agent, run_id)
        # Facts are carried over, so only the memory and the ranking come before planning.
        assert [s["tool"] for s in pick(events, "step_started")][:2] == ["recall_lessons", "rank_leaks"]
        if not pick(events, "offer"):
            break
        offers.append(finish(agent, run_id))
    journey = agent.state(run_id)["journey"]
    assert [(s["leak"], s["approach"], s["decision"]) for s in journey["stops"]] == [
        ("lost_customers", "discount", "KEEP"), ("quiet_day", "discount", "STOP"),
        ("quiet_day", "gift", "KEEP"), ("discounts", "discount", "KEEP")]
    assert offers[2]["summary"]["discount_pct"] == 0 and "free coffee" in offers[2]["headline"]
    assert journey["extra_profit"] == sum(s["extra_profit"] for s in journey["stops"]) > 0
    assert journey["stops"][1]["extra_profit"] < 0  # the failure stays in the total
    assert pick(events, "verdict")[0]["why"] == "all_done"


def test_continuing_twice_gives_one_run_and_never_early(agent):
    run_id = agent.start("salon")
    assert agent.post(run_id, "continue").status_code == 409
    agent.stream(run_id)
    finish(agent, run_id)
    with ThreadPoolExecutor(5) as pool:
        runs = {r.json()["run_id"] for r in pool.map(lambda _: agent.post(run_id, "continue"), range(5))}
    assert len(runs) == 1


def test_the_owners_limits_and_decisions_are_remembered(agent):
    run_id = agent.start("bakery")
    agent.stream(run_id)
    agent.post(run_id, "refuse", text="12% se zyada nahi")
    agent.stream(run_id)
    offer = [e["data"] for e in agent.state(run_id)["events"] if e["type"] == "offer"][-1]
    agent.post(run_id, "approve", plan_version=offer["plan_version"])
    agent.post(run_id, "stop")
    following, events = keep_going(agent, run_id)
    state = agent.state(following)
    assert state["limits"]["max_discount_pct"] == 12 and state["journey"]["stops"][0]["decision"] == "OWNER"
    assert pick(events, "verdict")[0]["chosen"] == "quiet_day"  # it does not push the stopped idea again
    assert "owner stopped" in agent.ask(following, "What have you tried before?")["answer"]


def test_a_gift_only_offer_cannot_lose_its_gift(agent):
    run_id = agent.start("salon")
    agent.stream(run_id)
    finish(agent, run_id)
    following, _ = keep_going(agent, run_id)
    response = agent.post(following, "refuse", text="no gift")
    assert response.status_code == 409 and "only the gift" in response.json()["detail"]
    assert agent.state(following)["status"] == "AWAITING_APPROVAL"


@pytest.mark.parametrize("lessons, expected", [
    ([], "discount"), ([("quiet_day", "discount", "STOP")], "gift"),
    ([("quiet_day", "discount", "STOP"), ("quiet_day", "gift", "STOP")], None),
    ([("quiet_day", "discount", "KEEP")], None), ([("quiet_day", "discount", "OWNER")], None),
    ([("lost_customers", "discount", "STOP")], "discount")])
def test_the_playbook_never_repeats_a_failure(lessons, expected):
    known = [dict(zip(("leak", "approach", "decision"), x)) for x in lessons]
    assert playbook.next_approach("quiet_day", known) == expected


# Real sales

def own_business(agent, client):
    limits = repo.limits("restaurant")
    business_id = upload(client, importer.export_csv("restaurant"), **limits).json()["business_id"]
    run_id = agent.start(business_id)
    offer = pick(agent.stream(run_id), "offer")[0]
    agent.post(run_id, "approve", plan_version=offer["plan_version"])
    return business_id, run_id


def add_sales(client, business_id, rows):
    text = "date,customer,amount,offer,discount\n" + "\n".join(",".join(map(str, r)) for r in rows)
    return client.post(f"/api/businesses/{business_id}/sales", json={"csv": text})


def test_an_offer_is_judged_on_the_owners_real_sales(agent, client):
    business_id, run_id = own_business(agent, client)
    people = list(csv.DictReader(io.StringIO(client.get(f"/api/runs/{run_id}/offer-list.csv").text)))
    offered = [p["customer"] for p in people if p["gets_offer"] == "yes"]
    held = [p["customer"] for p in people if p["gets_offer"] == "no"]
    assert (len(offered), len(held)) == (143, 71) and all(p["code"] for p in people if p["gets_offer"] == "yes")

    # 60 offered people pay Rs 1,600 after 20% off a Rs 2,000 bill. 10 held-back people pay the full Rs 2,000.
    rows = [("2026-12-26", c, 1600, "Win back", 20) for c in offered[:60]] + [("2026-12-26", c, 2000, "", "") for c in held[:10]]
    assert add_sales(client, business_id, rows).json() == {"added": 70, "from": "2026-12-26", "to": "2026-12-26"}
    events = agent.next(run_id)
    assert pick(events, "time_passed")[0]["simulated"] is False
    measured = pick(events, "result")[0]["measured"]
    assert (measured["offered_bought"], measured["held_bought"]) == (60, 10)
    assert measured["profit"] == 60 * (1600 - 1200)


def test_new_sales_make_the_agent_look_again(agent, client):
    business_id, run_id = own_business(agent, client)
    while agent.state(run_id)["status"] == "RUNNING":
        agent.next(run_id)
    add_sales(client, business_id, [(f"2027-01-{d:02d}", f"N{i}", 900, "", "") for d in (2, 9, 16) for i in range(40)])
    _, events = keep_going(agent, run_id)
    tools = [s["tool"] for s in pick(events, "step_started")]
    assert "recall_lessons" in tools and "read_sales" in tools


def test_the_same_sales_cannot_be_added_twice(agent, client):
    business_id = upload(client, importer.export_csv("salon")).json()["business_id"]
    rows = [("2026-12-28", "C0001", 900, "", "")]
    assert add_sales(client, business_id, rows).status_code == 200
    again = add_sales(client, business_id, rows)
    assert again.status_code == 422 and "must start after" in again.json()["detail"]["problems"][0]
    assert add_sales(client, "bakery", rows).status_code == 409


def test_a_transaction_inside_another_is_refused():
    """Two connections per request once made servers block each other under load."""
    with tx(), pytest.raises(RuntimeError, match="open transaction"):
        repo.sales("bakery")
    assert repo.sales("bakery")
