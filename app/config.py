"""Settings from environment variables. No secrets are stored here."""

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _path(name: str, default: Path) -> Path:
    return Path(os.getenv(name) or default)


def _int(name: str, default: int) -> int:
    return int(os.getenv(name) or default)


@dataclass
class Settings:
    database_url: str = os.getenv("DATABASE_URL", "")  # PostgreSQL. Needed for more than one server
    db_pool_size: int = _int("DB_POOL_SIZE", 5)
    sqlite_path: Path = _path("SQLITE_PATH", Path(tempfile.gettempdir()) / "izafa_v4.db")
    project: str = os.getenv("GOOGLE_CLOUD_PROJECT", "")
    location: str = os.getenv("GOOGLE_CLOUD_LOCATION", "global")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")  # from AI Studio. Not needed with a Google Cloud project
    gemini_model: str = os.getenv("GEMINI_MODEL", "") or "gemini-3.8-flash"
    gemini_thinking: str = os.getenv("GEMINI_THINKING", "low")  # these are short choices, and owners are waiting
    gemini_writing_thinking: str = os.getenv("GEMINI_WRITING_THINKING", "minimal")
    gemini_timeout_ms: int = _int("GEMINI_TIMEOUT_MS", 12_000)  # one slow answer is asked again
    gemini_runs_per_day: int = _int("GEMINI_RUNS_PER_DAY", 200)
    gemini_office_steps_per_day: int = _int("GEMINI_OFFICE_STEPS_PER_DAY", 600)  # all visitors together
    questions_per_visitor_day: int = _int("QUESTIONS_PER_VISITOR_DAY", 150)
    runs_per_visitor_hour: int = _int("RUNS_PER_VISITOR_HOUR", 60)
    max_refusals: int = 5
    lease_seconds: int = 120  # longer than the slowest single piece of agent work
    max_csv_bytes: int = 2_000_000
    max_csv_rows: int = 20_000
    max_sales_rows: int = 100_000  # for one business, across all its files
    uploads_per_day: int = _int("UPLOADS_PER_DAY", 300)
    upload_days: int = 7  # uploaded businesses are deleted after this

    @property
    def gemini_ready(self) -> bool:
        return bool(self.project or self.gemini_api_key)


settings = Settings()
