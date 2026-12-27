"""Five mock businesses, built the same way every time, and the check that they have not drifted.

Only this file knows what is hidden in each business. The agent has to find it in the sales.
"""

import random
from datetime import date, timedelta

from app.data import repository as repo
from app.data.db import Database

SEED = 2026
SATURDAYS = [date(2026, 10, 31) + timedelta(weeks=n) for n in range(8)]
RAINY_SATURDAYS = {3, 5, 7, 8}  # rain becomes more common in the second half
MONDAY = date(2026, 10, 26)

BUSINESSES = {
    "bakery": ("Bakery", dict(budget=60_000, max_discount_pct=20, min_margin_pct=30, cost_pct=50,
                              gift_name="free coffee", gift_cost=40)),
    "restaurant": ("Restaurant", dict(budget=60_000, max_discount_pct=20, min_margin_pct=25, cost_pct=60,
                                      gift_name="free dessert", gift_cost=40)),
    "salon": ("Salon", dict(budget=60_000, max_discount_pct=25, min_margin_pct=30, cost_pct=50,
                            gift_name="free hair wash", gift_cost=60)),
    "clothing": ("Clothing shop", dict(budget=180_000, max_discount_pct=25, min_margin_pct=25, cost_pct=60,
                                       gift_name="free scarf", gift_cost=150)),
    "tea": ("Tea house", dict(budget=60_000, max_discount_pct=20, min_margin_pct=25, cost_pct=60,
                              gift_name="free biscuits", gift_cost=30)),
}


class DataDrift(RuntimeError):
    pass


def _share_out(total: int, people: list[str]) -> dict[str, int]:
    base, extra = divmod(total, len(people))
    return {p: base + (i < extra) for i, p in enumerate(people)}


def _attend(quota: dict[str, int], targets: dict, rng: random.Random) -> list[tuple]:
    """Give each person their number of different days while filling each day exactly."""
    left, out = dict(targets), []
    people = list(quota)
    rng.shuffle(people)
    for person in sorted(people, key=lambda p: -quota[p]):
        for day in sorted(left, key=lambda d: (-left[d], rng.random()))[: quota[person]]:
            left[day] -= 1
            out.append((day, person))
    if any(left.values()):
        raise ValueError(f"Cannot fill days: {left}")
    return out


def _bills(count: int, total: int, rng: random.Random) -> list[int]:
    """Varied bills that add up to an exact total."""
    weights = [rng.uniform(0.7, 1.3) for _ in range(count)]
    bills = [int(w * total / sum(weights)) for w in weights]
    for i in range(total - sum(bills)):
        bills[i % count] += 1
    return bills


def _people(count: int, rng: random.Random) -> list[str]:
    ids = [f"C{n:04d}" for n in range(1, count + 1)]
    rng.shuffle(ids)
    return ids


