"""The live offer: codes, the till check and the passing of time.

Codes stay inside the app. Nothing is sent to customers.
"""

import csv
import io
import secrets
from collections import defaultdict
from dataclasses import asdict
from datetime import date, datetime, timedelta, timezone

from app.agent import store, words
from app.agent.tools import Context
from app.data import repository as repo
from app.data.db import Database, tx
from app.domain import simulator
from app.domain.economics import Plan, discount_at
from app.domain.leaks import DAY_NAMES

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I, which are easy to misread
PAKISTAN = timezone(timedelta(hours=5))
LEAST_REAL_DAYS = 7  # newer sales must cover at least this long to judge an offer
NOTHING = {"bill": 0, "discount": 0, "gift": 0}


class Refused(RuntimeError):
    """The action cannot be done. The message says why."""


def with_codes(people: list[dict], action: str) -> list[dict]:
    """A code for everyone who gets the offer. A changed shop-wide price needs no codes."""
    used: set[str] = set()
    out = []
    for p in people:
        code = None
        if not p["held_back"] and action != "reprice":
            while (code := "".join(secrets.choice(ALPHABET) for _ in range(6))) in used:
                pass
            used.add(code)
        out.append(p | {"code": code})
    return out


def approved_plan(db: Database, run_id: str) -> Plan:
    return Plan(**next(p for p in store.plans(db, run_id) if p["state"] == "approved")["plan"])


def redeem(run_id: str, code: str, bill: int, today: int | None = None) -> dict:
    code = code.strip().upper()
    today = datetime.now(PAKISTAN).weekday() if today is None else today
    with tx() as db:
        run = store.lock_run(db, run_id)
        if run["status"] not in ("RUNNING", "MEASURING"):
            raise Refused("This offer is not live.")
        plan = approved_plan(db, run_id)
        person = next((p for p in store.trial(db, run_id) if p["code"] == code), None)
        if person is None:
            raise Refused("This code does not exist.")
        if person["used_at"] is not None:
            raise Refused(f"This code was already used on a Rs {person['bill']:,} bill.")
        if person["closed"]:
            raise Refused("The agent has stopped the offer for this customer.")
        if plan.day is not None and today != plan.day:
            raise Refused(f"This code only works on {DAY_NAMES[plan.day]}. It is still unused.")
        if bill < plan.min_bill:
            raise Refused(f"The bill must be at least Rs {plan.min_bill:,}. The code is still unused.")
        discount = int(discount_at(plan, bill))
        gift = run["limits"]["gift_cost"] if plan.gift else 0
        if not store.use_code(db, run_id, code, bill, discount, gift):
            raise Refused("This code was already used.")
        return {"accepted": True, "code": code, "bill": bill, "discount": discount, "to_pay": bill - discount,
                "gift": run["limits"]["gift_name"] if plan.gift else None}


def stop(run_id: str) -> dict:
    with tx() as db:
        run = store.lock_run(db, run_id)
        if run["status"] != "RUNNING":
            raise Refused("There is no live offer to stop.")
        store.update_run(db, run_id, status="STOPPED")
        past = [e["data"] for e in store.events_after(db, run_id, 0) if e["type"] == "result"]
        rank = next(s["result"] for s in store.steps(db, run_id) if s["tool"] == "rank_leaks")
        extra = sum(p["measured"]["extra_profit"] for p in past)
        store.add_lesson(db, run, {
            "leak": rank["chosen"], "approach": rank["approach"], "decision": "OWNER", "extra_profit": extra,
            "spent": sum(p["measured"]["spent"] for p in past), "rounds": len(past),
            "simulated": any(p["simulated"] for p in past),
            "text": words.lesson(rank["chosen"], rank["approach"], "OWNER", extra, [])})
        store.add_event(db, run_id, "stopped", {"text": "You stopped the offer. Unused codes no longer work."})
        return {"status": "STOPPED"}


def offer_list(run_id: str) -> str:
    """Who gets the offer and who must not, as a CSV the owner can use. The app never contacts anyone."""
    with tx(write=False) as db:
        people = store.trial(db, run_id)
    if not people:
        raise Refused("There is no approved offer yet.")
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(["customer", "gets_offer", "code"])
    for p in people:
        gets = not p["held_back"] and not p["closed"]
        writer.writerow([p["customer_id"], "yes" if gets else "no", (p["code"] or "") if gets else ""])
    return out.getvalue()


def real_outcomes(sales: list[dict], people: list[dict], gift_cost: int) -> list[dict]:
    """What each person in the trial really bought, from the owner's own newer sales."""
    wanted, found = {p["customer_id"] for p in people}, defaultdict(lambda: [0, 0, 0, False])
    for s in sales:
        if s["customer_id"] in wanted:
            full = round(s["amount"] * 100 / (100 - s["discount_pct"]))
            total = found[s["customer_id"]]
            total[0] += full
            total[1] += full - s["amount"]
            if s["offer"]:
                total[2] += gift_cost
                total[3] = True
    return [{"customer_id": c, "bill": b, "discount": d, "gift": g, "used_offer": used}
            for c, (b, d, g, used) in found.items()]


