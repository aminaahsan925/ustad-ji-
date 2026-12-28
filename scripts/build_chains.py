"""Examines every branch of the mock companies and saves the facts. Run it after changing app/data/chains.py."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.data import chains  # noqa: E402

facts = {chain: [chains.examine(chain, n) for n in range(c[2])] for chain, c in chains.CHAINS.items()}
chains.FACTS.write_text(json.dumps(facts, separators=(",", ":")))
for chain, branches in facts.items():
    print(chain, len(branches), "branches", sum(b["sales_after"] for b in branches), "rupees now")
    for b in branches:
        if any(b["leaks"].values()) or b["weather"] == "GUILTY":
            print("  ", b["branch_id"], b["area"], b["city"], round(100 * (b["sales_after"] / b["sales_before"] - 1), 1), b["weather"], b["rain_pct"], b["leaks"])
