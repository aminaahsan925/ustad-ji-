"""What to try, in which order, and what earlier attempts in the same journey have taught the agent."""

from app.domain.leaks import WORTH_FIXING_PCT

APPROACHES = {
    "lost_customers": ("discount", "gift"),
    "discounts": ("discount",),
    "quiet_day": ("discount", "gift"),
}
NAMES = {"discount": "a discount", "gift": "a small gift instead of a discount"}


def next_approach(leak_id: str, lessons: list[dict]) -> str | None:
    """The first approach not tried yet, or None if this leak is finished: fixed, stopped by the owner,
    or out of ideas."""
    mine = [x for x in lessons if x["leak"] == leak_id]
    if any(x["decision"] in ("KEEP", "OWNER") for x in mine):
        return None
    tried = {x["approach"] for x in mine}
    return next((a for a in APPROACHES[leak_id] if a not in tried), None)


def choose(leaks: list[dict], weather: dict, sales_now: int, lessons: list[dict]) -> dict:
    """The biggest leak still worth fixing and how to try it, or the reason to do nothing."""
    if weather["verdict"] == "GUILTY":
        return {"chosen": None, "why": "weather", "approach": None}
    big = sorted((x for x in leaks if x["size"] and x["size"] * 100 >= WORTH_FIXING_PCT * sales_now),
                 key=lambda x: -x["size"])
    for leak in big:
        if approach := next_approach(leak["id"], lessons):
            return {"chosen": leak["id"], "why": "biggest", "approach": approach}
    return {"chosen": None, "why": "all_done" if big else "nothing_big", "approach": None}
