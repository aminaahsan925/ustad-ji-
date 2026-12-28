"""Four invented national companies. Every branch has its own mock sales file, built the same way every time.

A branch file is only written to the database when somebody opens that branch. The facts about all branches
are kept in chains.json, made by scripts/build_chains.py, and a test checks that they still match the files.
Only this module knows what is hidden in each branch.
"""

import json
import random
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

from app.data import repository as repo
from app.data.db import tx
from app.data.samples import SEED, _attend, _bills, _people, _share_out

MONDAY = date(2026, 10, 26)
FACTS = Path(__file__).with_name("chains.json")

# Rough places on a model table: longitude and latitude, moved apart where cities are close. No borders
CITIES = {
    "Karachi": (67.01, 24.86), "Hyderabad": (68.36, 25.39), "Sukkur": (68.86, 27.70), "Quetta": (66.99, 30.18),
    "Multan": (71.52, 30.16), "Bahawalpur": (71.9, 28.95), "Faisalabad": (72.75, 31.5), "Lahore": (74.45, 31.15),
    "Gujranwala": (73.75, 32.35), "Sialkot": (75.0, 32.75), "Rawalpindi": (72.65, 33.1),
    "Islamabad": (73.75, 34.0), "Peshawar": (71.2, 34.2),
}
AREAS = [
    ("Karachi", "Clifton"), ("Lahore", "Gulberg"), ("Islamabad", "F-7"), ("Faisalabad", "D Ground"),
    ("Peshawar", "University Road"), ("Multan", "Gulgasht"), ("Karachi", "Gulshan"), ("Lahore", "Johar Town"),
    ("Rawalpindi", "Saddar"), ("Hyderabad", "Latifabad"), ("Quetta", "Jinnah Road"), ("Karachi", "North Nazimabad"),
    ("Lahore", "Model Town"), ("Sialkot", "Cantt"), ("Gujranwala", "Satellite Town"), ("Islamabad", "F-10"),
    ("Karachi", "Korangi"), ("Lahore", "Township"), ("Multan", "Cantt"), ("Sukkur", "Military Road"),
    ("Peshawar", "Hayatabad"), ("Karachi", "Malir"), ("Faisalabad", "Kohinoor"), ("Bahawalpur", "Model Town"),
    ("Rawalpindi", "Commercial Market"), ("Lahore", "Iqbal Town"), ("Hyderabad", "Auto Bhan"), ("Karachi", "Saddar"),
]


def _limits(budget, discount, margin, cost, gift, gift_cost) -> dict:
    return dict(budget=budget, max_discount_pct=discount, min_margin_pct=margin, cost_pct=cost, gift_name=gift,
                gift_cost=gift_cost)


# title, kind, branches, usual bill, member offer that ended, sale that loses money, limits of one branch,
# and the hidden stories: position in AREAS -> what is wrong there
CHAINS = {
    "lazzat": ("Lazzat Junction", "Restaurants", 24, 2_600, ("Family Friday", 25), ("Mega Deal", 40),
               _limits(400_000, 20, 25, 60, "free dessert", 120),
               {1: "lost", 6: "lost", 8: "lost", 12: "lost", 4: "quiet", 15: "quiet", 3: "deal", 9: "rain", 19: "rain"}),
    "khareed": ("Khareed Nagar", "Supermarkets", 28, 5_400, ("Bachat Card", 15), ("Price Crash", 25),
                _limits(700_000, 10, 12, 75, "free shopping bag", 90),
                {0: "deal", 7: "deal", 11: "deal", 22: "deal", 25: "deal", 5: "lost", 14: "lost", 2: "quiet", 21: "rain", 26: "rain"}),
    "resham": ("Resham Rung", "Fashion stores", 22, 7_200, ("Eid Club", 30), ("Season Sale", 45),
               _limits(900_000, 30, 25, 50, "free dupatta pin", 200),
               {7: "quiet", 11: "quiet", 13: "quiet", 2: "quiet", 0: "lost", 18: "deal", 16: "rain"}),
    "sehat": ("Sehat Chowk", "Pharmacies", 26, 2_100, ("Refill Reward", 15), ("Clearance Week", 25),
              _limits(350_000, 12, 18, 70, "free pill box", 60),
              {3: "lost", 10: "lost", 17: "lost", 20: "lost", 24: "lost", 6: "deal", 12: "deal", 8: "quiet", 21: "rain", 9: "rain"}),
}


def branch_id(chain: str, n: int) -> str:
    return f"{chain}-{n + 1:02d}"


def find(business_id: str) -> tuple[str, int] | None:
    """The company and position of a branch, or None if this is not a branch."""
    chain, _, n = business_id.rpartition("-")
    if chain in CHAINS and n.isdecimal() and len(n) == 2 and 0 < int(n) <= CHAINS[chain][2]:
        return chain, int(n) - 1
    return None


