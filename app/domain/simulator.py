"""Pretends two weeks pass, because mock customers cannot really visit.

These chances are hidden from the agent. It only sees who bought and how much, exactly as it
would with a real business. Each pair is the share of people who buy: (held back, got the offer).
"""

import random

CHANCES = {
    "win_back": {"recent": (.12, .36), "long_gone": (.05, .08)},
    "reprice": {"frequent": (.60, .47), "occasional": (.45, .36)},
}
# On a quiet day the offer mostly moves visits from other days: (held back, uses the code, buys as normal)
QUIET = {"frequent": (.60, .20, .41), "occasional": (.45, .19, .27)}
# A small gift moves fewer people, but the few it brings are mostly extra visits
GIFT_CHANCES = {"recent": (.12, .24), "long_gone": (.05, .06)}
GIFT_QUIET = {"frequent": (.60, .13, .52), "occasional": (.45, .13, .39)}


def _pick(group: list[dict], share: float, rng: random.Random) -> list[dict]:
    return rng.sample(group, min(len(group), round(share * len(group))))


def two_weeks(seed: str, action: str, people: list[dict], typical_bill: int, plan: dict, old_discount_pct: int,
              gift_cost: int) -> list[dict]:
    """One outcome for each person who bought."""
    rng = random.Random(f"simulate-{seed}")

    def bill(lowest: int = 0) -> int:
        return max(lowest, round(typical_bill * rng.uniform(.85, 1.3) / 10) * 10)

    gift_only = plan["discount_pct"] == 0
    out = []
    for part in sorted({p["part"] for p in people}):
        got = sorted((p for p in people if p["part"] == part and not p["held_back"]), key=lambda p: p["customer_id"])
        held = sorted((p for p in people if p["part"] == part and p["held_back"]), key=lambda p: p["customer_id"])
        if action == "fill_day":
            held_share, code_share, normal_share = (GIFT_QUIET if gift_only else QUIET)[part]
        else:
            table = GIFT_CHANCES if gift_only else CHANCES[action]
            (held_share, code_share), normal_share = table[part], 0
        for p in _pick(held, held_share, rng):
            b = bill()
            out.append({"customer_id": p["customer_id"], "bill": b, "discount": b * old_discount_pct // 100, "gift": 0,
                        "used_offer": False})
        used = _pick(got, code_share, rng)
        for p in used:
            b = bill(plan["min_bill"])
            out.append({"customer_id": p["customer_id"], "bill": b,
                        "discount": min(b * plan["discount_pct"] // 100, plan["discount_cap"]),
                        "gift": gift_cost if plan["gift"] else 0, "used_offer": True})
        chosen = {p["customer_id"] for p in used}
        for p in _pick([p for p in got if p["customer_id"] not in chosen],
                       normal_share * len(got) / max(1, len(got) - len(used)), rng):
            out.append({"customer_id": p["customer_id"], "bill": bill(), "discount": 0, "gift": 0, "used_offer": False})
    return out