def view(run_id: str) -> dict:
    with tx(write=False) as db:
        run, people = store.get_run(db, run_id), store.trial(db, run_id)
    if not people:
        raise Refused("There is no approved offer yet.")
    codes = [p for p in people if p["code"]]
    return {"status": run["status"], "uses_codes": bool(codes), "codes_issued": len(codes),
            "codes_used": sum(p["used_at"] is not None for p in codes),
            "codes_stopped": sum(p["closed"] and p["used_at"] is None for p in codes),
            "example_codes": [p["code"] for p in codes if p["used_at"] is None and not p["closed"]][:3]}


def in_round(people: list[dict], outcomes: list[dict], round_: int, action: str) -> list[dict]:
    """Who takes part in a round. Later rounds leave out groups that were stopped and customers who already
    came back, on both sides, so the comparison stays fair."""
    done = {o["customer_id"] for o in outcomes if o["round"] < round_} if action != "reprice" else set()
    return [p for p in people if p["customer_id"] not in done and (round_ == 1 or not p["closed"])]


def two_weeks_pass(run_id: str) -> dict:
    """Uses the owner's newer sales if there are enough, otherwise simulates two weeks. Then the agent judges."""
    with tx(write=False) as db:
        run = store.get_run(db, run_id)
        results = {s["tool"]: s["result"] for s in store.steps(db, run_id) if s["result"] is not None}
        newer = repo.sales_between(db, run["business_id"], run["measured_to"] or "9999")
    if run["status"] != "RUNNING":
        raise Refused("There is no live offer to measure.")
    ctx = Context(run["business_id"], run["limits"], "RUNNING", results=results, cycle=run["cycle"])
    typical, old_discount = ctx.target["typical_bill"], ctx.target["leak"].get("discount_pct", 0)
    with tx() as db:
        run = store.lock_run(db, run_id)
        if run["status"] != "RUNNING":
            raise Refused("There is no live offer to measure.")
        plan, round_ = approved_plan(db, run_id), run["trial_round"] + 1
        people = in_round(store.trial(db, run_id), store.outcomes(db, run_id), round_, plan.action)
        already = {p["customer_id"]: p for p in people if p["used_at"] is not None}  # real use at the till
        first, last = (newer[0]["day"], max(s["day"] for s in newer)) if newer else (None, None)
        real = bool(newer) and (date.fromisoformat(last) - date.fromisoformat(run["measured_to"])).days >= LEAST_REAL_DAYS
        seed = run["business_id"] if run["cycle"] == 1 else f"{run['business_id']}-{run['cycle']}"
        found = real_outcomes(newer, people, run["limits"]["gift_cost"] if plan.gift else 0) if real \
            else simulator.two_weeks(
            f"{seed}-{round_}", plan.action, people, typical, asdict(plan),
            old_discount if plan.action == "reprice" else 0, run["limits"]["gift_cost"])
        if real:
            already = {}  # the owner's sales already include purchases made with a code
        found = [o for o in found if o["customer_id"] not in already]
        found += [{k: p[k] for k in ("customer_id", "bill", "discount", "gift")} | {"used_offer": True}
                  for p in already.values()]
        store.add_outcomes(db, run_id, round_, found)
        store.update_run(db, run_id, status="MEASURING", trial_round=round_, phase=run["phase"] + 1,
                         measured_to=last if real else run["measured_to"])
        store.add_event(db, run_id, "time_passed", {
            "round": round_, "simulated": not real,
            "text": f"Your real sales from {first} to {last}" if real else "Two weeks pass (simulated)"})
        return {"status": "MEASURING", "round": round_, "simulated": not real}


def trial_people(db: Database, run: dict) -> list[dict]:
    """What the agent may see about the latest round: who was in it and what they bought."""
    if run["status"] != "MEASURING":
        return []
    outcomes = store.outcomes(db, run["run_id"])
    people = in_round(store.trial(db, run["run_id"]), outcomes, run["trial_round"], approved_plan(db, run["run_id"]).action)
    bought = {o["customer_id"]: o for o in outcomes if o["round"] == run["trial_round"]}
    return [{"part": p["part"], "held_back": bool(p["held_back"])}
            | {k: (bought.get(p["customer_id"]) or NOTHING)[k] for k in NOTHING} for p in people]


def simulate(seed: str, plan: dict, people: list[dict], typical_bill: int, old_discount_pct: int, gift_cost: int) -> list[dict]:
    """Two simulated weeks for one shop: everybody in the trial, with what they bought or zeros."""
    bought = {o["customer_id"]: o for o in simulator.two_weeks(
        seed, plan["action"], people, typical_bill, plan, old_discount_pct if plan["action"] == "reprice" else 0, gift_cost)}
    nothing = {"bill": 0, "discount": 0, "gift": 0}
    return [p | {k: bought.get(p["customer_id"], nothing)[k] for k in nothing} for p in people]
