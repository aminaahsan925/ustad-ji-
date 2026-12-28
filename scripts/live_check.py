"""Runs the demo against a live URL and records the real pass rate, including failures.

    python scripts/live_check.py https://YOUR-APP.run.app
"""

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = sys.argv[1].rstrip("/") + "/api"


def call(path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        text = response.read().decode()
    return text if path.endswith("/stream") else json.loads(text)


def expect(condition, message):
    if not condition:
        raise AssertionError(message)


def last(state, kind):
    return [e["data"] for e in state["events"] if e["type"] == kind][-1]


def story(business, leak, refusal=None, decision=None):
    def check():
        run = call("/runs", {"business_id": business, "suspect": "weather"})["run_id"]
        call(f"/runs/{run}/stream")
        state = call(f"/runs/{run}")
        expect(last(state, "verdict")["chosen"] == leak, f"wrong leak: {last(state, 'verdict')['chosen']}")
        if leak is None:
            expect(state["status"] == "NO_ACTION", "it should not make an offer")
            return state["engine"]
        if refusal:
            call(f"/runs/{run}/refuse", {"text": refusal})
            call(f"/runs/{run}/stream")
            state = call(f"/runs/{run}")
            expect(last(state, "offer")["summary"]["discount_pct"] <= 15, "the refusal was ignored")
        call(f"/runs/{run}/approve", {"plan_version": last(state, "offer")["plan_version"]})
        call(f"/runs/{run}/next", {})
        call(f"/runs/{run}/stream")
        state = call(f"/runs/{run}")
        expect(last(state, "result")["decision"] == decision, f"wrong decision: {last(state, 'result')['decision']}")
        return state["engine"]
    return check


def journey():
    run = call("/runs", {"business_id": "bakery", "suspect": "weather"})["run_id"]
    for _ in range(6):
        call(f"/runs/{run}/stream")
        state = call(f"/runs/{run}")
        if state["status"] == "NO_ACTION":
            break
        call(f"/runs/{run}/approve", {"plan_version": last(state, "offer")["plan_version"]})
        while call(f"/runs/{run}")["status"] == "RUNNING":
            call(f"/runs/{run}/next", {})
            call(f"/runs/{run}/stream")
        run = call(f"/runs/{run}/continue", {})["run_id"]
    stops = state["journey"]["stops"]
    expect(any(s["decision"] == "STOP" for s in stops), "no failed offer in the journey")
    expect(any(s["approach"] == "gift" for s in stops), "it never tried a second approach")
    expect(state["journey"]["extra_profit"] > 0, "the journey did not add profit")
    return state["engine"]


def bazaar():
    state = call("/bazaars", {"shops": ["restaurant", "salon", "clothing"], "budget": 50_000})
    path = f"/bazaars/{state['bazaar_id']}"

    def work(state):
        while state["status"] in ("EXAMINING", "PLANNING"):
            state = call(path + "/step", {})
        return state

    state = work(state)
    expect(last(state, "plan")["max_cost"] <= 50_000, "over the shared budget")
    state = work(call(path + "/change", {"text": "The salon says nothing above 15%. Budget is now 40,000."}))
    plan = last(state, "plan")
    expect(plan["max_cost"] <= 40_000, "over the smaller budget")
    expect(next(p for p in plan["parts"] if p["shop"] == "salon")["discount_pct"] <= 15, "the salon was ignored")
    for part in plan["parts"]:
        state = call(path + "/approve", {"shop": part["shop"], "fingerprint": part["fingerprint"]})
    state = call(path + "/next", {})
    expect(all(c["done"] for c in state["checklist"]), "a point of the brief is missing")
    return state["engine"]


def head_office():
    done = []
    while "verdict" not in (answer := call("/companies/lazzat/step", {"done": done})):
        done.append(answer["step"]["tool"])
    best = answer["verdict"]["choice"]["chosen"]
    expect(best["branch_id"] == "lazzat-02", "went to the wrong branch")
    expect(call("/businesses/" + best["branch_id"])["change_pct"] < -10, "the branch file is wrong")
    return "gemini" if answer["verdict"]["written_by"] == "Gemini" else "rules"


def questions():
    ask = lambda scope, id_, question: call("/advice", {"scope": scope, "id": id_, "question": question})  # noqa: E731
    reply = ask("business", "restaurant", "Agar 30% discount doon to?")
    expect(reply["evidence"][0]["tool"] == "try_offer" and not reply["evidence"][0]["result"]["review"]["passed"], "30% should break the rules")
    expect(ask("company", "lazzat", "Which branch needs help first?")["answered"], "the company question failed")
    expect(not ask("business", "restaurant", "What does my competitor charge?")["answered"], "it guessed about a competitor")
    return "gemini" if reply["steps_chosen_by"] == "Gemini" else "rules"


checks = [("Questions in the owner's own words, and an honest I can't", questions), ("Head office: 24 branches checked, the worst one found", head_office), ("The brief: three shops share Rs 50,000, the salon refuses, the budget is cut", bazaar)] * 3 + [("Bakery: the whole journey through three leaks", journey)] + [("Restaurant: rain cleared, offer refused, repaired, tried and narrowed",
           story("restaurant", "lost_customers", "15% se zyada nahi, budget 40 hazar", "NARROW"))] * 5 + [
    ("Salon: the agent stops its own failed offer", story("salon", "quiet_day", None, "STOP")),
    ("Clothing shop: a smaller discount earns more", story("clothing", "discounts", None, "KEEP")),
    ("Tea house: rain is guilty, so no money is spent", story("tea", None)),
]
lines, passed = [], 0
for number, (name, check) in enumerate(checks, 1):
    began = time.time()
    try:
        engine, result = check(), "Pass"
        passed += 1
    except (AssertionError, KeyError, IndexError, OSError, ValueError) as error:
        engine, result = "-", f"FAIL: {error}"
    lines.append(f"| {number} | {name} | {result} | {engine} | {time.time() - began:.1f} s |")
    print(lines[-1])

report = "\n".join([
    "# Live test results", "",
    f"- URL: {sys.argv[1]}", f"- Date: {time.strftime('%Y-%m-%d %H:%M %z')}", f"- Passed: {passed} of {len(checks)}",
    "", "`gemini` means Gemini chose the steps. `rules` and `fallback` mean the rule-based planner did.", "",
    "| # | Test | Result | Engine | Time |", "|---|---|---|---|---|", *lines, ""])
out = Path(__file__).resolve().parent.parent / "results" / "test_results.md"
out.parent.mkdir(exist_ok=True)
out.write_text(report)
print(f"\n{passed} of {len(checks)} passed. Saved to {out}")
sys.exit(passed != len(checks))
