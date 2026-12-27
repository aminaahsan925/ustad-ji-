from dataclasses import replace

import pytest

from app.data import repository as repo, samples
from app.data.db import tx
from app.domain import economics, guardian, leaks, refusal, segments, trial
from app.domain.overview import Book


def book(key, **limits):
    return Book(repo.sales(key), repo.weather(key), repo.limits(key) | limits)


def sizes(key):
    return {x["id"]: x["size"] for x in leaks.find_leaks(book(key))}


def test_samples_match_their_story_and_never_change():
    samples.check()
    first = repo.sales("salon")
    with tx() as db:
        db.run("DELETE FROM businesses")
        samples.add_missing(db)
    assert repo.sales("salon") == first


def test_the_app_refuses_drifted_samples():
    with tx() as db:
        db.run("UPDATE sales SET amount = amount + 9 WHERE business_id = 'tea' AND sale_id = 1")
    with pytest.raises(samples.DataDrift, match="tea"):
        samples.check()


def test_each_business_has_its_own_leaks():
    assert sizes("bakery") == {"lost_customers": 284_213, "discounts": 70_656, "quiet_day": 89_280}
    assert sizes("restaurant") == {"lost_customers": 397_782, "discounts": 0, "quiet_day": None}
    assert sizes("salon") == {"lost_customers": 0, "discounts": 0, "quiet_day": 108_000}
    assert sizes("clothing") == {"lost_customers": 0, "discounts": 302_400, "quiet_day": 0}


def test_clothing_sales_rise_while_profit_falls():
    b = book("clothing")
    assert b.sales_after > b.sales_before
    assert (b.profit_before, b.profit_after) == (672_000, 268_800)


def test_rain_is_cleared_for_the_restaurant_and_guilty_for_the_tea_house():
    cleared, guilty = leaks.test_weather(book("restaurant")), leaks.test_weather(book("tea"))
    assert (cleared["verdict"], cleared["rain_pct"]) == ("CLEARED", 2.1)
    assert (guilty["verdict"], guilty["rain_pct"]) == ("GUILTY", 93.7)
    assert leaks.test_weather(book("salon")) == {"verdict": "NO_RECORDS"}


def test_missing_weather_is_admitted():
    b = book("restaurant")
    b.weather[next(iter(b.weather))] = None
    assert leaks.test_weather(b)["verdict"] == "CANNOT_TELL"


@pytest.mark.parametrize("key", samples.BUSINESSES)
def test_three_groups_cover_every_customer_once(key):
    people = book(key).customers()
    groups = segments.members(people)
    ids = [c for g in groups.values() for c in g]
    assert len(groups) == 3 and sorted(ids) == sorted(people)


def test_a_dessert_breaks_the_margin_and_is_repaired():
    limits = repo.limits("restaurant") | {"max_discount_pct": 15}
    plan = economics.draft("win_back", 143, 71, 15, True, 1_240, limits)
    blocked = guardian.review(plan, limits)
    assert not blocked["passed"] and "24.7%" in blocked["reasons"][0]
    fixed = economics.repair(plan, 1_240, limits)
    assert guardian.review(fixed, limits)["passed"] and fixed.gift and fixed.min_bill == 1_100


@pytest.mark.parametrize("key, bill", [("restaurant", 1_240), ("salon", 1_500), ("clothing", 2_990)])
@pytest.mark.parametrize("pct", range(5, 51, 3))
@pytest.mark.parametrize("budget", [20_000, 60_000, 200_000])
def test_every_repaired_offer_obeys_every_limit_on_any_bill(key, bill, pct, budget):
    limits = repo.limits(key) | {"max_discount_pct": pct, "budget": budget}
    plan = economics.repair(economics.draft("win_back", 200, 100, pct, True, bill, limits), bill, limits)
    assert guardian.review(plan, limits)["passed"]
    assert economics.max_cost(plan, limits) <= budget
    assert all(economics.margin_at(plan, b, limits) >= limits["min_margin_pct"] for b in range(plan.min_bill, 9_000, 50))


def test_a_changed_plan_is_caught():
    limits = repo.limits("restaurant")
    plan = economics.draft("win_back", 143, 71, 20, False, 1_240, limits)
    assert guardian.review(plan, limits, plan.fingerprint())["passed"]
    assert not guardian.review(replace(plan, held_back=1), limits, plan.fingerprint())["passed"]


def person(part, held, bill=0):
    return {"part": part, "held_back": held, "bill": bill, "discount": 0, "gift": 0}


def test_extra_profit_is_measured_against_the_people_held_back():
    # 4 of 10 bought with the offer, 1 of 5 without. Profit is half of a Rs 100 bill.
    people = [person("recent", False, 100 if i < 4 else 0) for i in range(10)] \
        + [person("recent", True, 100 if i < 1 else 0) for i in range(5)]
    result = trial.measure(people, 50)
    assert (result["profit"], result["expected"], result["extra_profit"]) == (200, 100, 100)
    assert trial.decide(result)["decision"] == "KEEP"


def test_an_offer_that_changes_nothing_is_stopped():
    people = [person("recent", i % 3 == 0, 100 if i % 2 else 0) for i in range(60)]
    result = trial.measure(people, 50)
    assert result["extra_profit"] == 0 and trial.decide(result)["decision"] == "STOP"


def test_groups_are_split_fairly_and_the_same_every_time():
    parts = {f"C{i}": "recent" if i < 60 else "long_gone" for i in range(90)}
    people = trial.assign("x", parts)
    assert people == trial.assign("x", parts)
    held = [p["part"] for p in people if p["held_back"]]
    assert (held.count("recent"), held.count("long_gone")) == (20, 10)


@pytest.mark.parametrize("text, expected", [
    ("15% se zyada nahi, budget 40 hazar", {"max_discount_pct": 15, "budget": 40_000}),
    ("Nothing above 15%, no free dessert, budget Rs 20,000",
     {"max_discount_pct": 15, "budget": 20_000, "gift_allowed": False}),
    ("budget 1.5 lakh", {"budget": 150_000}),
    ("dessert nahi, 12% theek hai", {"max_discount_pct": 12, "gift_allowed": False}),
    ("10% or maybe 15%", {}), ("mujhe pasand nahi", {}), ("99% off", {}),
])
def test_the_owners_words_become_limits(text, expected):
    assert refusal.clean(refusal.read(text), text) == expected


def test_a_misread_number_is_ignored():
    assert refusal.clean({"max_discount_pct": 45, "budget": 40_000}, "15%, budget 40 hazar") == {"budget": 40_000}
