"""The full evidence behind one run, in a file that shows if anybody changed it later.

Each line carries a fingerprint made from its own content and the fingerprint before it. Change one number
anywhere and every fingerprint after it stops matching.
"""

import hashlib
import json

from app.agent import store
from app.data.db import tx


def _entries(run: dict, steps: list[dict], plans: list[dict], events: list[dict]) -> list[dict]:
    out = [{"what": "started", "business": run["business_id"], "owner_blames": run["suspect"], "limits": run["limits"]}]
    out += [{"what": "step", "tool": s["tool"], "input": s["args"], "why": s["reason"], "chosen_by": s["planner"], "result": s["result"],
             "ms": s["ms"]} for s in steps if s["result"] is not None]
    out += [{"what": "offer", "version": p["version"], "state": p["state"], "plan": p["plan"], "fingerprint": p["fingerprint"],
             "checks": p["review"]["checks"]} for p in plans]
    out += [{"what": e["type"], **e["data"]} for e in events if e["type"] in ("refused", "approved", "result", "stopped", "report")]
    return out


def _link(before: str, entry: dict) -> str:
    return hashlib.sha256((before + json.dumps(entry, sort_keys=True, default=str)).encode()).hexdigest()


def build(run_id: str) -> dict:
    with tx(write=False) as db:
        run = store.get_run(db, run_id)
        entries = _entries(run, store.steps(db, run_id), store.plans(db, run_id), store.events_after(db, run_id, 0))
    chain, before = [], ""
    for entry in entries:
        before = _link(before, entry)
        chain.append({"n": len(chain) + 1, **entry, "seal": before})
    return {"run_id": run_id, "status": run["status"], "simulated_customers": True, "entries": chain, "seal": before}


def intact(report: dict) -> bool:
    before = ""
    for e in report["entries"]:
        entry = {k: v for k, v in e.items() if k not in ("n", "seal")}
        before = _link(before, entry)
        if before != e["seal"]:
            return False
    return before == report["seal"]
