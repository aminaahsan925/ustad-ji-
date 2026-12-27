"""Run history: runs, steps, plans, the trial and the events the browser streams.

A run is worked on by one server at a time. That server holds a lease, and every
write checks it, so a slow server that lost its lease can never overwrite newer work.
"""

import json
import time
import uuid

from app.config import settings
from app.data.db import Database

JSON_FIELDS = ("limits", "carried", "args", "result", "plan", "summary", "review", "data")


class LostLease(RuntimeError):
    """Another server has taken over this run."""


def _read(row: dict) -> dict:
    return {k: json.loads(v) if k in JSON_FIELDS and v is not None else v for k, v in row.items()}


def _all(db: Database, sql: str, *args) -> list[dict]:
    return [_read(r) for r in db.all(sql, *args)]


# Runs

def create_journey(db: Database, business_id: str) -> str:
    journey_id = uuid.uuid4().hex
    db.run("INSERT INTO journeys VALUES (?,?,?)", journey_id, business_id, time.time())
    return journey_id


def create_run(db: Database, journey_id: str, cycle: int, business: dict, suspect: str, limits: dict, engine: str,
               visitor: str, carried: dict) -> str:
    run_id = uuid.uuid4().hex
    db.run(
        "INSERT INTO runs (run_id, journey_id, cycle, business_id, data_version, carried, suspect, status, limits, engine,"
        " started_with, visitor, created_at)"
        " VALUES (?,?,?,?,?,?,?,'INVESTIGATING',?,?,?,?,?)",
        run_id, journey_id, cycle, business["business_id"], business["data_version"], json.dumps(carried), suspect, json.dumps(limits), engine, engine, visitor, time.time())
    return run_id


def get_run(db: Database, run_id: str) -> dict | None:
    row = db.one("SELECT * FROM runs WHERE run_id = ?", run_id)
    return _read(row) if row else None


def lock_run(db: Database, run_id: str, owner: str | None = None) -> dict:
    """Read a run and hold it until the transaction ends."""
    run = db.one("SELECT * FROM runs WHERE run_id = ?" + db.for_update, run_id)
    if run is None or (owner is not None and run["lease_owner"] != owner):
        raise LostLease(run_id)
    return _read(run)


def update_run(db: Database, run_id: str, **fields) -> None:
    names = ", ".join(f"{k} = ?" for k in fields)
    db.run(f"UPDATE runs SET {names} WHERE run_id = ?", *fields.values(), run_id)


def take_lease(db: Database, run_id: str, owner: str) -> bool:
    now = time.time()
    return db.run(
        "UPDATE runs SET lease_owner = ?, lease_until = ? "
        "WHERE run_id = ? AND (lease_owner IS NULL OR lease_owner = ? OR lease_until < ?)",
        owner, now + settings.lease_seconds, run_id, owner, now) == 1


def drop_lease(db: Database, run_id: str, owner: str) -> None:
    db.run("UPDATE runs SET lease_owner = NULL, lease_until = 0 WHERE run_id = ? AND lease_owner = ?", run_id, owner)


def runs_since(db: Database, seconds: int, *, visitor: str | None = None, engine: str | None = None) -> int:
    sql, args = "SELECT COUNT(*) AS n FROM runs WHERE created_at > ?", [time.time() - seconds]
    if visitor:
        sql, args = sql + " AND visitor = ?", [*args, visitor]
    if engine:
        sql, args = sql + " AND started_with = ?", [*args, engine]
    return db.one(sql, *args)["n"]


def next_run(db: Database, run: dict) -> str | None:
    row = db.one("SELECT run_id FROM runs WHERE journey_id = ? AND cycle = ?", run["journey_id"], run["cycle"] + 1)
    return row["run_id"] if row else None


# Lessons

def lessons(db: Database, journey_id: str) -> list[dict]:
    return db.all("SELECT * FROM lessons WHERE journey_id = ? ORDER BY cycle", journey_id)


def add_lesson(db: Database, run: dict, lesson: dict) -> None:
    db.run("INSERT INTO lessons (journey_id, cycle, leak, approach, decision, extra_profit, spent, rounds, simulated, text) "
           "VALUES (?,?,?,?,?,?,?,?,?,?)", run["journey_id"], run["cycle"], lesson["leak"], lesson["approach"],
           lesson["decision"], lesson["extra_profit"], lesson["spent"], lesson["rounds"], int(lesson["simulated"]),
           lesson["text"])


