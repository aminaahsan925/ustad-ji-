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


def frozen(book, people: dict[str, dict], count: int = 8) -> list[dict]:
    """The lost customers who spent the most. Sales cannot prove why somebody left, so each gets a clue, not a reason."""
    lost = sorted((c for c, r in people.items() if is_lost(r)), key=lambda c: (-people[c]["spent_before"], c))[:count]
    last_offer = {s["customer_id"]: s["offer"] for s in sorted(book.sales, key=lambda s: s["day"])}
    ended = book.ended_offer["name"] if book.ended_offer else None

    def clue(customer: str) -> str:
        offer = last_offer[customer]
        if not offer:
            return "Clue: paid full price, then stopped"
        return f"Clue: left when {offer} ended" if offer == ended else f"Clue: last came for {offer}"

    return [{"customer": c, "last_order": str(people[c]["last"]), "spent": people[c]["spent_before"], "clue": clue(c)}
            for c in lost]
