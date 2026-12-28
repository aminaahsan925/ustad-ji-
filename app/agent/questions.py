"""Answers the owner's questions from evidence this run has already collected.

Topics are matched by keyword and answered with values from the tools. A question
that matches nothing gets an honest "I can't answer that from this data".
"""

import re

from app.agent.words import rs
from app.domain.urdu import to_roman

TOPICS = [  # the first match wins
    ("competitor", r"competitor|rival|other shop|next door|muqabl"),
    ("forecast", r"how much.*(will|earn)|will .*(work|return|come back)|guarantee|predict|forecast"),
    ("proof", r"\b(sure|proof|prove|certain|confident)"),
    ("lessons", r"learn|lesson|before|tried|remember"),
    ("held_back", r"held|hold back|no offer|why not everyone|compare"),
    ("easy_fix", r"easy|old offer|same offer|bring back|everyone|keep the"),
    ("target", r"\bwho\b|which customer|target|segment|group"),
    ("margin", r"margin"),
    ("budget", r"budget|cost|spend|expensive"),
    ("weather", r"rain|weather|barish|mausam"),
    ("result", r"did it work|result|extra|profit|worked"),
    ("leak", r"\bwhy\b|leak|problem|reason|losing|loss"),
]


def answer(question: str, results: dict, plan: dict | None) -> dict:
    question = to_roman(question)
    topic = next((t for t, pattern in TOPICS if re.search(pattern, question, re.I)), "unknown")
    get, text, known = results.get, None, True
    weather, rank, measured = get("check_weather"), get("rank_leaks"), get("measure_results")

    if topic == "competitor":
        text, known = "I can't answer that. This file has no competitor data, so any answer would be a guess.", False
    elif topic == "forecast":
        text, known = "I can't promise that. I run the offer, compare it with people held back, then show what changed.", False
    elif topic == "proof" and rank:
        text = ("No. These are the best-supported explanations in this sales file. "
                + (f"The trial result is {'a clear' if measured['signal'] == 'clear' else 'only an early'} sign."
                   if measured else "That is why I test the offer on some customers first."))
    elif topic == "lessons" and get("recall_lessons"):
        text = " ".join(x["text"] for x in results["recall_lessons"]["lessons"])
    elif topic == "held_back" and plan:
        text = (f"{plan['held_back']} similar customers get no offer for now. Without them, I could not tell who would "
                "have come anyway.")
    elif topic == "easy_fix" and get("test_easy_fix"):
        fix = results["test_easy_fix"]
        text = f"{fix['idea']}: " + ("that fits your limits." if fix["fits"] else " and ".join(fix["broken"]) + ".")
    elif topic == "target" and get("compare_targets"):
        text = " ".join(f"{o['name']}: {o['customers']} people." for o in results["compare_targets"]["options"]) \
            + " I chose the first group, because they are the ones behind the leak."
    elif topic == "margin" and plan:
        text = (f"The margin is {plan['margin_pct']}% on a {rs(plan['min_bill'])} bill, after the cost of goods only. "
                "Rent, wages and fees are not included.")
    elif topic == "budget" and plan:
        text = f"The most this offer can cost is {rs(plan['max_cost'])}, even if all {plan['customers']} people use it."
    elif topic == "weather" and weather:
        if "rain_pct" in weather:
            text = f"Rain explains {weather['rain_pct']}% of the drop in daily sales."
        else:
            text, known = "This file does not have enough weather records to tell.", False
    elif topic == "result" and measured:
        text = (f"{measured['offered_bought']} people bought, but {rs(measured['expected'])} of the profit would have come "
                f"anyway. The real difference is {rs(measured['extra_profit'])}.")
    elif topic == "leak" and rank:
        text = " ".join(f"{x['name']}: {rs(x['size'])} every 4 weeks." for x in rank["leaks"] if x["size"]) \
            or "I found no leak in this sales file."

    if text is None:
        known = False
        text = "I can't answer that from this data." if topic == "unknown" else "I haven't checked that yet in this run."
    return {"question": question, "topic": topic, "answered": known, "answer": text}