# Steps

def steps(db: Database, run_id: str) -> list[dict]:
    return _all(db, "SELECT * FROM steps WHERE run_id = ? ORDER BY idx", run_id)


def add_step(db: Database, run: dict, tool: str, args: dict, reason: str, planner: str) -> int:
    idx = db.one("SELECT COUNT(*) AS n FROM steps WHERE run_id = ?", run["run_id"])["n"] + 1
    db.run("INSERT INTO steps (run_id, idx, phase, tool, args, reason, planner) VALUES (?,?,?,?,?,?,?)",
           run["run_id"], idx, run["phase"], tool, json.dumps(args), reason, planner)
    return idx


def finish_step(db: Database, run_id: str, idx: int, result: dict, ms: int) -> None:
    db.run("UPDATE steps SET result = ?, ms = ? WHERE run_id = ? AND idx = ?", json.dumps(result), ms, run_id, idx)


# Plans

def plans(db: Database, run_id: str) -> list[dict]:
    return _all(db, "SELECT * FROM plans WHERE run_id = ? ORDER BY version", run_id)


def add_plan(db: Database, run_id: str, state: str, plan: dict, fingerprint: str, summary: dict, review: dict) -> int:
    version = db.one("SELECT COUNT(*) AS n FROM plans WHERE run_id = ?", run_id)["n"] + 1
    db.run("INSERT INTO plans VALUES (?,?,?,?,?,?,?)", run_id, version, state, json.dumps(plan), fingerprint,
           json.dumps(summary), json.dumps(review))
    return version


def set_plan_state(db: Database, run_id: str, version: int, state: str) -> None:
    db.run("UPDATE plans SET state = ? WHERE run_id = ? AND version = ?", state, run_id, version)


# Trial

def add_trial(db: Database, run_id: str, people: list[dict]) -> None:
    """`people` have customer_id, part, held_back and code (None if there is no code)."""
    db.many("INSERT INTO trial (run_id, customer_id, held_back, part, code) VALUES (?,?,?,?,?)",
            [(run_id, p["customer_id"], int(p["held_back"]), p["part"], p["code"]) for p in people])


def trial(db: Database, run_id: str) -> list[dict]:
    return db.all("SELECT * FROM trial WHERE run_id = ? ORDER BY customer_id", run_id)


def close_parts(db: Database, run_id: str, parts: list[str]) -> None:
    for part in parts:
        db.run("UPDATE trial SET closed = 1 WHERE run_id = ? AND part = ?", run_id, part)


def use_code(db: Database, run_id: str, code: str, bill: int, discount: int, gift: int) -> bool:
    """True only for the first use, even if two tills try at the same moment."""
    return db.run(
        "UPDATE trial SET used_at = ?, bill = ?, discount = ?, gift = ? "
        "WHERE run_id = ? AND code = ? AND used_at IS NULL AND closed = 0",
        time.time(), bill, discount, gift, run_id, code) == 1


def add_outcomes(db: Database, run_id: str, round_: int, outcomes: list[dict]) -> None:
    db.many("INSERT INTO outcomes VALUES (?,?,?,?,?,?)", [
        (run_id, round_, o["customer_id"], o["bill"], o["discount"], o["gift"]) for o in outcomes])
    db.many("UPDATE trial SET used_at = ?, bill = ?, discount = ?, gift = ? "
            "WHERE run_id = ? AND customer_id = ? AND code IS NOT NULL AND used_at IS NULL", [
        (time.time(), o["bill"], o["discount"], o["gift"], run_id, o["customer_id"])
        for o in outcomes if o["used_offer"]])


def outcomes(db: Database, run_id: str) -> list[dict]:
    return db.all("SELECT * FROM outcomes WHERE run_id = ? ORDER BY round, customer_id", run_id)


# Events

def add_event(db: Database, run_id: str, type_: str, data: dict) -> None:
    seq = db.one("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM events WHERE run_id = ?", run_id)["n"]
    db.run("INSERT INTO events VALUES (?,?,?,?)", run_id, seq, type_, json.dumps(data))


def events_after(db: Database, run_id: str, seq: int) -> list[dict]:
    return _all(db, "SELECT seq, type, data FROM events WHERE run_id = ? AND seq > ? ORDER BY seq", run_id, seq)
