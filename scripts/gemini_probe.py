"""Shows what Gemini really returns, how long it takes and whether the app accepts it.

    GOOGLE_CLOUD_PROJECT=... python -m scripts.gemini_probe
"""

import base64
import json
import logging
import os
import tempfile
import time
from pathlib import Path

os.environ.setdefault("SQLITE_PATH", tempfile.mktemp(suffix=".db"))

from fastapi.testclient import TestClient  # noqa: E402

from app.agent import planners  # noqa: E402
from app.main import app  # noqa: E402

logging.disable(logging.CRITICAL)
seen = []
original = planners.GeminiPlanner._generate


def watched(self, prompt, config, thinking=None):
    start = time.time()
    try:
        response = original(self, prompt, config, thinking)
    except Exception as error:
        seen.append((round(time.time() - start, 1), f"ERROR {error} / {error.__cause__!r}"))
        raise
    calls = response.function_calls
    seen.append((round(time.time() - start, 1), f"{calls[0].name} {dict(calls[0].args or {})}" if calls else response.text))
    return response


def show(title, result):
    print(f"\n## {title}\n   -> {json.dumps(result, ensure_ascii=False)[:260]}")
    for seconds, text in seen:
        print(f"   {seconds}s {str(text)[:330]!r}")
    seen.clear()


planners.GeminiPlanner._generate = watched
with TestClient(app) as web:
    def ask(scope, id_, question):
        r = web.post("/api/advice", json={"scope": scope, "id": id_, "question": question}).json()
        show(question, {k: r.get(k) for k in ("answered", "answer", "steps_chosen_by", "written_by")})

    ask("company", "lazzat", "Which branch needs help first?")
    ask("business", "restaurant", "Agar 30% discount doon to?")
    done = []
    while "verdict" not in (r := web.post("/api/companies/lazzat/step", json={"done": done}).json()):
        done.append(r["step"]["tool"])
    show("head office", {"written_by": r["verdict"]["written_by"]})
    run = web.post("/api/runs", json={"business_id": "restaurant", "suspect": "weather"}).json()["run_id"]
    web.get(f"/api/runs/{run}/stream")
    state = web.get(f"/api/runs/{run}").json()
    show("shop run", {"engine": state["engine"], "written": [e["data"].get("written_by") for e in state["events"] if "written_by" in e["data"]]})
    version = [e["data"] for e in state["events"] if e["type"] == "offer"][-1]["plan_version"]
    r = web.post(f"/api/runs/{run}/refuse", json={"text": "15 feesad se zyada nahi"}).json()
    show("refusal in Roman Urdu", r)
    web.get(f"/api/runs/{run}/stream")
    version = [e["data"] for e in web.get(f"/api/runs/{run}").json()["events"] if e["type"] == "offer"][-1]["plan_version"]
    web.post(f"/api/runs/{run}/approve", json={"plan_version": version})
    for language in ("roman", "english"):
        show(f"message, {language}", web.get(f"/api/runs/{run}/message", params={"language": language}).json())
    page = base64.b64encode(Path("static/khata_sample.jpg").read_bytes()).decode()
    r = web.post("/api/khata", json={"image": page}).json()
    seen.clear()
    show("khata", {"rows": len(r.get("rows", [])), "to_check": r.get("to_check"), "detail": r.get("detail")})
    for row in r.get("rows", []):
        print("  ", row["date"], row["customer"], row["amount"], row["offer"], row["discount"], row["look"])
