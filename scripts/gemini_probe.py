"""Shows what Gemini really returns, how long it takes and whether the app accepts it.

    GOOGLE_CLOUD_PROJECT=... python -m scripts.gemini_probe
"""

import json
import logging
import os
import tempfile
import time

os.environ.setdefault("SQLITE_PATH", tempfile.mktemp(suffix=".db"))

from fastapi.testclient import TestClient  # noqa: E402

from app.agent import planners  # noqa: E402
from app.main import app  # noqa: E402

logging.disable(logging.CRITICAL)
seen = []
original = planners.GeminiPlanner._generate


def watched(self, prompt, config):
    start = time.time()
    try:
        response = original(self, prompt, config)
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
