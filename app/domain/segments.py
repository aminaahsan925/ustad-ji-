"""Three customer groups for any business. The first matching rule wins."""

from app.domain.leaks import is_lost

GROUPS = {
    "lost": ("Lost customers", "Came at least twice before and never since"),
    "deal_seekers": ("Deal seekers", "Used an offer on at least half of their visits"),
    "regulars": ("Regulars", "Everyone else"),
}


def classify(c: dict) -> str:
    if is_lost(c):
        return "lost"
    return "deal_seekers" if c["offer_visits"] * 2 >= c["visits_before"] + c["visits_after"] else "regulars"


def members(people: dict[str, dict]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {g: [] for g in GROUPS}
    for customer, record in people.items():
        out[classify(record)].append(customer)
    return out
