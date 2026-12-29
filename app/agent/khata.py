"""Turns a photo of a paper sales register into rows. Gemini reads, the code checks, the owner confirms.

The photo is not stored. A row that is not a possible sale is marked, never repaired by guessing.
"""

import base64
import binascii
import re
from datetime import date

from app.agent.planners import GeminiPlanner
from app.data.importer import MAX_AMOUNT

MAX_BYTES = 3_000_000
MAX_ROWS = 120
KINDS = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG": "image/png", b"RIFF": "image/webp"}


class BadPhoto(ValueError):
    """The photo cannot be read. The message says why."""


def picture(data: str) -> tuple[bytes, str]:
    try:
        image = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise BadPhoto("This is not a photo I can open.") from None
    if len(image) > MAX_BYTES:
        raise BadPhoto("The photo is larger than 3 MB.")
    kind = next((k for start, k in KINDS.items() if image.startswith(start)), None)
    if kind is None:
        raise BadPhoto("Please use a JPEG, PNG or WebP photo.")
    return image, kind


def check(raw: dict, today: date) -> dict:
    """One row as the owner will see it, with everything that needs his eye."""
    look = ["hard to read"] if raw.get("unsure") else []
    day = str(raw.get("date") or "")[:10]
    try:
        if not date(2000, 1, 1) <= date.fromisoformat(day) <= today:
            look.append("check the date")
    except ValueError:
        day = ""
        look.append("no clear date")
    amount, discount = raw.get("amount"), raw.get("discount") or 0
    if type(amount) is not int or not 1 <= amount <= MAX_AMOUNT:
        amount = None
        look.append("no clear amount")
    if not discount and (said := re.search(r"(\d{1,2})\s*%", str(raw.get("offer") or ""))):
        discount = int(said[1])  # "10% off" written as an offer
    if type(discount) is not int or not 0 <= discount <= 95:
        discount = 0
        look.append("check the discount")
    customer = " ".join(str(raw.get("customer") or "").split())[:40]
    if not customer:
        look.append("no customer")
    offer = str(raw.get("offer") or "").strip()[:40]
    return {"date": day, "customer": customer, "amount": amount, "offer": offer, "discount": discount, "look": look}


def read(data: str, gemini: GeminiPlanner, today: date) -> dict:
    image, kind = picture(data)
    rows = [check(r, today) for r in gemini.read_khata(image, kind, str(today))[:MAX_ROWS]]
    if not rows:
        raise BadPhoto("I could not find any sales on this page. Try a brighter, straighter photo.")
    return {"rows": rows, "to_check": sum(bool(r["look"]) for r in rows), "read_by": "Gemini"}
