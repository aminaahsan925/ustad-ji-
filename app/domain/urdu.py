"""Urdu script to the Roman words the rules already know. Speech recognition in Urdu returns this script."""

import re

_WORDS = {
    "کیوں": "kyun", "سیلز": "sales", "سیل": "sales", "بکری": "bikri", "منافع": "munafa", "نقصان": "nuqsan", "مسئلہ": "masla", "مسلہ": "masla",
    "وجہ": "wajah", "بارش": "barish", "موسم": "mausam", "گاہک": "gahak", "گاہکوں": "gahak", "کسٹمر": "customer", "کسٹمرز": "customers",
    "دن": "din", "پیر": "peer", "منگل": "mangal", "بدھ": "budh", "جمعہ": "jumma", "ہفتہ": "hafta", "اتوار": "itwar",
    "ڈسکاؤنٹ": "discount", "رعایت": "discount", "آفر": "offer", "پرانی": "purani", "پرانا": "purana", "مفت": "muft", "تحفہ": "gift", "گفٹ": "gift",
    "فیصد": "%", "پرسنٹ": "%", "اگر": "agar", "دوں": "doon", "بجٹ": "budget", "ہزار": "hazar", "لاکھ": "lakh", "نہیں": "nahi", "بغیر": "baghair",
    "زیادہ": "zyada", "کم": "kam", "اچھا": "acha", "اچھے": "achay", "بہترین": "best", "خراب": "kharab", "سب": "sab", "سے": "se", "گر": "gir", "رہی": "rahi", "گئی": "gayi",
    "شہر": "shehr", "برانچ": "branch", "کمپنی": "company", "مدد": "madad", "پہلے": "pehle", "مقابلہ": "muqabla", "اگلے": "agle", "سال": "saal", "مہینے": "mah",
    "لاہور": "Lahore", "کراچی": "Karachi", "پشاور": "Peshawar", "ملتان": "Multan", "راولپنڈی": "Rawalpindi", "کوئٹہ": "Quetta", "فیصل آباد": "Faisalabad",
    "اسلام آباد": "Islamabad", "حیدرآباد": "Hyderabad", "سیالکوٹ": "Sialkot", "گوجرانوالہ": "Gujranwala",
}
_ANY = re.compile("|".join(rf"(?<!\w){re.escape(w)}(?!\w)" for w in sorted(_WORDS, key=len, reverse=True)))
_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٪", "0123456789%")


def to_roman(text: str) -> str:
    return _ANY.sub(lambda m: _WORDS[m.group()], text.translate(_DIGITS))
