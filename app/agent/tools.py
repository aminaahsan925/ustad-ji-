"""The agent's tools. They are its only way to read data or run numbers, and they never change anything.

Approval is deliberately not a tool: only a person can approve, through the API.
"""

from dataclasses import asdict, dataclass, field
from functools import cached_property
from typing import Callable

from app.data import repository as repo
from app.domain import economics, guardian, leaks, playbook, segments, trial
from app.domain.overview import Book

LEAK_NAMES = {"lost_customers": "Customers who stopped coming", "discounts": "A discount that loses money",
              "quiet_day": "A day that is too quiet"}


class ToolError(ValueError):
    """The call was not valid. The message goes back to the planner."""


@dataclass
class Context:
    business_id: str
    limits: dict                # with the owner's latest changes
    status: str                 # INVESTIGATING, PLANNING or MEASURING
    phase: int = 0              # goes up each time the agent starts a new piece of work
    trial_people: list = field(default_factory=list)  # who bought what in the latest trial round
    results: dict = field(default_factory=dict)       # latest result of each tool, including facts carried over
    this_phase: dict = field(default_factory=dict)    # latest result of each tool in this phase
    cycle: int = 1                                    # which leak this is in the journey
    lessons: list = field(default_factory=list)       # what earlier offers in the journey taught the agent

    @cached_property
    def book(self) -> Book:
        return Book(repo.sales(self.business_id), repo.weather(self.business_id), self.limits)

    @cached_property
    def leaks(self) -> dict[str, dict]:
        return {x["id"]: x for x in leaks.find_leaks(self.book)}

    @property
    def replanning(self) -> bool:
        return self.status == "PLANNING" and self.phase > 1

    @cached_property
    def target(self) -> dict:
        """The chosen leak, its customers and how they are split for the trial."""
        leak = self.leaks[self.results["rank_leaks"]["chosen"]]
        people = trial.assign(self.business_id if self.cycle == 1 else f"{self.business_id}-{self.cycle}", trial.split_parts(leak["id"], leak["customers"], self.book.customers())) \
            if leak["customers"] else []
        held = sum(p["held_back"] for p in people)
        return {"leak": leak, "people": people, "held_back": held, "offered": len(people) - held,
                "typical_bill": self.book.typical_bill(leak["customers"])}


def _public(leak: dict) -> dict:
    """Without the list of customers, which nobody needs on screen."""
    return {k: v for k, v in leak.items() if k != "customers"} | {"customers": len(leak["customers"])}


# Investigation

def read_sales(ctx: Context, args: dict) -> dict:
    b = ctx.book
    change = round(100 * (b.sales_after - b.sales_before) / b.sales_before, 1)
    return {"sales_before": b.sales_before, "sales_after": b.sales_after, "sales_change_pct": change,
            "profit_before": b.profit_before, "profit_after": b.profit_after,
            "weeks": len(b.weeks), "split_after": str(b.split_day)}


def check_weather(ctx: Context, args: dict) -> dict:
    return leaks.test_weather(ctx.book)


def check_lost_customers(ctx: Context, args: dict) -> dict:
    return _public(ctx.leaks["lost_customers"])


def check_discounts(ctx: Context, args: dict) -> dict:
    return _public(ctx.leaks["discounts"])


def check_quiet_days(ctx: Context, args: dict) -> dict:
    return _public(ctx.leaks["quiet_day"])


def recall_lessons(ctx: Context, args: dict) -> dict:
    return {"lessons": [{k: x[k] for k in ("cycle", "leak", "approach", "decision", "extra_profit", "text")}
                        for x in ctx.lessons]}


def rank_leaks(ctx: Context, args: dict) -> dict:
    choice = playbook.choose(list(ctx.leaks.values()), ctx.results["check_weather"], ctx.book.sales_after, ctx.lessons)
    ranked = sorted(ctx.leaks.values(), key=lambda x: -(x["size"] or 0))
    if choice["chosen"] and len(ctx.leaks[choice["chosen"]]["customers"]) < trial.SMALLEST_GROUP:
        choice = {"chosen": None, "why": "too_few", "approach": None}
    return choice | {"leaks": [{"id": x["id"], "name": LEAK_NAMES[x["id"]], "size": x["size"]} for x in ranked]}


# Planning

def get_segments(ctx: Context, args: dict) -> dict:
    people = ctx.book.customers()
    return {"segments": [{
        "id": key, "name": segments.GROUPS[key][0], "rule": segments.GROUPS[key][1], "customers": len(ids),
        "spent_before": sum(people[c]["spent_before"] for c in ids),
        "spent_after": sum(people[c]["spent_after"] for c in ids),
    } for key, ids in segments.members(people).items()]}


