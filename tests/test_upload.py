import pytest

from app.data import importer, repository as repo
from app.data.db import tx
from tests.conftest import pick

FORM = {"name": "Test Shop", "budget": 60_000, "max_discount_pct": 20, "min_margin_pct": 25, "cost_pct": 60,
        "gift_name": "free tea", "gift_cost": 40}
HEAD = "date,customer,amount,offer,discount,weather\n"


def upload(client, text, **changes):
    return client.post("/api/businesses", json=FORM | {"csv": text} | changes)


@pytest.mark.parametrize("sample, chosen", [
    ("restaurant", "lost_customers"), ("salon", "quiet_day"), ("clothing", "discounts"), ("tea", None),
    ("bakery", "lost_customers")])
def test_an_uploaded_file_gets_the_same_verdict(agent, client, sample, chosen):
    limits = {k: v for k, v in repo.limits(sample).items()}
    response = upload(client, importer.export_csv(sample), **limits)
    assert response.status_code == 201, response.text
    events = agent.stream(agent.start(response.json()["business_id"]))
    assert pick(events, "verdict")[0]["chosen"] == chosen
    assert bool(pick(events, "offer")) is bool(chosen)


def test_uploads_are_private(client):
    business_id = upload(client, importer.export_csv("salon")).json()["business_id"]
    assert business_id not in client.get("/api/businesses").text


@pytest.mark.parametrize("code, reason", [
    ("0300-1234567 ", "phone number"), ("gul@example.com", "phone number or email"), ("=cmd()", "customer codes")])
def test_private_or_unsafe_customer_codes_are_refused(client, code, reason):
    response = upload(client, importer.export_csv("salon").replace("C0001", code.strip()))
    assert response.status_code == 422 and reason in response.json()["detail"]["problems"][0]


@pytest.mark.parametrize("text, message", [
    ("date,customer\n2026-11-21,1\n", "Missing columns: amount"),
    (HEAD + "21/11/2026,1,900,,,\n", "Row 2: date"), (HEAD + "2026-11-21,1,abc,,,\n", "Row 2: amount"),
    (HEAD + "2026-11-21,1,nan,,,\n", "Row 2: amount"), (HEAD + "2026-11-21,1,900,Sale,200,\n", "Row 2: discount"),
    (HEAD + "2026-11-21,,900,,,\n", "customer is empty"), (HEAD + "2026-11-21,1,900,,,snow\n", "weather"),
    (HEAD + "2026-11-21,1,900,,,\n", "covers 1 weeks")])
def test_bad_files_get_a_clear_reason(client, text, message):
    response = upload(client, text)
    assert response.status_code == 422 and message in " ".join(response.json()["detail"]["problems"])


def test_a_small_plain_file_works_and_is_not_forced_into_an_offer(agent, client):
    rows = [f"2026-11-{d:02d},{c},500" for d in (2, 9, 16, 23) for c in "abc"]
    business = upload(client, "date,customer,amount\n" + "\n".join(rows))
    assert business.status_code == 201, business.text
    assert pick(agent.stream(agent.start(business.json()["business_id"])), "verdict")[0]["chosen"] is None


def test_old_uploads_are_deleted_but_samples_stay(client):
    business_id = upload(client, importer.export_csv("tea")).json()["business_id"]
    with tx() as db:
        db.run("UPDATE businesses SET created_at = 0")
        importer.delete_expired(db)
    assert client.get(f"/api/businesses/{business_id}").status_code == 404
    assert len(client.get("/api/businesses").json()) == 5