def title(chain: str, n: int) -> str:
    city, area = AREAS[n]
    return f"{CHAINS[chain][0]}, {area} {city}"


def build(chain: str, n: int) -> tuple[list, dict]:
    """Eight weeks of sales in one branch, open every day."""
    _, _, _, price, ended, sale, _, stories = CHAINS[chain]
    story = stories.get(n)
    rng = random.Random(f"{SEED}-{chain}-{n}")
    visits = rng.randint(21, 31) + (4 if story else 0)
    people = _people(13 * visits, rng)
    gone = people[:round(3.4 * visits)] if story == "lost" else []
    rest = people[len(gone):]
    quiet, drift = rng.choice((0, 1, 2)), rng.uniform(0.985, 1.02)
    rows, weather = [], {}
    for half in (0, 4):
        days = [MONDAY + timedelta(weeks=half + w, days=d) for w in range(4) for d in range(7)]
        wet = {w * 7 + (w * 2 + k) % 7 for w in range(4) for k in ((0,) if half == 0 else (0, 1, 3, 5))} \
            if story == "rain" else {(d % 4) * 7 + d for d in range(7)}  # otherwise every weekday is wet once
        weather |= {day: i in wet for i, day in enumerate(days)}
        count = {day: visits for day in days}
        for i, day in enumerate(days):
            if story == "quiet" and day.weekday() == quiet:
                count[day] = round(visits * .34)
            if story == "rain" and i in wet:
                count[day] = round(visits * .5)
            if story == "deal" and half:
                count[day] = round(visits * 1.2)
        left = []
        if gone and half == 0:
            for i, c in enumerate(gone):  # a third left early, the others just before the offer ended
                left += [(day, c) for day in rng.sample(days[:14] if i % 3 == 0 else days[14:], 2 + i % 2)]
        elif gone:
            missing = sum(2 + i % 2 for i in range(len(gone)))
            for i in range(missing):
                count[days[i % 28]] -= 1
        room = {day: count[day] - sum(1 for d, _ in left if d == day) for day in days}
        here = left + _attend(_share_out(sum(room.values()), rest), room, rng)
        for day in days:
            today = sorted(c for d, c in here if d == day)
            rng.shuffle(today)
            offers = []
            for i, c in enumerate(today):
                if story == "deal" and half and i < len(today) * .5:
                    offers.append(sale)
                elif story == "lost" and half == 0 and (c in gone or rng.random() < .3):
                    offers.append(ended)
                else:
                    offers.append(("Student deal", 10) if rng.random() < .1 else (None, 0))
            wide = price * (drift if half else 1)
            bills = _bills(len(today), round(wide * len(today)), rng)
            rows += [(day, c, max(1, bill * (100 - pct) // 100), name, pct) for c, bill, (name, pct) in zip(today, bills, offers)]
    return rows, weather


def ensure(business_id: str) -> None:
    """Writes the branch's sales file to the database the first time somebody opens the branch."""
    found = find(business_id)
    if found is None or repo.get_business(business_id):
        return
    rows, weather = build(*found)
    with tx() as db:
        db.lock_startup()
        if not db.one("SELECT business_id FROM businesses WHERE business_id = ?", business_id):
            repo.save_business(db, business_id, title(*found), repo.BRANCH, CHAINS[found[0]][6], rows, weather)


@lru_cache
def facts() -> dict[str, list[dict]]:
    """What the leak finder says about every branch."""
    return json.loads(FACTS.read_text())


def examine(chain: str, n: int) -> dict:
    """The facts about one branch, worked out from its sales file by the same code the agent uses."""
    from app.domain.leaks import find_leaks, test_weather
    from app.domain.overview import Book, week_of

    rows, weather = build(chain, n)
    sales = [{"day": str(day), "customer_id": c, "amount": a, "offer": o, "discount_pct": d} for day, c, a, o, d in rows]
    book = Book(sales, {str(k): v for k, v in weather.items()}, CHAINS[chain][6])
    weeks = {w: 0 for w in book.weeks}
    for s in book.sales:
        weeks[week_of(s["date"])] += s["amount"]
    rain = test_weather(book)
    leaks = {x["id"]: x for x in find_leaks(book)}
    detail = {"lost_customers": leaks["lost_customers"]["count"], "discounts": leaks["discounts"]["offer"],
              "quiet_day": leaks["quiet_day"].get("day_name")}
    return {"branch_id": branch_id(chain, n), "city": AREAS[n][0], "area": AREAS[n][1], "weeks": list(weeks.values()),
            "sales_before": book.sales_before, "sales_after": book.sales_after,
            "profit_before": book.profit_before, "profit_after": book.profit_after, "sales_rows": len(rows),
            "customers": len(book.customers()), "weather": rain["verdict"], "rain_pct": rain.get("rain_pct"),
            "leaks": {k: x["size"] or 0 for k, x in leaks.items()}, "detail": detail}
