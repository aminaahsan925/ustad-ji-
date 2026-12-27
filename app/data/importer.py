"""Turns an uploaded sales file into a business the agent can analyse.

One row per sale: date, customer, amount, offer, discount, weather.
Customer codes are kept, so the owner can see who gets an offer and new sales can be matched to them.
Anything that looks like a phone number or an email address is refused.
"""

import csv
import io
import re
import time
import uuid
from collections import defaultdict
from datetime import date

from app.config import settings
from app.data import repository as repo
from app.data.db import Database
from app.domain.overview import week_of

REQUIRED = ("date", "customer", "amount")
OPTIONAL = ("offer", "discount", "weather")
WEATHER = {"rain": True, "dry": False, "": None, "unknown": None}
MAX_PROBLEMS = 10
CODE = re.compile(r"^[^\W_][\w .#/-]{0,39}$")  # starts with a letter or digit, so it is safe in a spreadsheet
MAX_AMOUNT = 10_000_000


class BadFile(ValueError):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems))
        self.problems = problems


def _number(text: str) -> int:
    return round(float(text.replace(",", "").replace("%", "") or 0))


def _is_private(code: str) -> bool:
    return len(re.sub(r"\D", "", code)) >= 10 or "@" in code


def parse(text: str, least_weeks: int = 4) -> tuple[list[tuple], dict]:
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    header = [(h or "").strip().lower() for h in reader.fieldnames or []]
    missing = [c for c in REQUIRED if c not in header]
    if missing:
        raise BadFile([f"Missing columns: {', '.join(missing)}. The file needs {', '.join(REQUIRED)}. "
                       f"It can also have {', '.join(OPTIONAL)}."])
    reader.fieldnames = header

    rows, problems, seen_weather = [], [], defaultdict(set)
    try:
        for line, raw in enumerate(reader, 2):
            if line > settings.max_csv_rows + 1:
                raise BadFile([f"The file has more than {settings.max_csv_rows:,} rows."])
            if len(problems) >= MAX_PROBLEMS:
                break
            cell = {c: (raw.get(c) or "").strip() for c in REQUIRED + OPTIONAL}
            if not any(cell.values()):
                continue
            try:
                day = date.fromisoformat(cell["date"])
            except ValueError:
                problems.append(f"Row {line}: date '{cell['date'][:20]}' should look like 2026-11-21")
                continue
            try:
                amount = _number(cell["amount"])
                if not 1 <= amount <= MAX_AMOUNT:
                    raise ValueError
            except (ValueError, OverflowError):
                problems.append(f"Row {line}: amount '{cell['amount'][:20]}' should be a number from 1 to {MAX_AMOUNT:,}")
                continue
            try:
                discount = _number(cell["discount"])
                if not 0 <= discount <= 95:
                    raise ValueError
            except (ValueError, OverflowError):
                problems.append(f"Row {line}: discount '{cell['discount'][:20]}' should be a percentage from 0 to 95")
                continue
            if not cell["customer"]:
                problems.append(f"Row {line}: customer is empty")
            elif _is_private(cell["customer"]):
                problems.append(f"Row {line}: use a customer code, not a phone number or email address")
            elif not CODE.match(cell["customer"]):
                problems.append(f"Row {line}: customer codes can use letters, numbers, spaces and - . / # only")
            elif cell["weather"].lower() not in WEATHER:
                problems.append(f"Row {line}: weather should be rain, dry or empty")
            else:
                offer = cell["offer"][:40] or None
                if offer and offer.lower() == "none":
                    offer = None
                if discount and not offer:
                    offer = f"{discount}% offer"
                rows.append((day, cell["customer"], amount, offer, discount if offer else 0))
                seen_weather[day].add(WEATHER[cell["weather"].lower()])
    except csv.Error as error:
        raise BadFile([f"The file is not a valid CSV: {error}"]) from None
    if problems:
        raise BadFile(problems)
    weeks = {week_of(r[0]) for r in rows}
    if not rows:
        raise BadFile(["The file has no sales in it."])
    if len(weeks) < least_weeks:
        raise BadFile([f"The file covers {len(weeks)} weeks. The agent needs at least 4 weeks of sales to compare."])

    weather = {day: True if True in seen else False if False in seen else None for day, seen in seen_weather.items()}
    if all(v is None for v in weather.values()):
        weather = {}
    return sorted(rows, key=lambda r: r[0]), weather


def save(db: Database, title: str, limits: dict, rows: list[tuple], weather: dict) -> str:
    business_id = uuid.uuid4().hex
    repo.save_business(db, business_id, title, 0, limits, rows, weather)
    return business_id


def append(db: Database, business_id: str, rows: list[tuple], weather: dict) -> dict:
    """Adds a newer file. Days already stored are refused, so no sale can be counted twice."""
    last = repo.last_day(db, business_id)
    if str(rows[0][0]) <= last:
        raise BadFile([f"This business already has sales up to {last}. The new file must start after that day."])
    total = repo.append_sales(db, business_id, rows, weather)
    if total > settings.max_sales_rows:
        raise BadFile([f"A business can have at most {settings.max_sales_rows:,} sales."])
    return {"added": len(rows), "from": str(rows[0][0]), "to": str(rows[-1][0])}


def uploads_today(db: Database) -> int:
    return db.one("SELECT COUNT(*) AS n FROM businesses WHERE is_sample = 0 AND created_at > ?",
                  time.time() - 86_400)["n"]


def delete_expired(db: Database) -> None:
    db.run("DELETE FROM businesses WHERE is_sample = 0 AND created_at < ?", time.time() - settings.upload_days * 86_400)


def export_csv(business_id: str) -> str:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(REQUIRED + OPTIONAL)
    weather = repo.weather(business_id)
    names = {True: "rain", False: "dry", None: ""}
    for s in repo.sales(business_id):
        writer.writerow([s["day"], s["customer_id"], s["amount"], s["offer"] or "", s["discount_pct"] or "",
                         names[weather.get(s["day"])]])
    return out.getvalue()