def test_easy_fix(ctx: Context, args: dict) -> dict:
    """The obvious answer an owner would try first. Does it fit the limits?"""
    leak, book, floor = ctx.target["leak"], ctx.book, ctx.limits["min_margin_pct"]
    pct = None
    if leak["id"] == "discounts":
        name, pct = f"Keep the {leak['offer']} running", leak["discount_pct"]
    elif leak["id"] == "lost_customers" and book.ended_offer:
        name, pct = f"Bring back the {book.ended_offer['name']}", book.ended_offer["discount_pct"]
    if pct is not None:
        bill = ctx.target["typical_bill"]
        plan = economics.Plan("test", 1, 1, pct, bill, bill, False)
        margin = economics.margin_at(plan, bill, ctx.limits)
        broken = [f"{pct}% is above the {ctx.limits['max_discount_pct']}% discount limit"] \
            if pct > ctx.limits["max_discount_pct"] else []
        if margin < floor:
            broken.append(f"{round(float(margin), 1)}% margin is below the {floor}% limit")
        return {"idea": name, "fits": not broken, "broken": broken}
    everyone, pct = len(book.customers()), ctx.limits["max_discount_pct"]
    cost = everyone * ctx.target["typical_bill"] * pct // 100
    broken = [f"it could cost Rs {cost:,}, above the Rs {ctx.limits['budget']:,} budget"] \
        if cost > ctx.limits["budget"] else []
    return {"idea": f"Give all {everyone} customers {pct}% off", "fits": not broken, "broken": broken}


def compare_targets(ctx: Context, args: dict) -> dict:
    """Two groups at the same discount: the people behind the leak, and the largest group that is not."""
    target, book, pct = ctx.target, ctx.book, ctx.limits["max_discount_pct"]
    chosen = set(target["leak"]["customers"])
    others = {k: [c for c in ids if c not in chosen] for k, ids in segments.members(book.customers()).items()}
    key = max(others, key=lambda k: len(others[k]))

    def option(name: str, ids: list[str], part_of_leak: bool) -> dict:
        cost = len(ids) * book.typical_bill(ids) * pct // 100
        return {"name": name, "customers": len(ids), "possible_cost": cost, "part_of_leak": part_of_leak}

    names = {"lost_customers": "Customers who stopped coming", "discounts": f"Customers using the {target['leak'].get('offer')}",
             "quiet_day": f"Customers who never come on {target['leak'].get('day_name')}"}
    return {"discount_pct": pct, "options": [
        option(names[target["leak"]["id"]], target["leak"]["customers"], True),
        option(f"{segments.GROUPS[key][0]} who are not part of the leak", others[key], False)]}


def _checked(ctx: Context, plan: economics.Plan) -> dict:
    return {"plan": asdict(plan), "fingerprint": plan.fingerprint(),
            "summary": economics.summary(plan, ctx.limits), "review": guardian.review(plan, ctx.limits)}


def check_offer(ctx: Context, args: dict) -> dict:
    """Draft an offer for the leak and run every Margin Guardian check."""
    discount, gift, target = args.get("discount_pct"), args.get("gift"), ctx.target
    if isinstance(discount, float) and discount.is_integer():
        discount = int(discount)
    if type(gift) is not bool:
        raise ToolError("gift must be true or false")
    if ctx.results["rank_leaks"]["approach"] == "gift" and (discount != 0 or not gift):
        raise ToolError("a discount already failed here, so discount_pct must be 0 and gift must be true")
    if type(discount) is not int or not 0 <= discount <= 60 or (discount == 0 and not gift):
        raise ToolError("discount_pct must be a whole number from 1 to 60, or 0 with a gift")
    if gift and not ctx.limits.get("gift_allowed", True):
        raise ToolError("the owner does not allow a gift, so gift must be false")
    return _checked(ctx, economics.draft(
        economics.ACTIONS[target["leak"]["id"]], target["offered"], target["held_back"], discount, gift,
        target["typical_bill"], ctx.limits, target["leak"].get("day")))


def repair_offer(ctx: Context, args: dict) -> dict:
    """Fix a blocked offer with the smallest change that passes every check."""
    blocked = economics.Plan(**ctx.this_phase["check_offer"]["plan"])
    return _checked(ctx, economics.repair(blocked, ctx.target["typical_bill"], ctx.limits))


# Measuring

def measure_results(ctx: Context, args: dict) -> dict:
    return trial.measure(ctx.trial_people, ctx.limits["cost_pct"])


def judge_offer(ctx: Context, args: dict) -> dict:
    return trial.decide(ctx.this_phase["measure_results"])


@dataclass(frozen=True)
class Tool:
    run: Callable[[Context, dict], dict]
    title: str
    about: str
    reason: str                       # used when the rule-based planner runs, or Gemini's reason is unusable
    needs: tuple[str, ...] = ()       # tools that must have finished first
    params: dict = field(default_factory=dict)


