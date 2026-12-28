"""Customer messages, the owner's own offer and questions in Urdu script."""

import csv
import io

import pytest

from app.agent import messages
from app.agent.runner import Runner
from app.api import routes
from app.domain.urdu import to_roman
from tests.conftest import pick

SHOPS = ("restaurant", "salon", "clothing")


class Writer:
    """Stands in for Gemini when only the message matters."""

    def __init__(self, text):
        self.text = text

    def write_message(self, *args):
        return self.text


def live_shop(agent, shop):
    run_id, offer = agent.offer(shop)
    agent.post(run_id, "approve", plan_version=offer["plan_version"])
    return run_id, offer["summary"]


@pytest.mark.parametrize("shop", SHOPS)
@pytest.mark.parametrize("language", ["roman", "english"])
def test_a_message_states_every_condition_and_nothing_is_sent(agent, client, shop, language):
    run_id, s = live_shop(agent, shop)
    m = client.get(f"/api/runs/{run_id}/message", params={"language": language}).json()
    assert f"{s['discount_pct']}%" in m["text"] and f"Rs {s['min_bill']:,}" in m["text"] and f"Rs {s['discount_cap']:,}" in m["text"]
    assert m["sent"] == 0 and "{{" not in m["text"] and m["own_code"] == (s["action"] != "reprice")


def test_no_message_before_approval(agent, client):
    run_id, _ = agent.offer("restaurant")
    assert client.get(f"/api/runs/{run_id}/message").status_code == 409


def test_the_list_has_a_message_only_for_people_who_get_the_offer(agent, client):
    run_id, _ = live_shop(agent, "restaurant")
    rows = list(csv.DictReader(io.StringIO(client.get(f"/api/runs/{run_id}/offer-list.csv").text)))
    assert all((r["gets_offer"] == "yes" and r["code"] in r["message"]) or (r["gets_offer"] == "no" and not r["message"]) for r in rows)


@pytest.mark.parametrize("extra", ["Hurry, last chance!", "Sirf aaj!", "You save 90%.", "See https://x.example"])
def test_gemini_cannot_add_pressure_numbers_or_links(agent, extra):
    run_id, s = live_shop(agent, "restaurant")
    good = messages.draft(run_id, "english", None)["text"]
    marks = "{{shop}} {{discount}} {{bill}} {{cap}} {{code}}" + (" {{gift}}" if s["gift"] else "")
    assert messages.draft(run_id, "english", Writer(marks))["written_by"] == "Gemini"
    refused = messages.draft(run_id, "english", Writer(f"{marks} {extra}"))
    assert refused["written_by"] == "Built-in wording" and refused["text"] == good
    assert messages.draft(run_id, "english", Writer("Come to {{shop}}"))["written_by"] == "Built-in wording"  # conditions are missing


@pytest.mark.parametrize("shop", SHOPS)
def test_the_owner_can_put_his_own_offer_on_the_table(agent, client, shop):
    run_id, offer = agent.offer(shop)
    s, before = offer["summary"], agent.state(run_id)
    assert agent.post(run_id, "try", discount_pct=60, min_bill=s["min_bill"]).json()["passed"] is False
    small = {"discount_pct": 5, "min_bill": s["min_bill"], "gift": False}
    assert agent.post(run_id, "try", **small).json()["passed"] is True
    assert agent.state(run_id) == before  # trying changes nothing

    version = agent.post(run_id, "own", **small).json()["plan_version"]
    new = pick([(e["type"], e["data"]) for e in agent.state(run_id)["events"]], "offer")[-1]
    assert new["by_owner"] and new["summary"]["discount_pct"] == 5
    assert agent.post(run_id, "approve", plan_version=offer["plan_version"]).status_code == 409  # the old offer is gone
    assert agent.post(run_id, "approve", plan_version=version).status_code == 200
    assert pick(agent.next(run_id), "result")  # and it is judged like any other


def test_a_bad_own_offer_never_reaches_the_table(agent):
    run_id, offer = agent.offer("restaurant")
    s = offer["summary"]
    for body in ({"discount_pct": 60, "min_bill": s["min_bill"]}, {"discount_pct": 5, "min_bill": s["min_bill"] * 20},
                 {"discount_pct": s["discount_pct"], "min_bill": s["min_bill"], "gift": s["gift"]}):
        assert agent.post(run_id, "own", **body).status_code == 409
    assert agent.post(run_id, "own", discount_pct=0, min_bill=500).status_code == 422
    assert agent.post(run_id, "approve", plan_version=offer["plan_version"]).status_code == 200
    assert agent.post(run_id, "own", discount_pct=5, min_bill=s["min_bill"]).status_code == 409


@pytest.mark.parametrize("question,tool", [
    ("میری سیلز کیوں گر رہی ہے", "find_leaks"), ("اگر ۳۰ فیصد ڈسکاؤنٹ دوں تو", "try_offer"), ("سب سے اچھے گاہک کون ہیں", "best_customers"),
    ("کون سا دن کمزور ہے", "compare_days")])
def test_questions_in_urdu_script(client, question, tool):
    r = client.post("/api/advice", json={"scope": "business", "id": "restaurant", "question": question}).json()
    assert r["answered"] and r["evidence"][0]["tool"] == tool
    if tool == "try_offer":
        assert r["evidence"][0]["input"]["discount_pct"] == 30


def test_urdu_script_does_not_get_around_the_limits(client):
    r = client.post("/api/advice", json={"scope": "business", "id": "restaurant", "question": "مقابلہ کی سیلز کیا ہے"}).json()
    assert r["answered"] is False
    assert to_roman("بجٹ ۴۰ ہزار") == "budget 40 hazar" and to_roman("دنیا") == "دنیا"


def test_an_owner_can_refuse_in_urdu_script(agent):
    run_id, _ = agent.offer("restaurant")
    r = agent.post(run_id, "refuse", text="۱۰ فیصد سے زیادہ نہیں")
    assert r.status_code == 200 and "at most 10% off" in r.json()["understood"]
