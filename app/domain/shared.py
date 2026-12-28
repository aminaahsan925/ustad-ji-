"""One budget shared by several shops: what each shop can offer, and two ways to split the money.

Every invited person costs at most the discount cap, so a split is a number of people for each shop.

    profit at stake per person = the shop's leak, as profit after goods, / customers in its target group
    return                     = profit at stake per person / most that person can cost
    reach of a plan            = people invited * profit at stake per person, added over all shops

Reach shows how much lost profit an offer is put in front of. It is not a forecast of what comes back.
"""

from dataclasses import asdict
from fractions import Fraction

from app.domain import guardian, segments, trial
from app.domain.economics import ACTIONS, Plan, standard_min_bill
from app.domain.leaks import find_leaks, test_weather
from app.domain.playbook import choose

LEAST_INVITED = trial.SMALLEST_GROUP * (trial.HELD_BACK_SHARE - 1) // trial.HELD_BACK_SHARE
METHODS = {"equal": "Equal split", "by_return": "Follow the return"}


def held_for(invited: int) -> int:
    """One in three people in the trial is held back, so one for every two invited."""
    return invited // (trial.HELD_BACK_SHARE - 1)


def examine(book) -> dict:
    """What is wrong with one shop, who to win back and what each person is worth."""
    leaks = find_leaks(book)
    weather, people = test_weather(book), book.customers()
    choice = choose(leaks, weather, book.sales_after, [])
    leak = next((x for x in leaks if x["id"] == choice["chosen"]), None)
    groups = segments.members(people)
    out = {
        "sales_before": book.sales_before, "sales_now": book.sales_after, "sales_rows": len(book.sales),
        "customers": len(people), "weather_days": len(book.weather), "weather": weather["verdict"],
        "rain_pct": weather.get("rain_pct"),
        "segments": [{"id": k, "name": segments.GROUPS[k][0], "customers": len(v)} for k, v in groups.items()],
        "leak": leak and leak["id"], "why": choice["why"],
    }
    if leak is None or len(leak["customers"]) < trial.SMALLEST_GROUP:
        return out | {"leak": None, "why": choice["why"] if leak is None else "too_few"}
    # The discount leak is already measured in profit. The others are sales, so the cost of goods comes off.
    profit = Fraction(leak["size"]) * (1 if leak["id"] == "discounts" else Fraction(100 - book.limits["cost_pct"], 100))
    size = len(leak["customers"])
    return out | {
        "size": leak["size"], "target": size, "invitable": size - size // trial.HELD_BACK_SHARE,
        "typical_bill": book.typical_bill(leak["customers"]), "day": leak.get("day"),
        "detail": {k: leak.get(k) for k in ("count", "clue", "offer", "discount_pct", "margin_pct", "day_name") if leak.get(k) is not None},
        "stake": round(profit / size),
    }


def deal(exam: dict, limits: dict) -> dict | None:
    """The largest discount inside the shop's own limits that really pays out on a normal bill.
    Returns the blocked ideas too, so they can be shown."""
    blocked = []
    for pct in range(limits["max_discount_pct"], 0, -1):
        cap = -(-exam["typical_bill"] * pct // 1000) * 10  # up to the next Rs 10
        plan = Plan(ACTIONS[exam["leak"]], LEAST_INVITED, held_for(LEAST_INVITED), pct, cap,
                    standard_min_bill(exam["typical_bill"]), False, exam["day"])
        # The shared budget is checked for the whole plan, so here only the shop's own rules count.
        failed = [c for c in guardian.review(plan, limits | {"budget": cap * LEAST_INVITED})["checks"] if not c["passed"]]
        if not failed:
            return {"discount_pct": pct, "cap": cap, "min_bill": plan.min_bill, "blocked": blocked,
                    "return": round(exam["stake"] / cap, 2)}
        if not blocked:
            blocked.append({"discount_pct": pct, "rule": failed[0]["rule"], "actual": failed[0]["actual"]})
    return None


def split(method: str, shops: dict[str, dict], budget: int) -> dict:
    """`shops` maps a shop to its cap, stake and invitable people. Returns people for each shop.

    equal:     the same money for every shop
    by_return: a fair-sized test for every shop first, then the rest where each rupee reaches the most lost profit
    """
    order = sorted(shops, key=lambda s: (-Fraction(shops[s]["stake"], shops[s]["cap"]), s))
    left_out = []
    if method == "equal":
        invited = {s: min(shops[s]["invitable"], budget // len(shops) // shops[s]["cap"]) for s in shops} if shops else {}
        left_out = [s for s in order if invited[s] < LEAST_INVITED]
        invited = {s: 0 if s in left_out else n for s, n in invited.items()}
    else:
        while order and sum(LEAST_INVITED * shops[s]["cap"] for s in order) > budget:
            left_out.append(order.pop())  # too little money for everyone: the weakest return waits
        invited = {s: LEAST_INVITED if s in order else 0 for s in shops}
        money = budget - sum(invited[s] * shops[s]["cap"] for s in shops)
        for s in order:
            more = min(shops[s]["invitable"] - invited[s], money // shops[s]["cap"])
            invited[s] += more
            money -= more * shops[s]["cap"]
    rows = {s: {"invited": n, "held_back": held_for(n), "max_cost": n * shops[s]["cap"], "reach": n * shops[s]["stake"]}
            for s, n in invited.items()}
    return {"method": method, "name": METHODS[method], "shops": rows, "left_out": left_out, "budget": budget,
            "max_cost": sum(r["max_cost"] for r in rows.values()), "reach": sum(r["reach"] for r in rows.values())}


def better(plans: dict[str, dict]) -> tuple[str, str]:
    """The plan that reaches more lost profit. If they are level, the cheaper one."""
    first, second = sorted(plans, key=lambda m: (-plans[m]["reach"], plans[m]["max_cost"], m))
    return first, second


def final_plan(exam: dict, offer: dict, row: dict) -> Plan:
    return Plan(ACTIONS[exam["leak"]], row["invited"], row["held_back"], offer["discount_pct"], offer["cap"],
                offer["min_bill"], False, exam["day"])


def check(plan: Plan, limits: dict, share: int) -> dict:
    """Every Margin Guardian rule for one shop, with its share as the budget."""
    return guardian.review(plan, limits | {"budget": share}) | {"plan": asdict(plan), "fingerprint": plan.fingerprint()}


def pick_people(shop: str, leak: dict, people: dict, row: dict) -> list[dict]:
    """Who takes part: chosen at random from the target group, the same way every time, half as many held back as invited."""
    everyone = trial.assign(f"shared-{shop}", trial.split_parts(leak["id"], leak["customers"], people))
    parts = sorted({p["part"] for p in everyone})
    out = []
    for held, wanted in ((False, row["invited"]), (True, row["held_back"])):
        lines = [[p for p in everyone if p["part"] == part and p["held_back"] is held] for part in parts]
        total = sum(map(len, lines))
        take = [wanted * len(line) // total for line in lines]
        for i in range(len(lines)):  # hand out what rounding left over
            while sum(take) < wanted and take[i] < len(lines[i]):
                take[i] += 1
        for line, n in zip(lines, take):
            out += line[:n]
    return out
