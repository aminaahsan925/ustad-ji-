"""Gemini paths, tested with a stand-in client. The real service is checked on Cloud Run."""

import json
from types import SimpleNamespace

import pytest

from app.agent.planners import GeminiPlanner
from app.agent.runner import Runner
from app.agent.tools import TOOLS, Context
from app.api import routes
from app.config import settings
from tests.conftest import pick


class FakeGemini:
    """Answers like the SDK. `script` can replace any tool choice with a bad one or an error."""

    def __init__(self, script=None, text="{{people}} customers left, worth {{leak}}.", reading=None):
        self.models, self.script, self.text, self.reading, self.calls = self, script, text, reading, 0

    def generate_content(self, model, contents, config):
        self.calls += 1
        if "text" in config.get("response_json_schema", {}).get("properties", {}):
            return SimpleNamespace(text=json.dumps({"text": self.text}), function_calls=None)
        if "response_json_schema" in config:
            return SimpleNamespace(text=json.dumps(self.reading))
        if "tools" not in config:
            return SimpleNamespace(text=self.text, function_calls=None)
        options = config["tool_config"]["function_calling_config"]["allowed_function_names"]
        if self.script and (choice := self.script(self.calls, options)):
            if isinstance(choice, Exception):
                raise choice
            return SimpleNamespace(function_calls=[SimpleNamespace(name=choice[0], args=choice[1])])
        args = {"reason": "This evidence matters next."}
        if options[-1] == "check_offer":
            prompt = json.loads(contents)
            args |= {"discount_pct": prompt["limits"]["max_discount_pct"], "gift": prompt["owner_refused_last_offer"]}
        return SimpleNamespace(function_calls=[SimpleNamespace(name=options[-1], args=args)])


@pytest.fixture
def use(client, monkeypatch):
    def install(fake):
        monkeypatch.setattr(routes, "runner", Runner(gemini=GeminiPlanner(client=fake)))
        return fake
    return install


def test_gemini_takes_its_own_path_to_the_same_answer(agent, use):
    use(FakeGemini(reading={"max_discount_pct": 15, "budget": None, "gift_allowed": None}))
    run_id = agent.start()
    events = agent.stream(run_id)
    started = pick(events, "step_started")
    assert started[0]["tool"] == "check_quiet_days" and {s["planner"] for s in started} == {"Gemini"}
    verdict = pick(events, "verdict")[0]
    assert verdict["written_by"] == "Gemini" and verdict["explanation"] == "214 customers left, worth Rs 397,782."
    refused = agent.post(run_id, "refuse", text="fifteen percent se zyada nahi").json()
    assert refused["read_by"] == "Gemini" and refused["understood"] == ["at most 15% off"]
    agent.stream(run_id)
    plan = agent.state(run_id)["plans"][-1]
    agent.post(run_id, "approve", plan_version=plan["version"])
    assert pick(agent.next(run_id), "result")[0]["decision"] == "NARROW"


def test_a_wrong_reading_falls_back_to_the_rules(agent, use):
    use(FakeGemini(reading={"max_discount_pct": 45}))
    run_id, _ = agent.offer()
    refused = agent.post(run_id, "refuse", text="15% se zyada nahi").json()
    assert refused["read_by"] == "Rules" and refused["understood"] == ["at most 15% off"]


def test_failure_switches_to_the_labelled_fallback(agent, use):
    use(FakeGemini(script=lambda n, options: TimeoutError() if n >= 3 else None))
    run_id = agent.start()
    events = agent.stream(run_id)
    planners = [s["planner"] for s in pick(events, "step_started")]
    assert len(pick(events, "fallback")) == 1 and planners[:2] == ["Gemini"] * 2
    assert set(planners[2:]) == {"Rule-based fallback"} and pick(events, "offer")


@pytest.mark.parametrize("bad, falls_back", [(1, False), (2, True)])
def test_invalid_choices_get_one_correction(agent, use, bad, falls_back):
    use(FakeGemini(script=lambda n, options: ("approve_offer", {}) if n <= bad else None))
    events = agent.stream(agent.start())
    assert bool(pick(events, "fallback")) is falls_back and pick(events, "offer")


def test_an_illegal_discount_is_blocked(agent, use):
    use(FakeGemini(script=lambda n, options: ("check_offer", {"discount_pct": 50, "gift": False})
                   if "check_offer" in options else None))
    events = agent.stream(agent.start())
    assert pick(events, "blocked") and pick(events, "offer")[0]["summary"]["discount_pct"] == 20


def test_invented_numbers_never_reach_the_screen(agent, use):
    use(FakeGemini(text="You lost Rs 999,999."))
    verdict = pick(agent.stream(agent.start()), "verdict")[0]
    assert verdict["written_by"] == "Template" and "999" not in verdict["explanation"]


def test_replay_and_daily_limit_never_call_gemini(agent, use, monkeypatch):
    fake = use(FakeGemini())
    run_id = agent.start()
    agent.stream(run_id)
    calls = fake.calls
    agent.stream(run_id)
    monkeypatch.setattr(settings, "gemini_runs_per_day", 0)
    assert pick(agent.stream(agent.start()), "offer") and fake.calls == calls


def test_requests_are_valid_for_the_real_sdk():
    """Builds the real SDK's config types, so a renamed field fails here and not on stage."""
    from google.genai import types

    seen = []

    class Capture:
        def generate_content(self, model, contents, config):
            seen.append(types.GenerateContentConfig(**config))
            return SimpleNamespace(text="{}", function_calls=[SimpleNamespace(name="read_sales", args={"reason": "ok"})])

    planner = GeminiPlanner(client=SimpleNamespace(models=Capture()))
    planner.choose(Context("tea", {}, "INVESTIGATING"), list(TOOLS), "weather")
    planner.read_refusal("15%")
    planner.write("x", {"a": "b"})
    assert len(seen[0].tools[0].function_declarations) == len(TOOLS) and seen[1].response_json_schema
