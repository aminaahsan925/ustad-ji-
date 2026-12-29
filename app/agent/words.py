"""Turns results into sentences. Values always come from Python.

Gemini may write the wording with placeholders like {{profit}}. The text is rejected
if it contains its own numbers, an unknown placeholder or a claim of proof.
"""

import re
from datetime import date

from app.domain.leaks import DAY_NAMES
from app.domain.playbook import NAMES

SUSPECTS = {
    "weather": "The weather", "competitor": "A competitor", "lost_customers": "Customers leaving",
    "discounts": "Our discounts", "quiet_day": "A quiet day",
}
_PLACEHOLDER = re.compile(r"\{\{(\w+)\}\}")
_NUMBER = re.compile(
    r"\d|\b(two|three|four|five|six|seven|eight|nine|ten|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|"
    r"ninety|hundred|thousand|half|quarter|double|twice)\b", re.I)
_OVERCLAIM = re.compile(r"\b(proves?|proved|proven|certain(ly)?|definite(ly)?|guaranteed?)\b", re.I)


def rs(value: float) -> str:
    return f"-Rs {-value:,.0f}" if value < 0 else f"Rs {value:,.0f}"


def _nice_day(day: str) -> str:
    d = date.fromisoformat(day)
    return f"{d.day} {d:%B}"


def fill(template: str, facts: dict[str, str]) -> str:
    return _PLACEHOLDER.sub(lambda m: facts[m.group(1)], template)


def keep_to(template: str) -> str:
    return f" Reword only this, and add no cause, time or detail that is not in it: {template}"


def must_use(required: tuple[str, ...]) -> str:
    return " You must use each of these placeholders: " + ", ".join("{{" + r + "}}" for r in required) + "." if required else ""


def usable(template: str, facts: dict[str, str], required: tuple[str, ...]) -> bool:
    names = set(_PLACEHOLDER.findall(template))
    words = _PLACEHOLDER.sub("", template)
    return (
        0 < len(template) <= 700 and set(required) <= names <= set(facts)
        and not any(c in words for c in "{}<>") and not _NUMBER.search(words) and not _OVERCLAIM.search(words)
    )


def clean_reason(reason: str, default: str) -> str:
    bad = not reason or len(reason) > 160 or _NUMBER.search(reason) or _OVERCLAIM.search(reason) \
        or any(c in reason for c in "{}<>")
    return default if bad else reason


# Verdict

def verdict(results: dict) -> tuple[str, str, dict[str, str]]:
    """Headline, explanation template and facts."""
    sales, rank, weather = results["read_sales"], results["rank_leaks"], results["check_weather"]
    lost, deal, quiet = results["check_lost_customers"], results["check_discounts"], results["check_quiet_days"]
    facts = {"sales_before": rs(sales["sales_before"]), "sales_now": rs(sales["sales_after"]),
             "sales_change": f"{abs(sales['sales_change_pct'])}%"}
    chosen = rank["chosen"]
    if rank["why"] == "all_done":
        return "Every big leak has been worked on.", (
            "I have tried what I know on every leak that is large enough to matter. Add new sales when you have them, "
            "and I will look again."), facts
    if chosen:
        facts["leak"] = rs(next(x["size"] for x in rank["leaks"] if x["id"] == chosen))
    if chosen == "lost_customers":
        facts["people"] = str(lost["count"])
        text = "{{people}} customers who came at least twice have not come back. They used to spend {{leak}} every four weeks."
        if clue := lost["clue"]:
            facts |= {"offer": clue["offer"], "share": f"{clue['used_by_pct']}%", "ended": _nice_day(clue["ended"])}
            text += " {{share}} of them had used the {{offer}}, and none has come since it ended on {{ended}}."
        return f"{lost['count']} good customers have left.", text, facts
    if chosen == "discounts":
        facts |= {"offer": deal["offer"], "discount": f"{deal['discount_pct']}%", "margin": f"{deal['margin_pct']}%",
                  "profit_before": rs(sales["profit_before"]), "profit_now": rs(sales["profit_after"])}
        rose = sales["sales_after"] > sales["sales_before"] and sales["profit_after"] < sales["profit_before"]
        return ("Sales went up, but profit went down." if rose else "A discount is losing money."), (
            "The {{offer}} gives {{discount}} off and leaves a margin of only {{margin}}. Profit after goods went from "
            "{{profit_before}} to {{profit_now}} every four weeks."), facts
    if chosen == "quiet_day":
        facts |= {"day": quiet["day_name"], "average": rs(quiet["average"]), "typical": rs(quiet["typical"])}
        return f"{quiet['day_name']} is the leak.", (
            "{{day}} sells {{average}}, while a typical day sells {{typical}}. Closing that gap completely would be "
            "worth {{leak}} every four weeks."), facts
    if rank["why"] == "weather":
        facts |= {"rain": f"{weather['rain_pct']}%"}
        return "The weather is to blame. Keep your money.", (
            "Rain explains {{rain}} of the drop in daily sales. A discount cannot fix the weather, so I will not "
            "spend your budget."), facts
    if rank["why"] == "too_few":
        return "The leak is too small to test.", (
            "Too few customers are behind the biggest leak for a fair test, so I will not spend your budget."), facts
    return "No big leak found.", (
        "I checked lost customers, discounts and quiet days. Nothing is large enough to be worth your budget."), facts


