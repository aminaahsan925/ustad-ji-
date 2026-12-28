"""One database for everything: PostgreSQL when DATABASE_URL is set, otherwise a local SQLite file.

SQL is written once with `?` placeholders and must be valid in both.
"""

import sqlite3
import threading
from contextlib import contextmanager

from app.config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS businesses (
    business_id TEXT PRIMARY KEY, title TEXT NOT NULL, is_sample INTEGER NOT NULL,
    position INTEGER NOT NULL, created_at DOUBLE PRECISION NOT NULL,
    data_version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS limits (
    business_id TEXT PRIMARY KEY REFERENCES businesses (business_id) ON DELETE CASCADE,
    budget INTEGER NOT NULL, max_discount_pct INTEGER NOT NULL, min_margin_pct INTEGER NOT NULL,
    cost_pct INTEGER NOT NULL, gift_name TEXT NOT NULL, gift_cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sales (
    business_id TEXT NOT NULL REFERENCES businesses (business_id) ON DELETE CASCADE,
    sale_id INTEGER NOT NULL, day TEXT NOT NULL, customer_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0), offer TEXT, discount_pct INTEGER NOT NULL,
    PRIMARY KEY (business_id, sale_id));
CREATE TABLE IF NOT EXISTS days (
    business_id TEXT NOT NULL REFERENCES businesses (business_id) ON DELETE CASCADE,
    day TEXT NOT NULL, is_rain INTEGER, PRIMARY KEY (business_id, day));

CREATE TABLE IF NOT EXISTS journeys (
    journey_id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses (business_id) ON DELETE CASCADE,
    created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS lessons (
    journey_id TEXT NOT NULL REFERENCES journeys (journey_id) ON DELETE CASCADE, cycle INTEGER NOT NULL,
    leak TEXT NOT NULL, approach TEXT NOT NULL, decision TEXT NOT NULL, extra_profit INTEGER NOT NULL,
    spent INTEGER NOT NULL, rounds INTEGER NOT NULL, simulated INTEGER NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY (journey_id, cycle));
CREATE TABLE IF NOT EXISTS bazaars (
    bazaar_id TEXT PRIMARY KEY, visitor TEXT NOT NULL, engine TEXT NOT NULL, created_at DOUBLE PRECISION NOT NULL,
    version INTEGER NOT NULL, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS office_steps (day TEXT PRIMARY KEY, used INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY, journey_id TEXT NOT NULL REFERENCES journeys (journey_id) ON DELETE CASCADE,
    cycle INTEGER NOT NULL, data_version INTEGER NOT NULL, carried TEXT NOT NULL, measured_to TEXT, business_id TEXT NOT NULL REFERENCES businesses (business_id) ON DELETE CASCADE,
    suspect TEXT NOT NULL, status TEXT NOT NULL, phase INTEGER NOT NULL DEFAULT 0,
    trial_round INTEGER NOT NULL DEFAULT 0, limits TEXT NOT NULL, engine TEXT NOT NULL,
    started_with TEXT NOT NULL, visitor TEXT NOT NULL, created_at DOUBLE PRECISION NOT NULL,
    lease_owner TEXT, lease_until DOUBLE PRECISION NOT NULL DEFAULT 0,
    UNIQUE (journey_id, cycle));
CREATE TABLE IF NOT EXISTS steps (
    run_id TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE, idx INTEGER NOT NULL,
    phase INTEGER NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, reason TEXT NOT NULL,
    planner TEXT NOT NULL, result TEXT, ms INTEGER, PRIMARY KEY (run_id, idx));
CREATE TABLE IF NOT EXISTS plans (
    run_id TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE, version INTEGER NOT NULL,
    state TEXT NOT NULL, plan TEXT NOT NULL, fingerprint TEXT NOT NULL, summary TEXT NOT NULL,
    review TEXT NOT NULL, PRIMARY KEY (run_id, version));
CREATE TABLE IF NOT EXISTS events (
    run_id TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE, seq INTEGER NOT NULL,
    type TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (run_id, seq));
CREATE TABLE IF NOT EXISTS trial (
    run_id TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE, customer_id TEXT NOT NULL,
    held_back INTEGER NOT NULL, part TEXT NOT NULL, code TEXT, closed INTEGER NOT NULL DEFAULT 0,
    used_at DOUBLE PRECISION, bill INTEGER, discount INTEGER, gift INTEGER,
    PRIMARY KEY (run_id, customer_id), UNIQUE (run_id, code));
CREATE TABLE IF NOT EXISTS outcomes (
    run_id TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE, round INTEGER NOT NULL,
    customer_id TEXT NOT NULL, bill INTEGER NOT NULL, discount INTEGER NOT NULL, gift INTEGER NOT NULL,
    PRIMARY KEY (run_id, round, customer_id));
CREATE INDEX IF NOT EXISTS runs_by_time ON runs (created_at);
CREATE INDEX IF NOT EXISTS runs_by_visitor ON runs (visitor, created_at);
CREATE INDEX IF NOT EXISTS runs_by_business ON runs (business_id);
"""

_pool = None
_pool_lock = threading.Lock()
_open = threading.local()


def is_postgres() -> bool:
    return bool(settings.database_url)


def _get_pool():
    global _pool
    with _pool_lock:
        if _pool is None:
            from psycopg.rows import dict_row
            from psycopg_pool import ConnectionPool

            # prepare_threshold=None keeps this safe behind PgBouncer-style poolers.
            _pool = ConnectionPool(
                settings.database_url, min_size=1, max_size=settings.db_pool_size, timeout=15, open=True,
                check=ConnectionPool.check_connection,
                kwargs={"row_factory": dict_row, "prepare_threshold": None})
        return _pool


def close() -> None:
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.close()
            _pool = None


class Database:
    """The few calls the app needs, the same for both databases."""

    def __init__(self, connection, postgres: bool):
        self._c, self._pg = connection, postgres

    def run(self, sql: str, *args) -> int:
        """Execute and return the number of rows changed."""
        return self._c.execute(sql.replace("?", "%s") if self._pg else sql, args).rowcount

    def many(self, sql: str, rows: list[tuple]) -> None:
        if self._pg:
            with self._c.cursor() as cursor:
                cursor.executemany(sql.replace("?", "%s"), rows)
        else:
            self._c.executemany(sql, rows)

    def all(self, sql: str, *args) -> list[dict]:
        return [dict(r) for r in self._c.execute(sql.replace("?", "%s") if self._pg else sql, args).fetchall()]

    def one(self, sql: str, *args) -> dict | None:
        rows = self.all(sql, *args)
        return rows[0] if rows else None

    def lock_startup(self) -> None:
        """Lets only one server at a time prepare the database."""
        if self._pg:
            self._c.execute("SELECT pg_advisory_xact_lock(20261227)")

    @property
    def for_update(self) -> str:
        """Row lock for PostgreSQL. SQLite already locks the whole file in `tx`."""
        return " FOR UPDATE" if self._pg else ""


@contextmanager
def tx(write: bool = True):
    """One transaction: everything inside is saved together or not at all.

    A second transaction inside the first is refused. It would hold two connections at once, and under
    load every server thread could end up waiting for a connection that another one holds.
    """
    if getattr(_open, "busy", False):
        raise RuntimeError("Finish the open transaction before starting another one")
    _open.busy = True
    try:
        with _transaction(write) as db:
            yield db
    finally:
        _open.busy = False


@contextmanager
def _transaction(write: bool):
    if is_postgres():
        with _get_pool().connection() as connection:
            yield Database(connection, True)
        return
    settings.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(settings.sqlite_path, timeout=20, isolation_level=None)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield Database(connection, False)
        connection.execute("COMMIT")
    except BaseException:
        if connection.in_transaction:
            connection.execute("ROLLBACK")
        raise
    finally:
        connection.close()


def create_schema(db: Database) -> None:
    for statement in SCHEMA.split(";"):
        if statement.strip():
            db.run(statement)
