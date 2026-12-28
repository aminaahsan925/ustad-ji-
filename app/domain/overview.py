"""A business's sales, split into an earlier and a later part that can be compared fairly."""

from collections import defaultdict
from datetime import date, timedelta
from fractions import Fraction
from functools import cached_property
from statistics import median


def week_of(day: date) -> date:
    """The Monday of a day's week."""
    return day - timedelta(days=day.weekday())


def menu_price(sale: dict) -> Fraction:
    """The price before the discount."""
    return Fraction(sale["amount"] * 100, 100 - sale["discount_pct"])


class Book:
    """All sales of one business. `limits` holds the owner's rules and the cost of goods."""

    def __init__(self, sales: list[dict], weather: dict[str, bool | None], limits: dict):
        self.sales = [s | {"date": date.fromisoformat(s["day"])} for s in sales]
        self.weather, self.limits = weather, limits
        self.weeks = sorted({week_of(s["date"]) for s in self.sales})
        self.ended_offer = self._find_ended_offer()
        # Split where an offer ended, otherwise in the middle.
        last = week_of(self.ended_offer["last_day"]) if self.ended_offer else self.weeks[(len(self.weeks) - 1) // 2]
        self.split_day = last + timedelta(days=6)
        self.before = [s for s in self.sales if s["date"] <= self.split_day]
        self.after = [s for s in self.sales if s["date"] > self.split_day]
        self.weeks_before = sum(w <= self.split_day for w in self.weeks)
        self.weeks_after = len(self.weeks) - self.weeks_before

    def _find_ended_offer(self) -> dict | None:
        """A well-used offer that stopped with at least two weeks of sales on both sides."""
        uses = defaultdict(list)
        for s in self.sales:
            if s["offer"]:
                uses[s["offer"]].append(s)
        found = []
        for name, used in uses.items():
            last_day = max(s["date"] for s in used)
            weeks_until = sum(w <= last_day for w in self.weeks)
            enough = len(used) * 20 >= sum(s["date"] <= last_day for s in self.sales)  # at least 5% of sales
            if weeks_until >= 2 and len(self.weeks) - weeks_until >= 2 and enough:
                found.append({"name": name, "last_day": last_day, "uses": len(used),
                              "discount_pct": max(s["discount_pct"] for s in used)})
        return max(found, key=lambda o: o["uses"], default=None)

    # Everything below is per 4 weeks, so two parts of different length can be compared.

    def _per_4_weeks(self, total, before: bool) -> int:
        return round(Fraction(total) * 4 / (self.weeks_before if before else self.weeks_after))

    @property
    def sales_before(self) -> int:
        return self._per_4_weeks(sum(s["amount"] for s in self.before), True)

    @property
    def sales_after(self) -> int:
        return self._per_4_weeks(sum(s["amount"] for s in self.after), False)

    def profit(self, sales: list[dict]) -> Fraction:
        cost = Fraction(self.limits["cost_pct"], 100)
        return sum((s["amount"] - menu_price(s) * cost for s in sales), Fraction(0))

    @property
    def profit_before(self) -> int:
        return self._per_4_weeks(self.profit(self.before), True)

    @property
    def profit_after(self) -> int:
        return self._per_4_weeks(self.profit(self.after), False)

    def customers(self) -> dict[str, dict]:
        """One record per customer, counted once and then shared. Callers must not change it."""
        return self._customers

    @cached_property
    def _customers(self) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for s in self.sales:
            c = out.setdefault(s["customer_id"], {
                "visits_before": 0, "visits_after": 0, "spent_before": 0, "spent_after": 0, "offer_visits": 0,
                "weekdays": set(), "last": s["date"], "offers_after": set(), "menu": []})
            part = "before" if s["date"] <= self.split_day else "after"
            c[f"visits_{part}"] += 1
            c[f"spent_{part}"] += s["amount"]
            c["offer_visits"] += bool(s["offer"])
            c["last"] = max(c["last"], s["date"])
            c["weekdays"].add(s["date"].weekday())
            c["menu"].append(menu_price(s))
            if part == "after" and s["offer"]:
                c["offers_after"].add(s["offer"])
        return out

    def typical_bill(self, customer_ids: list[str]) -> int:
        """The middle full-price bill of a group, rounded to Rs 10."""
        people = self.customers()
        bills = [m for c in customer_ids for m in people[c]["menu"]]
        return max(10, round(median(bills) / 10) * 10) if bills else 1_000