def _weekend_business(sales: list[int], members: list[int], others: list[int], long_gone: int, recently_gone: int,
                      staying: int, redemptions: int) -> tuple[list, dict]:
    """Open on Saturdays. A member offer ends after week 4 and some members never return."""
    rng = random.Random(f"{SEED}-{sales}")
    ids = _people(long_gone + recently_gone + staying + 778, rng)
    old, new = ids[:long_gone], ids[long_gone:long_gone + recently_gone]
    stay, rest = ids[long_gone + recently_gone:][:staying], ids[long_gone + recently_gone + staying:]
    lost = set(old) | set(new)
    deal_seekers = set(rest[:386])

    gone = [(w, c) for c in old for w in (1, 2)] + [(w, c) for c in new for w in (3, 4)]
    room = {w: members[w - 1] - sum(1 for x, _ in gone if x == w) for w in range(1, 5)}
    before = gone + _attend(_share_out(sum(room.values()), stay), room, rng)
    after = _attend(_share_out(sum(members[4:]), stay), {w: members[w - 1] for w in range(5, 9)}, rng)
    other = []
    for weeks in (range(1, 5), range(5, 9)):  # everyone else visits in both halves
        other += _attend(_share_out(sum(others[w - 1] for w in weeks), rest), {w: others[w - 1] for w in weeks}, rng)

    count: dict[str, int] = {}
    for _, c in before + after + other:
        count[c] = count.get(c, 0) + 1
    offer, used = {}, {}
    for w, c in sorted(before, key=lambda v: v[1] not in lost):
        if (c in lost or used.get(c, 0) < (count[c] - 1) // 2) and len(offer) < redemptions:
            offer[w, c] = ("Member offer", 25)
            used[c] = used.get(c, 0) + 1
    for w, c in random.Random(f"{SEED}-deals").sample(other, len(other)):  # used in both halves
        if c in deal_seekers and used.get(c, 0) < (count[c] + 1) // 2:
            offer[w, c] = ("Student deal", 10)
            used[c] = used.get(c, 0) + 1

    rows = []
    for w in range(1, 9):
        regular = sorted(c for x, c in before + after if x == w)
        rest_here = sorted(c for x, c in other if x == w)
        bills = _bills(len(regular), 932 * len(regular), rng) \
            + _bills(len(rest_here), sales[w - 1] - 932 * len(regular), rng)
        for c, bill in zip(regular + rest_here, bills):
            rows.append((SATURDAYS[w - 1], c, bill, *offer.get((w, c), (None, 0))))
    return rows, {d: n in RAINY_SATURDAYS for n, d in enumerate(SATURDAYS, 1)}


def _salon() -> tuple[list, dict]:
    """Closed on Mondays. Tuesdays are far quieter than every other day."""
    rng = random.Random(f"{SEED}-salon")
    per_day = {1: 12, 2: 30, 3: 30, 4: 28, 5: 36, 6: 34}
    people = _people(340, rng)
    rows = []
    for half in (0, 4):
        days = {MONDAY + timedelta(weeks=half + w, days=d): n for w in range(4) for d, n in per_day.items()}
        visits = _attend(_share_out(sum(days.values()), people), days, rng)
        for day in days:
            here = sorted(c for d, c in visits if d == day)
            for c, bill in zip(here, _bills(len(here), 1_500 * len(here), rng)):
                rows.append((day, c, bill, *(("Student deal", 10) if rng.random() < .15 else (None, 0))))
    return rows, {}


def _clothing() -> tuple[list, dict]:
    """A 40% sale starts in week 5. Sales rise, but every sale item earns nothing."""
    rng = random.Random(f"{SEED}-clothing")
    people = _people(420, rng)
    rows = []
    for half, visits_a_day, on_sale in ((0, 20, 0), (4, 32, 24)):
        days = {MONDAY + timedelta(weeks=half + w, days=d): visits_a_day for w in range(4) for d in range(7)}
        visits = _attend(_share_out(sum(days.values()), people), days, rng)
        for day in days:
            here = [c for d, c in visits if d == day]
            rng.shuffle(here)
            bills = _bills(on_sale, 1_800 * on_sale, rng) + _bills(len(here) - on_sale, 3_000 * (len(here) - on_sale), rng)
            for i, (c, bill) in enumerate(zip(here, bills)):
                rows.append((day, c, bill, *(("Mega sale", 40) if i < on_sale else (None, 0))))
    return rows, {}


def _bakery() -> tuple[list, dict]:
    """Three leaks at once: customers who left, a quiet Monday and a sale that earns almost nothing."""
    rng = random.Random(f"{SEED}-bakery")
    people = _people(620, rng)
    gone, rest = people[:120], people[120:]
    rows = []
    for half in (0, 4):
        days = {MONDAY + timedelta(weeks=half + w, days=d): 24 if d == 0 else 60 for w in range(4) for d in range(7)}
        quota = {c: 3 for c in gone} if half == 0 else {}
        quota |= _share_out(sum(days.values()) - sum(quota.values()), rest)
        visits = _attend(quota, days, rng)
        for day in days:
            here = sorted(c for d, c in visits if d == day)
            rng.shuffle(here)
            on_sale = len(here) // 2 if half else 0
            bills = _bills(on_sale, 440 * on_sale, rng) if on_sale else []
            bills += _bills(len(here) - on_sale, 800 * (len(here) - on_sale), rng)
            for i, (c, bill) in enumerate(zip(here, bills)):
                rows.append((day, c, bill, *(("Half price week", 45) if i < on_sale else (None, 0))))
    return rows, {}


def _build(business_id: str) -> tuple[list, dict]:
    if business_id == "restaurant":
        return _weekend_business(
            [414_000, 414_000, 410_000, 414_000, 328_000, 331_000, 328_000, 328_000],
            [180, 181, 179, 180, 92, 93, 91, 92], [240] * 8, 90, 124, 120, 656)
    if business_id == "tea":
        return _weekend_business(
            [420_000, 420_000, 315_000, 420_000, 312_000, 416_000, 312_000, 312_000],
            [180, 180, 135, 180, 134, 179, 134, 134], [240, 240, 180, 240, 178, 238, 178, 178], 10, 12, 312, 356)
    return {"salon": _salon, "clothing": _clothing, "bakery": _bakery}[business_id]()


def add_missing(db: Database) -> None:
    """Add any sample business that is missing. Safe to run on every start."""
    present = {r["business_id"] for r in db.all("SELECT business_id FROM businesses WHERE is_sample = 1")}
    for position, (key, (title, limits)) in enumerate(BUSINESSES.items()):
        if key not in present:
            rows, weather = _build(key)
            repo.save_business(db, key, title, position + 1, limits, rows, weather)


def check() -> None:
    """Stops the app if a sample no longer matches its story."""
    from app.domain.leaks import find_leaks
    from app.domain.overview import Book

    wanted = {  # sales before, sales after, then the size of each leak every 4 weeks
        "bakery": (1_228_800, 952_320, 284_213, 70_656, 89_280),
        "restaurant": (1_652_000, 1_315_000, 397_782, 0, None),
        "salon": (1_020_000, 1_020_000, 0, 0, 108_000),
        "clothing": (1_680_000, 1_881_600, 0, 302_400, 0),
        "tea": (1_575_000, 1_352_000, 40_615, 0, None),
    }
    problems = []
    for key, expected in wanted.items():
        book = Book(repo.sales(key), repo.weather(key), repo.limits(key))
        found = {x["id"]: x["size"] for x in find_leaks(book)}
        actual = (book.sales_before, book.sales_after, found["lost_customers"], found["discounts"], found["quiet_day"])
        if actual != expected:
            problems.append(f"{key}: {actual}, expected {expected}")
    if problems:
        raise DataDrift("Mock data no longer matches the story:\n- " + "\n- ".join(problems))
