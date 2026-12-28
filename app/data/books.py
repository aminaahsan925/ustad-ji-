"""Keeps the busiest sales files in memory, already split and counted.

A file is read again only if its sales or its limits have changed, so a cached copy can never be out of date.
Books are shared between requests and must not be changed.
"""

import json
from functools import lru_cache

from app.config import settings
from app.data import repository as repo
from app.domain.overview import Book


@lru_cache(maxsize=32)
def _load(store: str, business_id: str, version: int, limits: str) -> Book:
    return Book(repo.sales(business_id), repo.weather(business_id), json.loads(limits))


def get(business_id: str, limits: dict) -> Book:
    version = repo.get_business(business_id)["data_version"]
    return _load(settings.database_url or str(settings.sqlite_path), business_id, version, json.dumps(limits, sort_keys=True))
