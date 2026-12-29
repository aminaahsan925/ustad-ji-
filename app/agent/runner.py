"""Moves a run forward one small, saved piece at a time.

Because every piece is saved before the next begins, a dropped connection can be
resumed, and replaying a finished run never calls Gemini again.

    INVESTIGATING -> PLANNING -> AWAITING_APPROVAL -> RUNNING -> MEASURING -> DONE
                  -> NO_ACTION       ^ refusal |          ^ narrowed |
"""

import json
import logging
import time
from contextlib import contextmanager
from dataclasses import asdict, replace

from app.agent import campaign, store, words
from app.agent.planners import GeminiPlanner, PlannerError, RulePlanner
from app.agent.tools import LEAK_NAMES, PHASES, TOOLS, Context, ToolError, allowed
from app.config import settings
from app.data import repository as repo
from app.data.db import tx
from app.domain import economics, futures, guardian, playbook, refusal
from app.domain.economics import Plan

log = logging.getLogger("izafa.runner")
WORKING = ("INVESTIGATING", "PLANNING", "MEASURING")
DAY = 86_400
LAST_ROUND = 2
MAX_VERSIONS = 20


class Conflict(RuntimeError):
    """The action does not fit the run's current state."""


class NotUnderstood(ValueError):
    """The owner's words contained no clear limit."""


class TooMany(RuntimeError):
    """A usage limit was reached."""


