"""Finds three kinds of leak in any sales file, and tests the weather separately.

Sizes are rupees every 4 weeks. They show how big the gap is, not how much will come back.
"""

from collections import defaultdict
from fractions import Fraction
from statistics import mean, median

from app.domain.overview import Book, menu_price

DAY_NAMES = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
WORTH_FIXING_PCT = 5   # smaller leaks are left alone
QUIET_BELOW_PCT = 60   # a quiet day sells less than this share of a typical day
MIN_SHARE_PCT = 60     # the weather must explain this much of a drop to be blamed
MIN_RATIO = 3          # and be this many times larger than everything else


def is_lost(c: dict) -> bool:
    return c["visits_before"] >= 2 and c["visits_after"] == 0


def lost_customers(book: Book) -> dict:
    people = book.customers()
    lost = [c for c, p in people.items() if is_lost(p)]
    size = book._per_4_weeks(sum(people[c]["spent_before"] for c in lost), True)
    offer = book.ended_offer
    clue = None
    if lost and offer:
        users = {s["customer_id"] for s in book.before if s["offer"] == offer["name"]}
        share = round(100 * sum(c in users for c in lost) / len(lost))
        clue = {"offer": offer["name"], "ended": str(offer["last_day"]), "used_by_pct": share}
    return {"id": "lost_customers", "size": size, "customers": lost, "count": len(lost), "clue": clue}


def discounts(book: Book) -> dict:
    """Money given away below the owner's margin limit by offers that are still running."""
    cost, floor = Fraction(book.limits["cost_pct"], 100), Fraction(book.limits["min_margin_pct"], 100)
    offers = defaultdict(lambda: {"uses": 0, "short": Fraction(0), "discount_pct": 0, "customers": set(),
                                  "sales": 0, "profit": Fraction(0)})
    for s in book.after:
        if s["offer"]:
            o = offers[s["offer"]]
            profit = s["amount"] - menu_price(s) * cost
            o["uses"] += 1
            o["sales"] += s["amount"]
            o["profit"] += profit
            o["short"] += max(Fraction(0), s["amount"] * floor - profit)
            o["discount_pct"] = max(o["discount_pct"], s["discount_pct"])
            o["customers"].add(s["customer_id"])
    if not offers:
        return {"id": "discounts", "size": 0, "customers": [], "offer": None}
    name, worst = max(offers.items(), key=lambda kv: kv[1]["short"])
    return {
        "id": "discounts", "size": book._per_4_weeks(worst["short"], False),
        "customers": sorted(worst["customers"]) if worst["short"] else [],
        "offer": name, "discount_pct": worst["discount_pct"], "uses": worst["uses"],
        "margin_pct": round(float(100 * worst["profit"] / worst["sales"]), 1),
    }


def quiet_day(book: Book) -> dict:
    totals: dict[int, dict] = defaultdict(lambda: defaultdict(int))
    for s in book.after:
        totals[s["date"].weekday()][s["date"]] += s["amount"]
    if len(totals) < 4:
        return {"id": "quiet_day", "size": None, "customers": [], "day": None,
                "note": "The business opens on too few days to compare them"}
    average = {d: Fraction(sum(v.values()), book.weeks_after) for d, v in totals.items()}
    day = min(average, key=average.get)
    typical = median(v for d, v in average.items() if d != day)
    if average[day] * 100 >= typical * QUIET_BELOW_PCT:
        return {"id": "quiet_day", "size": 0, "customers": [], "day": None}
    people = book.customers()
    return {
        "id": "quiet_day", "size": round((typical - average[day]) * 4), "day": day, "day_name": DAY_NAMES[day],
        "average": round(average[day]), "typical": round(typical),
        "customers": sorted(c for c, p in people.items() if p["visits_after"] and day not in p["weekdays"]),
    }


def find_leaks(book: Book) -> list[dict]:
    return [lost_customers(book), discounts(book), quiet_day(book)]


def test_weather(book: Book) -> dict:
    """Is rain the reason? Compares dry and rainy days inside each part, so nothing else is mixed in."""
    if not book.weather:
        return {"verdict": "NO_RECORDS"}
    totals: dict = defaultdict(int)
    for s in book.sales:
        totals[s["date"]] += s["amount"]
    boxes = {(part, rain): [] for part in ("before", "after") for rain in (True, False)}
    missing = 0
    for day, total in totals.items():
        rain = book.weather.get(str(day))
        if rain is None:
            missing += 1
        else:
            boxes["before" if day <= book.split_day else "after", rain].append(total)
    avg = {k: mean(v) if v else None for k, v in boxes.items()}
    result = {"boxes": {f"{part}_{'rain' if rain else 'dry'}": None if v is None else round(v)
                        for (part, rain), v in avg.items()}, "missing_days": missing}
    if missing or None in avg.values():
        return result | {"verdict": "CANNOT_TELL"}

    def share(part: str) -> float:
        rainy, dry = len(boxes[part, True]), len(boxes[part, False])
        return rainy / (rainy + dry)

    before = mean(boxes["before", True] + boxes["before", False])
    drop = before - mean(boxes["after", True] + boxes["after", False])
    if drop <= 0:
        return result | {"verdict": "NO_DROP"}
    effect = ((avg["before", False] - avg["before", True]) + (avg["after", False] - avg["after", True])) / 2
    rain_part = effect * (share("after") - share("before"))
    other = drop - rain_part
    guilty = 100 * rain_part >= MIN_SHARE_PCT * drop and rain_part >= MIN_RATIO * other
    return result | {
        "verdict": "GUILTY" if guilty else "CLEARED", "drop_per_day": round(drop), "drop_pct": round(100 * drop / before, 1),
        "rain_part": round(rain_part), "rain_pct": round(100 * rain_part / drop, 1),
    }


def choose(leaks: list[dict], weather: dict, sales_now: int) -> dict:
    """The biggest leak worth fixing, or the reason to do nothing."""
    ranked = sorted((x for x in leaks if x["size"]), key=lambda x: -x["size"])
    if weather["verdict"] == "GUILTY":
        return {"chosen": None, "why": "weather"}
    big = [x for x in ranked if x["size"] * 100 >= WORTH_FIXING_PCT * sales_now]
    return {"chosen": big[0]["id"], "why": "biggest"} if big else {"chosen": None, "why": "nothing_big"}
