"""Reads the owner's own words, in English or Roman Urdu, into limits.

"15% se zyada nahi, budget 40 hazar, no dessert" -> discount 15, budget 40000, no gift
"""

import re

from app.domain.urdu import to_roman

_UNITS = {"hazar": 1_000, "hazaar": 1_000, "thousand": 1_000, "k": 1_000, "lakh": 100_000, "lac": 100_000}
_PERCENT = re.compile(r"(\d{1,3})\s*(?:%|percent|per cent|fisad|feesad)", re.I)
_MONEY = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*(hazaa?r|thousand|k|lakh|lac)?\b(?!\s*(?:%|percent|per cent|fisad|feesad))", re.I)
_GIFT = r"(?:free\s+)?(?:gift|dessert|meetha|biscuits?|scarf|hair wash|extra)"
_NO_GIFT = re.compile(rf"\b(?:no|without|bina|baghair)\s+(?:any\s+)?{_GIFT}|\b{_GIFT}\s+(?:nahi|nahin|mat|na)\b", re.I)


def numbers_in(text: str) -> set[int]:
    """Every value the text could mean, used to check Gemini's reading."""
    text = to_roman(text)
    found = {int(p) for p in _PERCENT.findall(text)}
    for digits, unit in _MONEY.findall(text):
        found.add(round(float(digits.replace(",", "")) * _UNITS.get(unit.lower(), 1)))
    return found


def read(text: str) -> dict:
    """Only what is clear. Anything doubtful is left out, and the owner is asked again."""
    text, out = to_roman(text), {}
    percents = {int(p) for p in _PERCENT.findall(text)}
    if len(percents) == 1:
        out["max_discount_pct"] = percents.pop()
    money = {round(float(d.replace(",", "")) * _UNITS.get(u.lower(), 1))
             for d, u in _MONEY.findall(_PERCENT.sub(" ", text))}
    money = {m for m in money if m >= 1_000}
    if len(money) == 1:
        out["budget"] = money.pop()
    if _NO_GIFT.search(text):
        out["gift_allowed"] = False
    return out


def clean(found: dict, text: str) -> dict:
    """Keep only valid limits. If the text has digits, every number must come from it."""
    allowed = numbers_in(text)
    out = {}
    pct, budget = found.get("max_discount_pct"), found.get("budget")
    if type(pct) is int and 5 <= pct <= 50 and (not allowed or pct in allowed):
        out["max_discount_pct"] = pct
    if type(budget) is int and 1_000 <= budget <= 100_000_000 and (not allowed or budget in allowed):
        out["budget"] = budget
    if found.get("gift_allowed") is False:
        out["gift_allowed"] = False
    return out
