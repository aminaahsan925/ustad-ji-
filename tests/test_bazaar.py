"""The brief's own scenario: a restaurant, a salon and a clothing shop share Rs 50,000. Then the salon refuses
anything above 15% and the budget is cut to Rs 40,000."""

import pytest

from app.agent.planners import PlannerError
from app.agent.runner import Runner
from app.api import routes
from app.domain import shared

THREE = ["restaurant", "salon", "clothing"]
REFUSAL = "The salon says nothing above 15%. Budget is now 40,000."


def start(client, shops=THREE, budget=50_000):
    response = client.post("/api/bazaars", json={"shops": shops, "budget": budget})
    assert response.status_code == 201, response.text
    return work(client, response.json())


def work(client, state):
    for _ in range(20):
        if state["status"] not in ("EXAMINING", "PLANNING"):
            return state
        state = client.post(f"/api/bazaars/{state['bazaar_id']}/step").json()
    raise AssertionError("the agent never finished")


def send(client, state, action, **body):
    return client.post(f"/api/bazaars/{state['bazaar_id']}/{action}", json=body)


def last(state, kind):
    return [e["data"] for e in state["events"] if e["type"] == kind][-1]


def approve(client, state, shop):
    part = next(p for p in last(state, "plan")["parts"] if p["shop"] == shop)
    response = send(client, state, "approve", shop=shop, fingerprint=part["fingerprint"])
    assert response.status_code == 200, response.text
    return response.json()


def parts(state):
    return {p["shop"]: p for p in last(state, "plan")["parts"]}


def test_the_brief_scenario_from_start_to_finish(client):
    state = start(client)
    first, plan = parts(state), last(state, "plan")
    assert plan["max_cost"] <= 50_000 and plan["name"] == "Follow the return" and plan["reach"] > plan["other_reach"]
    assert sum(p["max_cost"] for p in first.values()) == plan["max_cost"]
    assert first["clothing"]["discount_pct"] == 20 and first["clothing"]["blocked"][0]["discount_pct"] == 25
    state = approve(client, approve(client, state, "clothing"), "restaurant")
    assert state["status"] == "AWAITING_APPROVAL"

    state = work(client, send(client, state, "change", text=REFUSAL).json())
    second, plan = parts(state), last(state, "plan")
    assert second["salon"]["discount_pct"] == 15 and plan["max_cost"] <= 40_000 and plan["budget"] == 40_000
    assert second["clothing"] == first["clothing"] | {"approved": True}      # untouched, so its approval stands
    assert second["restaurant"]["discount_pct"] == 20 and not second["restaurant"]["approved"]
    assert plan["changed"]["same"] == ["Clothing shop"] and len(plan["changed"]["changed"]) == 2

    state = approve(client, state, "salon")
    assert send(client, state, "next").status_code == 409                    # one shop has not agreed yet
    state = approve(client, state, "restaurant")
    assert state["status"] == "LIVE" and last(state, "launched")["messages_sent"] == 0
    state = send(client, state, "next").json()
    result = last(state, "results")
    assert state["status"] == "DONE" and result["extra_profit"] == sum(s["extra_profit"] for s in result["shops"])
    assert result["spent"] <= 40_000 and result["simulated"]
    assert {s["shop"]: s["decision"] for s in result["shops"]}["salon"] == "STOP"
    assert all(c["done"] for c in state["checklist"]) and len(state["checklist"]) == 5


def test_nothing_is_ticked_before_it_happens(client):
    state = client.post("/api/bazaars", json={"shops": THREE, "budget": 50_000}).json()
    assert not any(c["done"] for c in state["checklist"])
    state = work(client, state)
    assert [c["done"] for c in state["checklist"]] == [True, True, True, True, False]


def test_an_old_approval_cannot_be_used_after_a_change(client):
    state = start(client)
    old = parts(state)["salon"]["fingerprint"]
    state = work(client, send(client, state, "change", text=REFUSAL).json())
    assert send(client, state, "approve", shop="salon", fingerprint=old).status_code == 409


