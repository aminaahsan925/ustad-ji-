"""Reads and writes of business data."""

import time

from app.data.db import Database, tx

LIMITS_SQL = ("SELECT budget, max_discount_pct, min_margin_pct, cost_pct, gift_name, gift_cost "
              "FROM limits WHERE business_id = ?")


BRANCH = -1  # the position of a branch of a mock company. It is not in the list of sample businesses


def _rows(sql: str, *args) -> list[dict]:
    with tx(write=False) as db:
        return db.all(sql, *args)


def samples() -> list[dict]:
    return _rows("SELECT business_id, title, is_sample, data_version FROM businesses WHERE is_sample = 1 ORDER BY position")


def get_business(business_id: str) -> dict | None:
    rows = _rows("SELECT business_id, title, is_sample, data_version FROM businesses WHERE business_id = ?", business_id)
    return rows[0] if rows else None


def limits(business_id: str) -> dict:
    return _rows(LIMITS_SQL, business_id)[0]


def limits_in(db: Database, business_id: str) -> dict:
    """The same, inside a transaction that is already open."""
    return db.one(LIMITS_SQL, business_id)


def sales(business_id: str) -> list[dict]:
    return _rows("SELECT day, customer_id, amount, offer, discount_pct FROM sales WHERE business_id = ? "
                 "ORDER BY sale_id", business_id)


def weather(business_id: str) -> dict[str, bool | None]:
    """Rain or not for each day. Empty if the business has no weather records at all."""
    rows = _rows("SELECT day, is_rain FROM days WHERE business_id = ? ORDER BY day", business_id)
    return {r["day"]: None if r["is_rain"] is None else bool(r["is_rain"]) for r in rows}


def save_business(db: Database, business_id: str, title: str, position: int, limits: dict, rows: list[tuple],
                  weather: dict) -> None:
    """`rows` are (day, customer, amount paid, offer name or None, discount). Position 0 means uploaded.
    `is_sample` is 0 for uploads, 1 for the sample shops and 2 for a branch of a mock company."""
    db.run("INSERT INTO businesses (business_id, title, is_sample, position, created_at) VALUES (?,?,?,?,?)", business_id, title,
           1 if position > 0 else 2 if position == BRANCH else 0, position, time.time())
    db.run("INSERT INTO limits VALUES (?,?,?,?,?,?,?)", business_id, limits["budget"], limits["max_discount_pct"],
           limits["min_margin_pct"], limits["cost_pct"], limits["gift_name"], limits["gift_cost"])
    _add_sales(db, business_id, rows, weather, 1)


def _add_sales(db: Database, business_id: str, rows: list[tuple], weather: dict, first_id: int) -> None:
    db.many("INSERT INTO sales VALUES (?,?,?,?,?,?,?)", [
        (business_id, n, str(day), customer, amount, offer, discount)
        for n, (day, customer, amount, offer, discount) in enumerate(rows, first_id)])
    db.many("INSERT INTO days VALUES (?,?,?)", [
        (business_id, str(day), None if rain is None else int(rain)) for day, rain in weather.items()])


def last_day(db: Database, business_id: str) -> str:
    return db.one("SELECT MAX(day) AS day FROM sales WHERE business_id = ?", business_id)["day"]


def append_sales(db: Database, business_id: str, rows: list[tuple], weather: dict) -> int:
    """Adds newer sales and returns the new total number of rows."""
    count = db.one("SELECT COUNT(*) AS n FROM sales WHERE business_id = ?", business_id)["n"]
    _add_sales(db, business_id, rows, weather, count + 1)
    db.run("UPDATE businesses SET data_version = data_version + 1 WHERE business_id = ?", business_id)
    return count + len(rows)


def sales_between(db: Database, business_id: str, after: str) -> list[dict]:
    return db.all("SELECT day, customer_id, amount, offer, discount_pct FROM sales "
                  "WHERE business_id = ? AND day > ? ORDER BY sale_id", business_id, after)