TOOLS = {
    "read_sales": Tool(read_sales, "Read the sales", "Sales and profit in the earlier and later weeks.",
                       "Measure what changed before looking for a reason."),
    "check_weather": Tool(check_weather, "Test the weather", "Compares rainy and dry days, if there are records.",
                          "Rule the weather in or out before blaming anything else."),
    "check_lost_customers": Tool(check_lost_customers, "Look for lost customers",
                                 "Customers who came at least twice before and never since.",
                                 "See whether good customers have quietly left."),
    "check_discounts": Tool(check_discounts, "Check every discount",
                            "Finds running offers whose margin is below the owner's limit.",
                            "A busy offer can still lose money."),
    "check_quiet_days": Tool(check_quiet_days, "Compare the days of the week",
                             "Finds a day that sells far less than a typical day.",
                             "One weak day can hide inside a good week."),
    "recall_lessons": Tool(recall_lessons, "Remember what I learned", "What earlier offers in this journey taught me.",
                           "Never repeat an idea that already failed here."),
    "rank_leaks": Tool(rank_leaks, "Rank the leaks", "Sizes all leaks in rupees, then picks the biggest one still open and how to try it.",
                       "Fix the biggest leak first.",
                       ("read_sales", "check_weather", "check_lost_customers", "check_discounts", "check_quiet_days")),
    "get_segments": Tool(get_segments, "Group the customers", "Three customer groups with sizes and spending.",
                         "Know who is who before spending money."),
    "test_easy_fix": Tool(test_easy_fix, "Test the easy fix", "Checks whether the obvious fix fits the limits.",
                          "Try the obvious answer first, in case it is enough."),
    "compare_targets": Tool(compare_targets, "Compare two target groups",
                            "Costs the same discount for the people behind the leak and for another group.",
                            "Spend the budget on the people behind the leak.", ("get_segments",)),
    "check_offer": Tool(check_offer, "Check an offer with Margin Guardian",
                        "Drafts an offer for the leak and runs every hard limit on it.",
                        "Draft the offer and test it against every limit.",
                        ("get_segments", "test_easy_fix", "compare_targets"),
                        {"discount_pct": {"type": "integer", "description": "Whole number, 1 to 60, or 0 for a gift only"},
                         "gift": {"type": "boolean", "description": "Add the business's free gift"}}),
    "repair_offer": Tool(repair_offer, "Repair the blocked offer",
                         "Finds the smallest change that makes the blocked offer pass.",
                         "The offer broke a limit, so find the smallest change that fixes it.", ("check_offer",)),
    "measure_results": Tool(measure_results, "Compare with the people held back",
                            "Works out the real extra profit against customers who got no offer.",
                            "Some people would have come anyway, so compare before celebrating."),
    "judge_offer": Tool(judge_offer, "Judge my own offer", "Decides to keep, narrow or stop the offer.",
                        "Stop paying for anything that does not earn.", ("measure_results",)),
}
PHASES = {
    "INVESTIGATING": ("recall_lessons", "read_sales", "check_weather", "check_lost_customers", "check_discounts", "check_quiet_days",
                      "rank_leaks"),
    "PLANNING": ("get_segments", "test_easy_fix", "compare_targets", "check_offer"),
    "MEASURING": ("measure_results", "judge_offer"),
}


def allowed(ctx: Context) -> list[str]:
    """Tools the agent may call now. An empty list means the phase has all its evidence."""
    if ctx.status == "PLANNING" and "check_offer" in ctx.this_phase:
        blocked = not ctx.this_phase["check_offer"]["review"]["passed"]
        return ["repair_offer"] if blocked and "repair_offer" not in ctx.this_phase else []
    if ctx.status == "INVESTIGATING":
        # Later in a journey, facts are carried over unless new sales have arrived.
        wanted = [t for t in PHASES[ctx.status] if t not in ctx.this_phase and (t == "rank_leaks" or t not in ctx.results)
                  and (t != "recall_lessons" or ctx.lessons)]
        ready = all(n in ctx.results for n in TOOLS["rank_leaks"].needs) and wanted == ["rank_leaks"]
        return wanted if ready else [t for t in wanted if t != "rank_leaks"]
    # After a refusal, facts already collected are kept and only the offer is redone.
    known = ctx.results if ctx.status == "PLANNING" else ctx.this_phase
    wanted = [t for t in PHASES[ctx.status] if t not in known or t == "check_offer"]
    return [t for t in wanted if all(n in ctx.results for n in TOOLS[t].needs)
            and (ctx.status != "MEASURING" or all(n in ctx.this_phase for n in TOOLS[t].needs))]
