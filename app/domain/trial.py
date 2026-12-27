"""Splits customers into 'gets the offer' and 'held back', and works out the real extra profit.

    expected without the offer = held-back profit per person * people who got the offer
    real extra profit          = profit from people who got the offer - expected without it
"""

import random
from fractions import Fraction
from math import sqrt
from statistics import median, variance

HELD_BACK_SHARE = 3    # one in three
SMALLEST_GROUP = 30    # too few people to learn anything from
PARTS = {
    "recent": "Stopped coming recently", "long_gone": "Stopped coming long ago",
    "frequent": "Frequent customers", "occasional": "Occasional customers",
}


def split_parts(leak_id: str, customers: list[str], people: dict[str, dict]) -> dict[str, str]:
    """Two parts that may react differently: by last visit if lost, otherwise by how often they come."""
    if leak_id == "lost_customers":
        days = sorted({people[c]["last"] for c in customers})
        middle = days[len(days) // 2]
        return {c: "recent" if people[c]["last"] >= middle else "long_gone" for c in customers}
    visits = {c: people[c]["visits_before"] + people[c]["visits_after"] for c in customers}
    middle = median(visits.values())
    return {c: "frequent" if v > middle else "occasional" for c, v in visits.items()}


def assign(business_id: str, parts: dict[str, str]) -> list[dict]:
    """Holds back one in three people at random within each part. The same every time for the same business."""
    rng = random.Random(f"assign-{business_id}")
    out = []
    for part in sorted(set(parts.values())):
        group = sorted(c for c, p in parts.items() if p == part)
        rng.shuffle(group)
        held = len(group) // HELD_BACK_SHARE
        out += [{"customer_id": c, "part": part, "held_back": i < held} for i, c in enumerate(group)]
    return out


def profit(o: dict, cost_pct: int) -> Fraction:
    return o["bill"] - o["discount"] - o["gift"] - Fraction(o["bill"] * cost_pct, 100)


def measure(people: list[dict], cost_pct: int) -> dict:
    """`people` has one record per customer in the trial: part, held_back, bill, discount, gift (zeros if they
    did not buy)."""
    rows, total, noise = [], Fraction(0), 0.0
    for part in sorted({p["part"] for p in people}):
        got = [p for p in people if p["part"] == part and not p["held_back"]]
        held = [p for p in people if p["part"] == part and p["held_back"]]
        if len(got) < 2 or len(held) < 2:
            continue
        got_profit, held_profit = [profit(p, cost_pct) for p in got], [profit(p, cost_pct) for p in held]
        expected = sum(held_profit) / len(held) * len(got)
        extra = sum(got_profit) - expected
        spread = len(got) * sqrt(variance(map(float, got_profit)) / len(got) + variance(map(float, held_profit)) / len(held))
        total += extra
        noise += spread ** 2
        rows.append({
            "part": part, "label": PARTS[part],
            "offered": len(got), "offered_bought": sum(p["bill"] > 0 for p in got),
            "held": len(held), "held_bought": sum(p["bill"] > 0 for p in held),
            "offered_pct": round(100 * sum(p["bill"] > 0 for p in got) / len(got)),
            "held_pct": round(100 * sum(p["bill"] > 0 for p in held) / len(held)),
            "profit": round(sum(got_profit)), "expected": round(expected), "extra": round(extra),
        })
    signal = abs(float(total)) > 1.64 * sqrt(noise) if noise else False
    return {
        "parts": rows, "extra_profit": sum(r["extra"] for r in rows),
        "offered": sum(r["offered"] for r in rows), "offered_bought": sum(r["offered_bought"] for r in rows),
        "held": sum(r["held"] for r in rows), "held_bought": sum(r["held_bought"] for r in rows),
        "profit": sum(r["profit"] for r in rows), "expected": sum(r["expected"] for r in rows),
        "spent": sum(p["discount"] + p["gift"] for p in people if not p["held_back"]),
        "signal": "clear" if signal else "early",
    }


def decide(result: dict) -> dict:
    """Keep only the parts that earned more than doing nothing."""
    keep = [r["part"] for r in result["parts"] if r["extra"] > 0]
    drop = [r["part"] for r in result["parts"] if r["extra"] <= 0]
    decision = "STOP" if not keep else "NARROW" if drop else "KEEP"
    return {"decision": decision, "keep": keep, "drop": drop,
            "keep_labels": [PARTS[p] for p in keep], "drop_labels": [PARTS[p] for p in drop]}