@pytest.mark.parametrize("text, code", [
    ("15% se zyada nahi", 422),                 # which shop?
    ("I do not like it", 422),
    ("The salon budget is 20,000", 422),        # the budget is shared
    ("The salon says nothing above 30%", 409),  # it already fits
    ("Budget is now 50,000", 409),
])
def test_unclear_words_are_asked_again(client, text, code):
    state = start(client)
    assert send(client, state, "change", text=text).status_code == code
    assert client.get(f"/api/bazaars/{state['bazaar_id']}").json()["status"] == "AWAITING_APPROVAL"


def test_roman_urdu_and_a_budget_on_its_own(client):
    state = start(client)
    state = work(client, send(client, state, "change", text="Salon: 15% se zyada nahi").json())
    assert parts(state)["salon"]["discount_pct"] == 15 and state["budget"] == 50_000
    state = work(client, send(client, state, "change", text="budget 40 hazar").json())
    assert state["budget"] == 40_000 and last(state, "plan")["max_cost"] <= 40_000


def test_a_shop_hurt_by_rain_is_told_to_keep_its_money(client):
    state = start(client, ["restaurant", "tea"])
    assert parts(state)["tea"] == {"shop": "tea", "title": "Tea house", "sits_out": "no leak worth your money"}
    assert approve(client, state, "restaurant")["status"] == "LIVE"


def test_too_little_money_leaves_the_weakest_shop_out_or_makes_no_plan(client):
    state = start(client, budget=18_000)
    assert "sits_out" in parts(state)["salon"] and last(state, "plan")["max_cost"] <= 18_000
    assert start(client, budget=1_000)["status"] == "NO_PLAN"


def test_bad_requests(client):
    for shops, code in ((["restaurant", "restaurant"], 409), (["restaurant", "nothing"], 404), (["salon"], 422)):
        assert client.post("/api/bazaars", json={"shops": shops, "budget": 50_000}).status_code == code
    assert client.post("/api/bazaars/none/step").status_code == 404


@pytest.mark.parametrize("budget", range(5_000, 400_000, 13_000))
def test_a_split_never_breaks_the_budget_or_the_customer_list(budget):
    shops = {"a": {"cap": 250, "stake": 743, "invitable": 143}, "b": {"cap": 380, "stake": 214, "invitable": 168},
             "c": {"cap": 600, "stake": 764, "invitable": 264}}
    for method in shared.METHODS:
        plan = shared.split(method, shops, budget)
        assert plan["max_cost"] <= budget
        for shop, row in plan["shops"].items():
            assert row["invited"] == 0 or shared.LEAST_INVITED <= row["invited"] <= shops[shop]["invitable"]


class FakeGemini:
    name = "gemini"

    def __init__(self, broken=False):
        self.broken, self.asked = broken, []

    def pick(self, system, tools, situation):
        if self.broken:
            raise PlannerError("down")
        (tool, (_, params)), = tools.items()
        self.asked.append(tool)
        return tool, {name: p["enum"][-1] for name, p in params.items()} | {"reason": "This one looks most serious."}

    def write(self, task, facts):
        return "This plan reaches {{reach}} and the other reaches {{other}}. It costs at most {{max_cost}}."

    def read_refusal(self, text):
        return {"max_discount_pct": 15, "budget": 40_000, "gift_allowed": None}


def test_gemini_chooses_reads_and_explains(client, monkeypatch):
    fake = FakeGemini()
    monkeypatch.setattr(routes, "runner", Runner(fake))
    state = start(client)
    steps = [e["data"] for e in state["events"] if e["type"] == "step"]
    assert steps[0]["result"]["shop"] == "clothing" and steps[0]["planner"] == "Gemini"
    assert steps[0]["reason"] == "This one looks most serious." and last(state, "plan")["written_by"] == "Gemini"
    state = work(client, send(client, state, "change", text=REFUSAL).json())
    assert last(state, "changed")["read_by"] == "Gemini" and parts(state)["salon"]["discount_pct"] == 15


def test_the_campaign_survives_gemini_failing(client, monkeypatch):
    monkeypatch.setattr(routes, "runner", Runner(FakeGemini(broken=True)))
    state = start(client)
    assert state["status"] == "AWAITING_APPROVAL" and state["engine"] == "fallback" and last(state, "fallback")
