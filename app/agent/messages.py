"""A message the owner can copy to his customers. The app writes it and never sends it.

It must state every condition of the offer, and it may not invent a price, a deadline or pressure.
"""

import csv
import io
import logging
import re

from app.agent import store
from app.agent.campaign import Refused, approved_plan
from app.agent.planners import GeminiPlanner, PlannerError
from app.agent.words import fill, rs, usable
from app.data import repository as repo
from app.data.db import tx
from app.domain.economics import Plan
from app.domain.leaks import DAY_NAMES

log = logging.getLogger("izafa.messages")
_PRESSURE = re.compile(r"hurry|last chance|limited|only today|sirf aaj|jaldi|aakhri|akhri|expires?|act now|free money|https?:|www\.", re.I)
_DAYS_ROMAN = ["Peer", "Mangal", "Budh", "Jumeraat", "Jumma", "Hafta", "Itwar"]


def facts_for(plan: Plan, shop: str, gift_name: str, code: str | None, language: str) -> dict[str, str]:
    facts = {"shop": shop, "bill": rs(plan.min_bill)}
    if plan.discount_pct:
        facts |= {"discount": f"{plan.discount_pct}%", "cap": rs(plan.discount_cap)}
    if plan.gift:
        facts["gift"] = gift_name
    if plan.day is not None:
        facts["day"] = (_DAYS_ROMAN if language == "roman" else DAY_NAMES)[plan.day]
    if code:
        facts["code"] = code
    return facts


def built_in(action: str, facts: dict[str, str], language: str) -> str:
    roman = language == "roman"
    gets = (" aur " if roman else " and ").join(
        t for t in ("{{discount}} off" if "discount" in facts else None, "{{gift}}" if "gift" in facts else None) if t)
    if roman:
        parts = ["Assalam o Alaikum! {{shop}} ki taraf se.", {
            "win_back": "Aap ko dekhe kaafi din ho gaye, hum ne aap ko yaad kiya.", "fill_day": "{{day}} ko aap ke liye kuch khaas hai.",
            "reprice": "Aap ke liye nayi offer hai."}[action], f"Aap ke liye {gets}, {{{{bill}}}} ya us se zyada ke bill par."]
        parts += ["Discount zyada se zyada {{cap}} tak hai."] * ("cap" in facts) + ["Yeh offer sirf {{day}} ko chalegi."] * ("day" in facts)
        parts += ["Aap ka code: {{code}}. Yeh aik dafa istemal ho sakta hai."] * ("code" in facts)
    else:
        parts = ["Hello from {{shop}}!", {
            "win_back": "We have not seen you for a while, and we miss you.", "fill_day": "We have something for you on {{day}}.",
            "reprice": "We have a new offer for you."}[action], f"You get {gets} on bills of {{{{bill}}}} or more."]
        parts += ["The discount is up to {{cap}}."] * ("cap" in facts) + ["It works only on {{day}}."] * ("day" in facts)
        parts += ["Your code: {{code}}. It works once."] * ("code" in facts)
    return " ".join(parts)


def _load(run_id: str):
    with tx(write=False) as db:
        run, people = store.get_run(db, run_id), store.trial(db, run_id)
        if not people:
            raise Refused("There is no approved offer yet.")
        plan = approved_plan(db, run_id)
    return run, people, plan, repo.get_business(run["business_id"])["title"]


def draft(run_id: str, language: str, gemini: GeminiPlanner | None) -> dict:
    run, people, plan, shop = _load(run_id)
    code = next((p["code"] for p in people if p["code"] and not p["closed"] and p["used_at"] is None), None)
    facts = facts_for(plan, shop, run["limits"]["gift_name"], code, language)
    text, by = built_in(plan.action, facts, language), "Built-in wording"
    if gemini:
        try:
            wrote = gemini.write_message(plan.action, "simple Roman Urdu, as people type it on WhatsApp" if language == "roman" else "simple English", facts)
            if usable(wrote, facts, tuple(facts)) and not _PRESSURE.search(wrote):
                text, by = wrote, "Gemini"
            else:
                log.warning("run=%s message rejected", run_id)
        except PlannerError:
            log.warning("run=%s message fell back", run_id)
    return {"text": fill(text, facts), "language": language, "written_by": by, "own_code": code is not None, "sent": 0}


def offer_list(run_id: str) -> str:
    """Who gets the offer and who must not, with a ready message for each. The app never contacts anyone."""
    run, people, plan, shop = _load(run_id)
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(["customer", "gets_offer", "code", "message"])
    for p in people:
        gets = not p["held_back"] and not p["closed"]
        facts = facts_for(plan, shop, run["limits"]["gift_name"], p["code"], "roman")
        writer.writerow([p["customer_id"], "yes" if gets else "no", (p["code"] or "") if gets else "",
                         fill(built_in(plan.action, facts, "roman"), facts) if gets else ""])
    return out.getvalue()
