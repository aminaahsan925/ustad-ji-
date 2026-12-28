"""Companies with many branches: the mock data, the head-office agent and the visit to one branch."""

import json
from types import SimpleNamespace

import pytest

from app.agent import head_office
from app.agent.planners import GeminiPlanner
from app.agent.runner import Runner
from app.api import routes
from app.config import settings
from app.data import chains, repository as repo
from tests.conftest import pick


def scan(client, company) -> tuple[list[dict], dict]:
    done, steps = [], []
    while True:
        answer = client.post(f"/api/companies/{company}/step", json={"done": done})
        assert answer.status_code == 200, answer.text
        if "verdict" in answer.json():
            return steps, answer.json()["verdict"]
        steps.append(answer.json()["step"])
        done.append(steps[-1]["tool"])


def test_saved_facts_match_the_sales_files():
    for chain, company in chains.CHAINS.items():
        assert chains.facts()[chain] == json.loads(json.dumps([chains.examine(chain, n) for n in range(company[2])]))


def test_the_agent_finds_what_is_hidden_and_nothing_else():
    kinds = {"lost": "lost_customers", "deal": "discounts", "quiet": "quiet_day"}
    for chain, company in chains.CHAINS.items():
        for n, b in enumerate(chains.facts()[chain]):
            story = company[7].get(n)
            assert (b["weather"] == "GUILTY") == (story == "rain"), b
            assert [k for k, size in b["leaks"].items() if size] == ([kinds[story]] if story in kinds else []), b


def test_companies_are_big_and_the_map_does_not_hint(client):
    listed = client.get("/api/companies").json()
    assert len(listed) == 4 and all(c["branches"] >= 20 and c["sales_after"] > 30_000_000 for c in listed)
    company = client.get("/api/companies/lazzat").json()
    assert len(company["map"]) == 24 and sum(b["sales"] for b in company["map"]) == company["sales_after"]
    assert "leak" not in json.dumps(company)
    assert client.get("/api/companies/nothing").status_code == 404


@pytest.mark.parametrize("company, branch, leak", [
    ("lazzat", "lazzat-02", "lost_customers"), ("khareed", "khareed-15", "lost_customers"),
    ("resham", "resham-01", "lost_customers"), ("sehat", "sehat-11", "lost_customers")])
def test_head_office_picks_the_branch_with_the_biggest_leak(client, company, branch, leak):
    steps, verdict = scan(client, company)
    assert [s["tool"] for s in steps] == list(head_office.STEPS)
    chosen = verdict["choice"]["chosen"]
    assert (chosen["branch_id"], chosen["leak"]) == (branch, leak)
    assert not steps[1]["result"]["shared"] and steps[2]["result"]["excused"]
    excused = {b["branch_id"] for b in steps[2]["result"]["excused"]}
    assert not excused & {b["branch_id"] for b in verdict["choice"]["ranking"]}


def test_steps_in_an_impossible_order_are_refused(client):
    assert client.post("/api/companies/lazzat/step", json={"done": ["choose_branch"]}).status_code == 422
    assert client.post("/api/companies/lazzat/step", json={"done": ["read_network", "read_network"]}).status_code == 422


@pytest.mark.parametrize("branch", ["lazzat-02", "khareed-15", "khareed-23", "resham-12", "sehat-11", "resham-19"])
def test_a_whole_visit_to_one_branch(agent, branch):
    """The same agent that helps one shop works inside a branch, from the sales file to the judged offer."""
    run_id, offer = agent.offer(branch)
    assert offer["plan_version"] >= 1
    assert agent.post(run_id, "approve", plan_version=offer["plan_version"]).status_code == 200
    result = pick(agent.next(run_id), "result")[-1]
    assert result["decision"] in ("KEEP", "NARROW", "STOP")
    chain = branch.split("-")[0]
    verdict = pick([(e["type"], e["data"]) for e in agent.state(run_id)["events"]], "verdict")[0]
    size = next(x["size"] for x in verdict["leaks"] if x["id"] == verdict["chosen"])
    facts = next(b for b in chains.facts()[chain] if b["branch_id"] == branch)
    assert size == max(facts["leaks"].values())


