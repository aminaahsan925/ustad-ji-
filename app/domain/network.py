"""Maths for a company with many branches. Every size is rupees every 4 weeks.

    typical change = the middle branch's change in sales
    if most branches fell about the same, the cause is shared: the market, the prices, the brand
    if a few fell far more than the typical branch, the cause is inside those branches
"""

from statistics import median

FELL_PCT = 5           # a branch counts as falling below this
SHARED_SHARE_PCT = 60  # this share of all branches must be falling before the cause is called shared


def change_pct(b: dict) -> float:
    return round(100 * (b["sales_after"] - b["sales_before"]) / b["sales_before"], 1)


def biggest_leak(b: dict) -> tuple[str | None, int]:
    """Rain is not a leak. No offer can fix it."""
    leak = max(b["leaks"], key=b["leaks"].get)
    return (leak, b["leaks"][leak]) if b["leaks"][leak] and b["weather"] != "GUILTY" else (None, 0)


def totals(branches: list[dict]) -> dict:
    out = {k: sum(b[k] for b in branches) for k in ("sales_before", "sales_after", "profit_before", "profit_after",
                                                    "sales_rows", "customers")}
    return out | {"branches": len(branches), "sales_change_pct": change_pct(out),
                  "falling": sum(change_pct(b) <= -FELL_PCT for b in branches)}


def shared_cause(branches: list[dict]) -> dict:
    """Is the whole company falling, or only some branches?"""
    changes = [change_pct(b) for b in branches]
    falling = [b for b, c in zip(branches, changes) if c <= -FELL_PCT]
    lost = sum(b["sales_before"] - b["sales_after"] for b in falling)
    return {"typical_change_pct": round(median(changes), 1), "falling": len(falling), "branches": len(branches),
            "lost_in_falling": lost, "shared": len(falling) * 100 >= SHARED_SHARE_PCT * len(branches),
            "worst": [_name(b) | {"change_pct": change_pct(b)} for b in sorted(falling, key=change_pct)[:3]]}


def excuse_rain(branches: list[dict]) -> dict:
    """Falling branches where the weather explains the drop. Spending money there would be waste."""
    wet = [b for b in branches if b["weather"] == "GUILTY"]
    return {"excused": [_name(b) | {"change_pct": change_pct(b), "rain_pct": min(100.0, b["rain_pct"])} for b in wet],
            "sales_lost": sum(b["sales_before"] - b["sales_after"] for b in wet)}


def leak_map(branches: list[dict]) -> dict:
    """The biggest leak of every branch, grouped by kind."""
    kinds: dict[str, dict] = {}
    for b in branches:
        leak, size = biggest_leak(b)
        if leak:
            k = kinds.setdefault(leak, {"leak": leak, "branches": 0, "size": 0})
            k["branches"] += 1
            k["size"] += size
    ranked = sorted(kinds.values(), key=lambda k: -k["size"])
    return {"kinds": ranked, "size": sum(k["size"] for k in ranked), "branches": sum(k["branches"] for k in ranked),
            "healthy": sum(biggest_leak(b)[0] is None and b["weather"] != "GUILTY" for b in branches)}


def choose_branch(branches: list[dict]) -> dict:
    """Start where the most money is leaking. Branches with the same leak come next, but only after the test."""
    ranked = sorted((b for b in branches if biggest_leak(b)[0]), key=lambda b: -biggest_leak(b)[1])
    if not ranked:
        return {"chosen": None, "ranking": [], "same_leak": 0}
    rows = [_name(b) | {"leak": biggest_leak(b)[0], "size": biggest_leak(b)[1], "detail": b["detail"][biggest_leak(b)[0]]}
            for b in ranked]
    whole = sum(r["size"] for r in rows)
    top = 0
    while sum(r["size"] for r in rows[:top]) * 2 < whole:
        top += 1
    return {"chosen": rows[0], "ranking": rows[:6], "size": whole,
            "half_in": top, "half_in_pct": round(100 * sum(r["size"] for r in rows[:top]) / whole),
            "same_leak": sum(r["leak"] == rows[0]["leak"] for r in rows) - 1}


def try_next(branches: list[dict], branch_id: str) -> dict:
    """Other branches with the same leak as this one, biggest first."""
    leak, _ = biggest_leak(next(b for b in branches if b["branch_id"] == branch_id))
    same = [b for b in branches if leak and b["branch_id"] != branch_id and biggest_leak(b)[0] == leak]
    same.sort(key=lambda b: -biggest_leak(b)[1])
    return {"leak": leak, "size": sum(biggest_leak(b)[1] for b in same),
            "branches": [_name(b) | {"size": biggest_leak(b)[1]} for b in same]}


def _name(b: dict) -> dict:
    return {"branch_id": b["branch_id"], "area": b["area"], "city": b["city"]}
