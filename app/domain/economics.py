"""Offer maths. Margin means margin after the cost of goods only, not rent, wages or fees.

    discount = min(full_bill * discount_pct, discount_cap)
    net      = full_bill - discount
    margin   = (net - full_bill * cost_pct - gift_cost) / net
    max_cost = customers * (discount_cap + gift_cost)
"""

import hashlib
import json
from dataclasses import asdict, dataclass, replace
from fractions import Fraction

ACTIONS = {
    "lost_customers": "win_back",   # single-use codes for customers who stopped coming
    "discounts": "reprice",         # a smaller discount in place of one that loses money
    "quiet_day": "fill_day",        # single-use codes that only work on the quiet day
}


@dataclass(frozen=True)
class Plan:
    action: str
    customers: int          # people who get the offer
    held_back: int          # people kept out, to compare
    discount_pct: int
    discount_cap: int
    min_bill: int
    gift: bool
    day: int | None = None  # weekday the code works on, or None for any day

    def fingerprint(self) -> str:
        return hashlib.sha256(json.dumps(asdict(self), sort_keys=True).encode()).hexdigest()[:16]


def discount_at(plan: Plan, bill: int) -> Fraction:
    return min(Fraction(bill * plan.discount_pct, 100), Fraction(plan.discount_cap))


def profit_at(plan: Plan, bill: int, limits: dict) -> Fraction:
    gift = limits["gift_cost"] if plan.gift else 0
    return bill - discount_at(plan, bill) - Fraction(bill * limits["cost_pct"], 100) - gift


def margin_at(plan: Plan, bill: int, limits: dict) -> Fraction:
    """Exact margin as a percentage. Fractions stop rounding from passing a failing plan."""
    return 100 * profit_at(plan, bill, limits) / (bill - discount_at(plan, bill))


def max_cost(plan: Plan, limits: dict) -> int:
    return plan.customers * (plan.discount_cap + (limits["gift_cost"] if plan.gift else 0))


def is_real_discount(plan: Plan) -> bool:
    """The cap must leave at least half of the promised discount, or the promise is misleading.
    An offer with only a gift promises no discount."""
    return plan.discount_cap * 200 >= plan.min_bill * plan.discount_pct


def standard_min_bill(typical_bill: int) -> int:
    """About 80% of a normal bill, so most customers qualify."""
    return max(100, round(typical_bill * 0.8 / 100) * 100)


def cap_for_budget(customers: int, gift: bool, limits: dict) -> int:
    """Largest cap, in steps of Rs 10, that stays within budget even if everyone comes."""
    return max(0, (limits["budget"] // max(customers, 1) - (limits["gift_cost"] if gift else 0)) // 10 * 10)


def draft(action: str, customers: int, held_back: int, discount_pct: int, gift: bool, typical_bill: int,
          limits: dict, day: int | None = None) -> Plan:
    cap = cap_for_budget(customers, gift, limits) if discount_pct else 0
    return Plan(action, customers, held_back, discount_pct, cap,
                standard_min_bill(typical_bill), gift, day)


def repair(plan: Plan, typical_bill: int, limits: dict) -> Plan:
    """The smallest change that brings a blocked plan inside the limits: first the discount limit,
    then a higher minimum bill (never above a normal bill), then no gift, then a smaller discount."""
    plan = replace(plan, discount_pct=min(plan.discount_pct, limits["max_discount_pct"]))
    start = plan.min_bill
    for gift in ((True, False) if plan.gift else (False,)):
        for pct in ((plan.discount_pct,) if gift else range(plan.discount_pct, 0, -1)):
            option = replace(plan, gift=gift, discount_pct=pct,
                             discount_cap=cap_for_budget(plan.customers, gift, limits) if pct else 0)
            for bill in range(start, max(start, typical_bill) + 1, 100):
                found = replace(option, min_bill=bill)
                if margin_at(found, bill, limits) >= limits["min_margin_pct"] and is_real_discount(found):
                    return found
    return plan


def summary(plan: Plan, limits: dict) -> dict:
    return asdict(plan) | {
        "net_at_min_bill": int(plan.min_bill - discount_at(plan, plan.min_bill)),
        "margin_pct": round(float(margin_at(plan, plan.min_bill, limits)), 1),
        "max_cost": max_cost(plan, limits),
        "gift_name": limits["gift_name"] if plan.gift else None,
    }