def owner_guess(suspect: str, results: dict) -> dict:
    """What the data says about the owner's own theory."""
    name, weather, rank = SUSPECTS[suspect], results["check_weather"], results["rank_leaks"]
    if suspect == "competitor":
        return {"result": "untestable", "text": "You said a competitor. This file cannot test that, so I neither "
                                                "blame nor clear them."}
    if suspect == "weather":
        result, text = {
            "GUILTY": ("right", "You were right about the weather."),
            "CLEARED": ("wrong", f"You blamed the weather. It explains only {weather.get('rain_pct')}% of the drop."),
            "NO_DROP": ("wrong", "You blamed the weather, but daily sales have not dropped."),
        }.get(weather["verdict"], ("untestable", "You blamed the weather. This file has too few weather records to test it."))
        return {"result": result, "text": text}
    if rank["chosen"] == suspect:
        return {"result": "right", "text": f"{name}: you were right."}
    size = next(x["size"] for x in rank["leaks"] if x["id"] == suspect)
    if size:
        return {"result": "partly", "text": f"{name}: real, but only {rs(size)} every 4 weeks. It is not the main problem."}
    return {"result": "wrong", "text": f"{name}: the data does not show a problem there."}


# Offer

def offer(s: dict, old_offer: str | None) -> tuple[str, str, dict[str, str]]:
    gift = f" plus a {s['gift_name']}" if s["gift"] else ""
    facts = {
        "people": str(s["customers"]), "held_back": str(s["held_back"]), "discount": f"{s['discount_pct']}%",
        "min_bill": rs(s["min_bill"]), "cap": rs(s["discount_cap"]), "margin": f"{s['margin_pct']}%",
        "max_cost": rs(s["max_cost"]),
    }
    if s["discount_pct"] == 0:
        facts["gift"] = s["gift_name"]
        day = f" on {DAY_NAMES[s['day']]}" if s["action"] == "fill_day" else ""
        head = f"A {s['gift_name']}{day}, no discount"
        text = f"Give {{{{people}}}} customers a code for a {{{{gift}}}}{day}, on bills of {{{{min_bill}}}} or more. " \
               "A discount failed here, so this time the price stays the same."
    elif s["action"] == "reprice":
        facts["old_offer"] = old_offer or "old offer"
        head = f"Replace the {facts['old_offer']} with {s['discount_pct']}% off"
        text = "Give {{people}} customers {{discount}} off instead of the {{old_offer}}, on bills of {{min_bill}} or more."
    elif s["action"] == "fill_day":
        facts["day"] = DAY_NAMES[s["day"]]
        head = f"{s['discount_pct']}% off{gift}, only on {facts['day']}"
        text = f"Give {{{{people}}}} customers a code for {{{{discount}}}} off{gift}, only on {{{{day}}}}, on bills of " \
               "{{min_bill}} or more."
    else:
        head = f"{s['discount_pct']}% off{gift} to win customers back"
        text = f"Give {{{{people}}}} lost customers a code for {{{{discount}}}} off{gift}, on bills of {{{{min_bill}}}} or more."
    return head, text + (" The most this can cost is {{max_cost}}. {{held_back}} similar customers get nothing for now, "
                         "so I can see what the offer really changes."), facts


# Results

def result(measured: dict, decision: dict, action: str) -> tuple[str, str, dict[str, str]]:
    facts = {
        "bought": str(measured["offered_bought"]), "people": str(measured["offered"]),
        "profit": rs(measured["profit"]), "expected": rs(measured["expected"]), "extra": rs(measured["extra_profit"]),
        "spent": rs(measured["spent"]), "kept": " and ".join(decision["keep_labels"]).lower(),
        "dropped": " and ".join(decision["drop_labels"]).lower(),
    }
    base = ("{{bought}} of {{people}} people bought and earned {{profit}} after goods. "
            + ("The people who kept the old deal show it would have earned {{expected}}. " if action == "reprice" else
               "The people held back show that {{expected}} would have come in anyway. ") + "The real difference is {{extra}}. ")
    head, tail = {
        "KEEP": ("The offer is working.", "I am keeping it."),
        "NARROW": ("It only works for some people.",
                   "It paid off for this group: {{kept}}. It did not for this group: {{dropped}}. I have stopped it there."),
        "STOP": ("My offer failed. I stopped it.", "It costs more than it brings in, so nobody will get it any more."),
    }[decision["decision"]]
    doubt = "" if measured["signal"] == "clear" else " The groups are small, so this is an early sign, not proof."
    return head, base + tail + doubt, facts


def lesson(leak: str, approach: str, decision: str, extra: int, kept: list[str]) -> str:
    """One line the agent keeps for the rest of the journey."""
    place = {"lost_customers": "winning back lost customers", "discounts": "replacing the losing discount",
             "quiet_day": "filling the quiet day"}[leak]
    if decision == "OWNER":
        return f"The owner stopped {NAMES[approach]} for {place}, so I will leave it alone."
    if decision == "STOP":
        return f"I tried {NAMES[approach]} for {place}. It lost {rs(-extra)} against doing nothing, so I will not repeat it."
    who = f" It worked for: {' and '.join(kept).lower()}." if kept else ""
    return f"I tried {NAMES[approach]} for {place}. It really added {rs(extra)}.{who}"