class Runner:
    def __init__(self, gemini=None):
        self.rules = RulePlanner()
        self._gemini = gemini

    # Setup

    @property
    def gemini_on(self) -> bool:
        return self._gemini is not None or settings.gemini_ready

    def _planner(self, run: dict):
        return self.rules if run["engine"] != "gemini" else self._connect()

    def _connect(self) -> GeminiPlanner:
        if self._gemini is None:
            self._gemini = GeminiPlanner()
        return self._gemini

    def for_head_office(self) -> GeminiPlanner | None:
        """Gemini for one step at a head office, or None if it is off or today's limit is used up."""
        if not self.gemini_on:
            return None
        return self._connect() if self._count() <= settings.gemini_office_steps_per_day else None

    def for_question(self, visitor: str) -> GeminiPlanner | None:
        """The same for one question. Each visitor has a daily limit, with or without Gemini."""
        if self._count(visitor) > settings.questions_per_visitor_day:
            raise TooMany("You have asked a lot today. Please come back tomorrow.")
        return self.for_head_office()

    @staticmethod
    def _count(who: str = "") -> int:
        today = time.strftime("%Y-%m-%d", time.gmtime())
        with tx() as db:
            db.run("DELETE FROM office_steps WHERE day < ?", today)
            db.run("INSERT INTO office_steps VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET used = office_steps.used + 1", today + who)
            return db.one("SELECT used FROM office_steps WHERE day = ?", today + who)["used"]

    def start(self, business_id: str, suspect: str, visitor: str) -> str:
        limits, business = repo.limits(business_id), repo.get_business(business_id)
        with tx() as db:
            engine = self._engine(db, visitor)
            return store.create_run(db, store.create_journey(db, business_id), 1, business, suspect, limits, engine,
                                    visitor, {})

    def keep_going(self, run_id: str, visitor: str) -> str:
        """The next stop in the same journey. Lessons and the owner's limits come along, and so do the facts
        unless new sales have arrived. Asking twice returns the same run."""
        with tx() as db:
            run = store.lock_run(db, run_id)
            if following := store.next_run(db, run):
                return following
            if run["status"] not in ("DONE", "STOPPED"):
                raise Conflict("Finish this offer first.")
            business = db.one("SELECT business_id, data_version FROM businesses WHERE business_id = ?", run["business_id"])
            carried = {}
            if business["data_version"] == run["data_version"]:
                known = run["carried"] | {s["tool"]: s["result"] for s in store.steps(db, run_id) if s["result"]}
                carried = {t: known[t] for t in PHASES["INVESTIGATING"] if t in known
                           and t not in ("recall_lessons", "rank_leaks")}
            return store.create_run(db, run["journey_id"], run["cycle"] + 1, business, run["suspect"], run["limits"],
                                    self._engine(db, visitor), visitor, carried)

    def _engine(self, db, visitor: str) -> str:
        """Checks the usage limits and decides who chooses the steps."""
        if store.runs_since(db, 3600, visitor=visitor) >= settings.runs_per_visitor_hour:
            raise TooMany("Too many runs from this visitor. Please try again later.")
        if self.gemini_on and store.runs_since(db, DAY, engine="gemini") < settings.gemini_runs_per_day:
            return "gemini"
        return "rules"

    # The loop

    @contextmanager
    def _save(self, run: dict):
        """A transaction that fails if another server has taken over this run."""
        with tx() as db:
            store.lock_run(db, run["run_id"], run["lease_owner"])
            yield db

    def advance(self, run_id: str, owner: str) -> None:
        """Do one piece of work: choose a step, run a step, or finish the phase. The caller holds the lease."""
        with tx() as db:
            run, steps = store.lock_run(db, run_id, owner), store.steps(db, run_id)
            if run["status"] not in WORKING:
                return
            people = campaign.trial_people(db, run)
            lessons = store.lessons(db, run["journey_id"])
        done = [s for s in steps if s["result"] is not None]
        ctx = Context(run["business_id"], run["limits"], run["status"], run["phase"], people,
                      run["carried"] | {s["tool"]: s["result"] for s in done},
                      {s["tool"]: s["result"] for s in done if s["phase"] == run["phase"]},
                      run["cycle"], lessons)
        if steps and steps[-1]["result"] is None:
            self._run_step(run, ctx, steps[-1])
        elif options := allowed(ctx):
            self._choose_step(run, ctx, options)
        else:
            {"INVESTIGATING": self._give_verdict, "PLANNING": self._propose, "MEASURING": self._judge}[run["status"]](run, ctx)

    def _fall_back(self, run: dict, why: str) -> None:
        log.warning("run=%s fallback reason=%s", run["run_id"], why)
        run["engine"] = "fallback"
        with self._save(run) as db:
            store.update_run(db, run["run_id"], engine="fallback")
            store.add_event(db, run["run_id"], "fallback", {
                "text": "Gemini is unavailable, so the rule-based fallback is choosing the steps."})

    def _choose_step(self, run: dict, ctx: Context, options: list[str]) -> None:
        tool = args = reason = None
        if run["engine"] == "gemini":
            problem = ""
            for _ in range(2):  # one chance to correct an invalid choice
                try:
                    tool, args, reason = self._planner(run).choose(ctx, options, run["suspect"], problem)
                    if tool not in options:
                        raise ToolError(f"choose one of {options}")
                    TOOLS[tool].run(ctx, args)  # validates the arguments; tools never change anything
                    break
                except ToolError as error:
                    tool, problem = None, str(error)
                except PlannerError as error:
                    tool, problem = None, str(error)
                    break
            if tool is None:
                self._fall_back(run, problem)
        if tool is None:
            tool, args, reason = self.rules.choose(ctx, options, run["suspect"])
        planner = {"gemini": "Gemini", "rules": "Rule-based planner", "fallback": "Rule-based fallback"}[run["engine"]]
        reason = words.clean_reason(reason, TOOLS[tool].reason)
        with self._save(run) as db:
            idx = store.add_step(db, run, tool, args, reason, planner)
            store.add_event(db, run["run_id"], "step_started", {
                "step": idx, "tool": tool, "title": TOOLS[tool].title, "reason": reason, "planner": planner})

    def _run_step(self, run: dict, ctx: Context, step: dict) -> None:
        began = time.perf_counter()
        result = TOOLS[step["tool"]].run(ctx, step["args"])
        ms = round((time.perf_counter() - began) * 1000)
        with self._save(run) as db:
            store.finish_step(db, run["run_id"], step["idx"], result, ms)
            event = {"step": step["idx"], "tool": step["tool"], "title": TOOLS[step["tool"]].title, "result": result}
            store.add_event(db, run["run_id"], "step_finished", event)
            if "review" in result:
                state = "checked" if result["review"]["passed"] else "blocked"
                version = store.add_plan(db, run["run_id"], state, result["plan"], result["fingerprint"],
                                         result["summary"], result["review"])
                if state == "blocked":
                    store.add_event(db, run["run_id"], "blocked", {
                        "plan_version": version, "summary": result["summary"], "reasons": result["review"]["reasons"]})
        log.info("run=%s tool=%s planner=%s ms=%s", run["run_id"], step["tool"], step["planner"], ms)

    def _explain(self, run: dict, task: str, template: str, facts: dict, required: tuple[str, ...]) -> dict:
        """Use Gemini's wording if it passes every check, otherwise the built-in wording."""
        if run["engine"] == "gemini":
            try:
                draft = self._planner(run).write(task + words.keep_to(template) + words.must_use(required), facts)
                if words.usable(draft, facts, required):
                    return {"explanation": words.fill(draft, facts), "written_by": "Gemini"}
                log.warning("run=%s wording rejected", run["run_id"])
            except PlannerError:
                pass
        return {"explanation": words.fill(template, facts), "written_by": "Template"}

    def _give_verdict(self, run: dict, ctx: Context) -> None:
        rank = ctx.results["rank_leaks"]
        headline, template, facts = words.verdict(ctx.results)
        status = "PLANNING" if rank["chosen"] else "NO_ACTION"
        needed = {"lost_customers": ("people", "leak"), "discounts": ("offer", "margin", "profit_now"),
                  "quiet_day": ("day", "average", "typical")}.get(rank["chosen"])
        said = self._explain(run, f"Explain this finding to the owner: {headline}", template, facts, needed) \
            if needed else {"explanation": words.fill(template, facts), "written_by": "Template"}
        with self._save(run) as db:
            store.update_run(db, run["run_id"], status=status, phase=1)
            store.add_event(db, run["run_id"], "verdict", {
                "headline": headline, "chosen": rank["chosen"], "why": rank["why"], "leaks": rank["leaks"],
                "cycle": run["cycle"], "approach": rank["approach"],
                "guess": words.owner_guess(run["suspect"], ctx.results) if run["cycle"] == 1 else None, "sales": ctx.results["read_sales"],
                "weather": ctx.results["check_weather"], "status": status} | said)

    def _propose(self, run: dict, ctx: Context) -> None:
        with tx(write=False) as db:
            latest = store.plans(db, run["run_id"])[-1]
        if latest["state"] == "blocked":
            with self._save(run) as db:
                store.update_run(db, run["run_id"], status="NO_ACTION")
                store.add_event(db, run["run_id"], "no_offer", {
                    "text": "No offer fits inside your limits, so I will not suggest one."})
            return
        s = latest["summary"]
        headline, template, facts = words.offer(s, ctx.target["leak"].get("offer"))
        said = self._explain(run, f"Explain this offer to the owner: {headline}. Say why some customers are held back.",
                             template, facts, ("people", "min_bill", "max_cost", "held_back")
                             + (("gift",) if s["discount_pct"] == 0 else ()))
        with self._save(run) as db:
            store.set_plan_state(db, run["run_id"], latest["version"], "proposed")
            store.update_run(db, run["run_id"], status="AWAITING_APPROVAL")
            store.add_event(db, run["run_id"], "offer", {
                "plan_version": latest["version"], "headline": headline, "summary": s,
                "checks": latest["review"]["checks"], "status": "AWAITING_APPROVAL"} | said)

    def _judge(self, run: dict, ctx: Context) -> None:
        """Acts on the agent's own judgement. It may only shrink or stop an approved offer, never grow it."""
        measured, decision = ctx.this_phase["measure_results"], ctx.this_phase["judge_offer"]
        headline, template, facts = words.result(
            measured, decision, ctx.results["check_offer"]["plan"]["action"])
        said = self._explain(run, f"Tell the owner honestly how your own offer did: {headline}", template, facts,
                             ("bought", "expected", "extra") + (("dropped",) if decision["decision"] == "NARROW" else ()))
        again = decision["decision"] == "NARROW" and run["trial_round"] < LAST_ROUND
        status = "RUNNING" if again else "DONE"
        rank, open_leaks, sales_now = ctx.results["rank_leaks"], list(ctx.leaks.values()), ctx.book.sales_after
        with self._save(run) as db:
            passed = [e["data"] for e in store.events_after(db, run["run_id"], 0) if e["type"] == "time_passed"][-1]
            store.close_parts(db, run["run_id"], decision["drop"])
            store.update_run(db, run["run_id"], status=status)
            store.add_event(db, run["run_id"], "result", {
                "round": run["trial_round"], "headline": headline, "measured": measured, "status": status,
                "action": ctx.results["check_offer"]["plan"]["action"], "simulated": passed["simulated"]} | decision | said)
            if status == "DONE":
                past = [e["data"] for e in store.events_after(db, run["run_id"], 0) if e["type"] == "result"]
                extra = sum(p["measured"]["extra_profit"] for p in past)
                final = "KEEP" if extra > 0 else "STOP"
                lesson = {
                    "leak": rank["chosen"], "approach": rank["approach"], "decision": final, "extra_profit": extra,
                    "spent": sum(p["measured"]["spent"] for p in past), "rounds": len(past),
                    "simulated": any(p["simulated"] for p in past),
                    "text": words.lesson(rank["chosen"], rank["approach"], final, extra, decision["keep_labels"])}
                store.add_lesson(db, run, lesson)
                coming = playbook.choose(open_leaks, ctx.results["check_weather"], sales_now, [*ctx.lessons, lesson])
                store.add_event(db, run["run_id"], "report", lesson | {
                    "signal": measured["signal"], "next": coming["chosen"] and {
                        "name": LEAK_NAMES[coming["chosen"]], "same_leak": coming["chosen"] == rank["chosen"],
                        "approach": coming["approach"],
                        "size": next(x["size"] for x in rank["leaks"] if x["id"] == coming["chosen"])}})

    # The owner's decisions

    def _read_refusal(self, run: dict, text: str) -> tuple[dict, str]:
        if run["engine"] == "gemini":
            try:
                if found := refusal.clean(self._planner(run).read_refusal(text), text):
                    return found, "Gemini"
            except PlannerError:
                pass
        return refusal.clean(refusal.read(text), text), "Rules"

    def refuse(self, run_id: str, text: str) -> dict:
        with tx(write=False) as db:
            run = store.get_run(db, run_id)
        if run["status"] != "AWAITING_APPROVAL":
            raise Conflict("There is no offer waiting for a decision.")
        found, reader = self._read_refusal(run, text)
        if not found:
            raise NotUnderstood("I could not find a clear limit. Try: nothing above 15%, budget 40,000, no gift.")
        with tx() as db:
            run = store.lock_run(db, run_id)
            if run["status"] != "AWAITING_APPROVAL":
                raise Conflict("There is no offer waiting for a decision.")
            if run["phase"] > settings.max_refusals:
                raise Conflict("This run has reached its limit of revisions. Start a new run.")
            current = next(p for p in reversed(store.plans(db, run_id)) if p["state"] == "proposed")
            if current["plan"]["discount_pct"] == 0 and found.get("gift_allowed") is False:
                raise Conflict("This offer is only the gift. If you do not want it, leave it unapproved.")
            limits = run["limits"] | found
            if guardian.review(Plan(**current["plan"]), limits)["passed"] and not (
                    current["plan"]["gift"] and limits.get("gift_allowed") is False):
                raise Conflict("This offer already fits what you said.")
            store.set_plan_state(db, run_id, current["version"], "refused")
            store.update_run(db, run_id, status="PLANNING", phase=run["phase"] + 1, limits=json.dumps(limits))
            understood = [t for t in (
                f"at most {found['max_discount_pct']}% off" if "max_discount_pct" in found else None,
                f"budget {words.rs(found['budget'])}" if "budget" in found else None,
                "no gift" if "gift_allowed" in found else None) if t]
            data = {"words": text, "understood": understood, "read_by": reader, "status": "PLANNING",
                    "kept": ["The leak", "The target group", "The people held back"]}
            store.add_event(db, run_id, "refused", data)
            return data

    def own_offer(self, run_id: str, discount_pct: int, min_bill: int, gift: bool, propose: bool = False) -> dict:
        """The owner's own offer for the same people, checked by the same rules. It replaces the agent's only if it passes."""
        with tx(write=False) as db:
            run = store.get_run(db, run_id)
            results = run["carried"] | {s["tool"]: s["result"] for s in store.steps(db, run_id) if s["result"] is not None}
        if run["status"] != "AWAITING_APPROVAL":
            raise Conflict("There is no offer waiting for a decision.")
        usual = Context(run["business_id"], run["limits"], run["status"], results=results, cycle=run["cycle"]).target["typical_bill"]
        with tx() as db:
            run = store.lock_run(db, run_id)
            if run["status"] != "AWAITING_APPROVAL":
                raise Conflict("There is no offer waiting for a decision.")
            current = next(p for p in reversed(store.plans(db, run_id)) if p["state"] == "proposed")
            old, limits = Plan(**current["plan"]), run["limits"]
            if old.discount_pct == 0:
                raise Conflict("A discount already failed here, so this offer stays a gift.")
            cap = economics.cap_for_budget(old.customers, gift, limits)
            plan = replace(old, discount_pct=discount_pct, min_bill=min_bill, gift=gift, discount_cap=cap)
            review, summary = guardian.review(plan, limits), economics.summary(plan, limits)
            reasons = list(review["reasons"])
            if min_bill > max(usual, economics.standard_min_bill(usual)):
                reasons.append(f"Most customers could not use it. Their usual bill is {words.rs(usual)}.")
            if gift and limits.get("gift_allowed") is False:
                reasons.append("You said no gift.")
            out = {"passed": not reasons, "reasons": reasons, "summary": summary, "usual_bill": usual,
                   "checks": [c for c in review["checks"] if c["id"] != "unchanged"]}
            if not propose:
                return out
            if reasons:
                raise Conflict("Margin Guardian blocked this offer: " + " ".join(reasons))
            if plan == old:
                raise Conflict("This is already the offer on the table.")
            if current["version"] >= MAX_VERSIONS:
                raise Conflict("This run has reached its limit of offers. Start a new run.")
            store.set_plan_state(db, run_id, current["version"], "refused")
            version = store.add_plan(db, run_id, "proposed", asdict(plan), plan.fingerprint(), summary, review)
            headline, template, facts = words.offer(summary, results.get("check_discounts", {}).get("offer"))
            store.add_event(db, run_id, "offer", {
                "plan_version": version, "headline": headline, "summary": summary, "checks": review["checks"], "by_owner": True,
                "status": "AWAITING_APPROVAL", "explanation": words.fill(template, facts), "written_by": "Template"})
            return out | {"plan_version": version}

    def rehearse(self, run_id: str) -> dict:
        """What the current offer does in 1,000 possible fortnights. It reads only the owner's sales and changes nothing."""
        with tx(write=False) as db:
            run = store.get_run(db, run_id)
            results = run["carried"] | {s["tool"]: s["result"] for s in store.steps(db, run_id) if s["result"] is not None}
            plan = next((p for p in reversed(store.plans(db, run_id)) if p["state"] in ("proposed", "approved")), None)
        if plan is None:
            raise Conflict("There is no offer to rehearse yet.")
        ctx = Context(run["business_id"], run["limits"], run["status"], results=results, cycle=run["cycle"])
        leak = ctx.target["leak"]
        return futures.rehearse(run["business_id"], Plan(**plan["plan"]), ctx.book, leak["customers"], run["limits"],
                                leak.get("discount_pct", 0))

    def approve(self, run_id: str, version: int) -> dict:
        """Runs every check again inside the same transaction that saves the approval and creates the codes."""
        with tx(write=False) as db:
            run = store.get_run(db, run_id)
            results = {s["tool"]: s["result"] for s in store.steps(db, run_id) if s["result"] is not None}
        if run["status"] != "AWAITING_APPROVAL":
            raise Conflict("There is no offer waiting for approval.")
        people = Context(run["business_id"], run["limits"], run["status"], results=results,
                         cycle=run["cycle"]).target["people"]
        with tx() as db:
            run = store.lock_run(db, run_id)
            if run["status"] != "AWAITING_APPROVAL":
                raise Conflict("There is no offer waiting for approval.")
            saved = next((p for p in store.plans(db, run_id) if p["version"] == version), None)
            if saved is None or saved["state"] != "proposed":
                state = saved["state"] if saved else "unknown"
                raise Conflict(f"Offer version {version} is {state}. Only the current offer can be approved.")
            plan = Plan(**saved["plan"])
            review = guardian.review(plan, run["limits"], saved["fingerprint"])
            if not review["passed"]:
                raise Conflict("Margin Guardian blocked this offer: " + " ".join(review["reasons"]))
            if len(people) != plan.customers + plan.held_back:
                raise Conflict("The customer list has changed since this offer was checked. Start a new run.")
            store.add_trial(db, run_id, campaign.with_codes(people, plan.action))
            store.set_plan_state(db, run_id, version, "approved")
            store.update_run(db, run_id, status="RUNNING", measured_to=repo.last_day(db, run["business_id"]))
            data = {"status": "RUNNING", "plan_version": version, "offered": plan.customers, "held_back": plan.held_back,
                    "messages_sent": 0,
                    "text": f"{plan.customers} people get the offer and {plan.held_back} are held back to compare. "
                            "This stays inside the app. No customer was contacted."}
            store.add_event(db, run_id, "approved", data)
            return data