def test_a_rainy_branch_gets_no_offer(agent):
    verdict = pick(agent.stream(agent.start("lazzat-10")), "verdict")[0]
    assert verdict["chosen"] is None and verdict["why"] == "weather"


def test_branches_are_written_once_and_cannot_be_changed(client):
    assert repo.get_business("sehat-04") is None
    first = client.get("/api/businesses/sehat-04").json()
    assert first == client.get("/api/businesses/sehat-04").json() and first["company"] == "sehat"
    assert client.post("/api/businesses/sehat-04/sales", json={"csv": "x" * 20}).status_code == 409
    assert client.get("/api/businesses/sehat-99").status_code == 404
    assert "sehat-04" not in [b["business_id"] for b in client.get("/api/businesses").json()]


def test_the_same_leak_elsewhere_comes_next(client):
    after = client.get("/api/companies/lazzat/after/lazzat-02").json()
    assert after["leak"] == "lost_customers"
    assert [b["branch_id"] for b in after["branches"]] == ["lazzat-09", "lazzat-13", "lazzat-07"]
    assert client.get("/api/companies/lazzat/after/sehat-04").status_code == 404


class FakeGemini:
    """Chooses the last tool it may use, and writes with placeholders."""

    def __init__(self, text="Go to {{branch}} first. {{leaking}} branches leak, and this one loses {{leak}}.", broken=False):
        self.models, self.text, self.broken, self.calls = self, text, broken, 0

    def generate_content(self, model, contents, config):
        self.calls += 1
        if self.broken:
            raise TimeoutError
        if "tools" not in config:
            return SimpleNamespace(text=self.text)
        names = config["tool_config"]["function_calling_config"]["allowed_function_names"]
        return SimpleNamespace(function_calls=[SimpleNamespace(name=names[-1], args={"reason": "This matters most now."})])


def use(monkeypatch, fake):
    monkeypatch.setattr(routes, "runner", Runner(gemini=GeminiPlanner(client=fake)))


def test_gemini_chooses_its_own_order_and_reaches_the_same_branch(client, monkeypatch):
    use(monkeypatch, FakeGemini())
    steps, verdict = scan(client, "lazzat")
    assert steps[0]["tool"] == "map_leaks" and steps[0]["planner"] == "Gemini" and steps[0]["reason"] == "This matters most now."
    assert verdict["written_by"] == "Gemini" and verdict["text"].startswith("Go to Gulberg, Lahore first. 7 branches leak")


def test_gemini_failing_or_inventing_numbers_changes_nothing(client, monkeypatch):
    use(monkeypatch, FakeGemini(broken=True))
    steps, verdict = scan(client, "lazzat")
    assert verdict["choice"]["chosen"]["branch_id"] == "lazzat-02" and verdict["written_by"] == "Built-in wording"
    use(monkeypatch, FakeGemini(text="{{branch}} loses 900 crore, {{leak}} {{leaking}}"))
    assert scan(client, "lazzat")[1]["written_by"] == "Built-in wording"


def test_gemini_has_a_daily_limit_at_head_office(client, monkeypatch):
    fake = FakeGemini()
    use(monkeypatch, fake)
    monkeypatch.setattr(settings, "gemini_office_steps_per_day", 2)
    steps, _ = scan(client, "lazzat")
    assert fake.calls == 2 and [s["planner"] for s in steps[:3]] == ["Gemini", "Gemini", "Rule-based planner"]


def test_a_key_or_a_project_turns_gemini_on(monkeypatch):
    seen = {}
    monkeypatch.setattr("google.genai.Client", lambda **kw: seen.update(kw) or SimpleNamespace())
    assert not settings.gemini_ready
    monkeypatch.setattr(settings, "gemini_api_key", "from-the-environment")
    assert settings.gemini_ready
    GeminiPlanner()
    assert seen["api_key"] == "from-the-environment" and "project" not in seen
    seen.clear()
    monkeypatch.setattr(settings, "project", "my-project")
    GeminiPlanner()
    assert seen["project"] == "my-project" and "api_key" not in seen
