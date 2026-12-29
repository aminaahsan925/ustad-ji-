"""Rehearses an offer in 1,000 possible fortnights before a rupee is spent. A rehearsal, never a forecast.

What is known comes from the owner's sales: the size of real bills, and how many of these customers visit in two
weeks anyway. What nobody can know is how many extra people the offer brings, so each future draws a different
number, evenly from none to 30 in every 100. Everyone who would have come anyway is assumed to use the offer too,
which is the expensive case. An offer for one quiet day differs: from none to all of them may move to that day.
"""

import random
from fractions import Fraction
from math import ceil

from app.domain.economics import Plan, discount_at, profit_at
from app.domain.overview import Book

RUNS = 1_000
MOST_EXTRA_PCT = 30
LOST_COME_BACK_PCT = 15  # lost customers have no visits to count, so up to this share may return by themselves


def _visit_anyway(book: Book, customers: list[str]) -> float:
    """Share of these customers who visit in a usual two weeks of the later period."""
    wanted, seen = set(customers), {}
    for s in book.after:
        if s["customer_id"] in wanted:
            seen.setdefault((s["date"] - book.split_day).days // 15, set()).add(s["customer_id"])
    parts = max(1, book.weeks_after // 2)
    return min(1.0, sum(len(v) for v in seen.values()) / parts / len(wanted))


def rehearse(seed: str, plan: Plan, book: Book, customers: list[str], limits: dict, old_discount_pct: int = 0) -> dict:
    rng = random.Random(f"futures-{seed}-{plan.fingerprint()}")
    people = book.customers()
    bills = sorted(max(plan.min_bill, round(b)) for c in customers for b in people[c]["menu"])
    n, cost = plan.customers, Fraction(limits["cost_pct"], 100)
    gift = limits["gift_cost"] if plan.gift else 0
    reprice, lost, one_day = (plan.action == a for a in ("reprice", "win_back", "fill_day"))
    with_offer = {b: float(profit_at(plan, b, limits)) for b in set(bills)}
    # What the same bill leaves without the new offer: full price, or the old discount
    without = {b: float(b * (1 - Fraction(old_discount_pct if reprice else 0, 100) - cost)) for b in set(bills)}
    known = None if lost else _visit_anyway(book, customers)

    def count(share: float) -> int:
        return sum(rng.random() < share for _ in range(n))

    outcomes = []
    for _ in range(RUNS):
        anyway = rng.uniform(0, LOST_COME_BACK_PCT / 100) if lost else known
        change = rng.uniform(0, MOST_EXTRA_PCT / 100)
        base = count(anyway)
        # A smaller discount brings nobody new. It loses some of the people who came for the old one.
        moved = -min(base, sum(rng.random() < change for _ in range(base))) if reprice else min(n - base, count(change))
        users = count(anyway * rng.random()) if one_day else base  # usual visitors who use the offer
        users = min(users, base)
        # Usual visitors who do not use it pay as always, so they change nothing
        total = sum(with_offer[b] for b in rng.choices(bills, k=users + moved)) - sum(without[b] for b in rng.choices(bills, k=users))
        outcomes.append(round(total))
    outcomes.sort()

    mean = lambda values: sum(values[b] for b in bills) / len(bills)  # noqa: E731
    new, old = mean(with_offer), mean(without)
    typical_base = round(n * (LOST_COME_BACK_PCT / 200 if lost else known))
    if reprice:
        need = int(typical_base * (1 - max(0.0, old) / new)) if new > old else 0
    else:
        need = ceil(typical_base / (2 if one_day else 1) * (old - new) / new) if new > 0 else None
    return {"outcomes": outcomes, "win_pct": round(100 * sum(o > 0 for o in outcomes) / RUNS),
            "bad": outcomes[RUNS // 10], "middle": outcomes[RUNS // 2], "good": outcomes[RUNS * 9 // 10],
            "people": n, "anyway": typical_base, "break_even": need, "kind": "keep" if reprice else "bring", "old_loses": reprice and old <= 0, "one_day": one_day,
            "profit_each": round(new), "given_each": round(sum(float(discount_at(plan, b)) for b in bills) / len(bills) + gift),
            "assumes": {"most_extra_pct": MOST_EXTRA_PCT, "lost_come_back_pct": LOST_COME_BACK_PCT if lost else None}}
