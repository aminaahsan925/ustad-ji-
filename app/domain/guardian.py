"""Margin Guardian: hard rules. A plan passes only if every check passes."""

from math import floor as floor_down

from app.domain.economics import Plan, is_real_discount, margin_at, max_cost


def review(plan: Plan, limits: dict, fingerprint: str | None = None) -> dict:
    margin, cost, floor = margin_at(plan, plan.min_bill, limits), max_cost(plan, limits), limits["min_margin_pct"]
    # Round down on failure, so 24.96% is never displayed as a passing 25.0%.
    shown = floor_down(margin * 10) / 10 if margin < floor else round(float(margin), 1)
    checks = [
        ("discount", f"Discount is at most {limits['max_discount_pct']}%",
         0 <= plan.discount_pct <= limits["max_discount_pct"] and (plan.discount_pct > 0 or plan.gift), f"{plan.discount_pct}%"),
        ("margin", f"Margin after goods is at least {floor}%", margin >= floor,
         f"{shown}% on a Rs {plan.min_bill:,} bill"),
        ("budget", f"The most it can cost is Rs {limits['budget']:,}",
         0 < cost <= limits["budget"], f"Rs {cost:,}"),
        ("honest", "The cap leaves customers a real discount", is_real_discount(plan) and (plan.discount_cap > 0 or plan.discount_pct == 0),
         f"stops at Rs {plan.discount_cap:,}" if plan.discount_pct else "a gift, no discount"),
        ("compare", "Some customers are held back to compare", plan.customers > 0 and plan.held_back > 0,
         f"{plan.held_back} held back"),
        ("unchanged", "The offer has not changed since it was checked",
         fingerprint in (None, plan.fingerprint()), plan.fingerprint()),
    ]
    items = [{"id": i, "rule": rule, "passed": bool(ok), "actual": actual} for i, rule, ok, actual in checks]
    failed = [c for c in items if not c["passed"]]
    return {"passed": not failed, "checks": items,
            "reasons": [f"Rule: {c['rule']}. This offer: {c['actual']}." for c in failed]}
