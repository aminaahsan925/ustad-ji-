"""When would the agent have caught this leak? He looks again at the end of every past week and sees only the
sales up to that day, so he cannot use anything he learned later. An early alarm about lost customers counts only
if it came true: most of the people he named must really have stayed away."""

from datetime import timedelta

from app.domain.leaks import WORTH_FIXING_PCT, find_leaks, test_weather
from app.domain.overview import Book

CAME_TRUE_PCT = 80
LEAST_WEEKS = 4  # the same minimum as an uploaded file


def _seen(book: Book, leak_id: str) -> dict | None:
    """The leak, if it was already large enough to act on."""
    if test_weather(book)["verdict"] == "GUILTY":
        return None
    return next((x for x in find_leaks(book) if x["id"] == leak_id and x["size"]
                 and x["size"] * 100 >= book.sales_after * WORTH_FIXING_PCT), None)


def replay(book: Book, leak_id: str) -> dict:
    weeks = book.weeks
    looks = []
    for n in range(LEAST_WEEKS, len(weeks) + 1):
        end = weeks[n - 1] + timedelta(days=6)
        past = [{k: v for k, v in s.items() if k != "date"} for s in book.sales if s["date"] <= end]
        found = _seen(Book(past, book.weather, book.limits), leak_id)
        stayed = None
        if found and leak_id == "lost_customers":
            back = {s["customer_id"] for s in book.sales if s["date"] > end}
            stayed = round(100 * sum(c not in back for c in found["customers"]) / len(found["customers"]))
        sure = found is not None and (stayed is None or stayed >= CAME_TRUE_PCT)
        looks.append({"week": n, "day": str(end), "size": found["size"] if found else 0, "stayed_away_pct": stayed, "sure": sure})
    # The first week from which he never lost sight of it again
    first = None
    for look in reversed(looks):
        if not look["sure"]:
            break
        first = look
    left = len(weeks) - first["week"] if first else 0
    now = looks[-1]["size"] if looks else 0
    sales = {w: 0 for w in weeks}
    for s in book.sales:
        sales[s["date"] - timedelta(days=s["date"].weekday())] += s["amount"]
    return {"leak": leak_id, "sales": [{"start": str(w), "sales": v} for w, v in sales.items()], "looks": looks,
            "caught": first, "weeks_lost": left, "cost_of_waiting": round(now * left / 4), "size_now": now}
