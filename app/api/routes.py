"""HTTP endpoints. They validate and delegate; the rules live in the runner and domain layers."""

import hashlib
import json
import uuid
from datetime import datetime
from typing import Literal

import anyio
from anyio import to_thread
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse

from app import schemas
from app.agent import advisor, campaign, head_office, khata, messages, report, store
from app.agent.bazaar import Bazaar, checklist, load as load_bazaar
from app.agent.planners import PlannerError
from app.agent.questions import answer
from app.agent.runner import WORKING, Runner, TooMany
from app.config import settings
from app.data import books, chains, importer, repository as repo
from app.data.db import is_postgres, tx
from app.domain import network, time_machine
from app.domain.overview import week_of
from app.domain.segments import frozen

router = APIRouter(prefix="/api")
runner = Runner()


def _visitor(request: Request) -> str:
    """A short hash of the caller's address, used only for the hourly limit."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
    address = forwarded or (request.client.host if request.client else "unknown")
    return hashlib.sha256(address.encode()).hexdigest()[:12]


def _run_or_404(run_id: str) -> dict:
    with tx(write=False) as db:
        run = store.get_run(db, run_id)
    if run is None:
        raise HTTPException(404, "Run not found. Start a new one.")
    return run


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "businesses": len(repo.samples()),
            "database": "postgresql" if is_postgres() else "sqlite",
            "gemini": "configured" if runner.gemini_on else "off, using rule-based planner"}


# Businesses

def _overview(b: dict) -> dict:
    """What the owner can see before the agent starts. It never hints at the leak."""
    book = books.get(b["business_id"], repo.limits(b["business_id"]))
    weeks = {w: 0 for w in book.weeks}
    for s in book.sales:
        weeks[week_of(s["date"])] += s["amount"]
    return {
        "business_id": b["business_id"], "title": b["title"], "is_sample": bool(b["is_sample"]),
        "company": (chains.find(b["business_id"]) or [None])[0],
        "sales_before": book.sales_before, "sales_now": book.sales_after,
        "change_pct": round(100 * (book.sales_after - book.sales_before) / book.sales_before, 1),
        "weeks": [{"start": str(w), "sales": total} for w, total in weeks.items()], "limits": book.limits,
        "sales_to": str(book.sales[-1]["date"]),
    }


@router.get("/businesses")
def businesses() -> list[dict]:
    """The sample businesses. Uploaded ones are private to whoever holds their link."""
    return [_overview(b) for b in repo.samples()]


@router.get("/businesses/{business_id}")
def get_business(business_id: str) -> dict:
    chains.ensure(business_id)
    found = repo.get_business(business_id)
    if found is None:
        raise HTTPException(404, "Business not found. Uploads are deleted after 7 days.")
    return _overview(found)


@router.get("/businesses/{business_id}/lost")
def lost_customers(business_id: str) -> list[dict]:
    """The people behind the lost-customer leak. The page asks for them once the agent has found the leak."""
    chains.ensure(business_id)
    if repo.get_business(business_id) is None:
        raise HTTPException(404, "Business not found. Uploads are deleted after 7 days.")
    book = books.get(business_id, repo.limits(business_id))
    return frozen(book, book.customers())


@router.get("/businesses/{business_id}/time-machine")
def look_back(business_id: str, leak: Literal["lost_customers", "discounts", "quiet_day"]) -> dict:
    """When the agent would have caught this leak, seeing only the sales up to each past week."""
    chains.ensure(business_id)
    if repo.get_business(business_id) is None:
        raise HTTPException(404, "Business not found. Uploads are deleted after 7 days.")
    return time_machine.replay(books.get(business_id, repo.limits(business_id)), leak)


@router.post("/khata")
def read_khata(body: schemas.Khata, request: Request) -> dict:
    """Sales rows from a photo of a paper register, for the owner to check. The photo is not stored."""
    gemini = runner.for_question(_visitor(request))
    if gemini is None:
        raise HTTPException(503, "Reading a photo needs Gemini, and it is off right now. You can type the sales or use a CSV file.")
    try:
        return khata.read(body.image, gemini, datetime.now(campaign.PAKISTAN).date())
    except khata.BadPhoto as error:
        raise HTTPException(422, str(error)) from None
    except PlannerError:
        raise HTTPException(503, "Gemini could not read the photo just now. Please try again.") from None


@router.post("/businesses", status_code=201)
def add_business(body: schemas.NewBusiness) -> dict:
    if len(body.csv.encode()) > settings.max_csv_bytes:
        raise HTTPException(413, "The file is larger than 2 MB.")
    try:
        rows, weather = importer.parse(body.csv)
    except importer.BadFile as error:
        raise HTTPException(422, {"message": "The file needs fixing", "problems": error.problems}) from None
    with tx() as db:
        if importer.uploads_today(db) >= settings.uploads_per_day:
            raise TooMany("Today's upload limit has been reached. Please try again tomorrow.")
        importer.delete_expired(db)
        business_id = importer.save(db, body.name, body.model_dump(exclude={"name", "csv"}), rows, weather)
    return get_business(business_id)


@router.post("/businesses/{business_id}/sales")
def add_sales(business_id: str, body: schemas.NewSales) -> dict:
    """Newer sales for an uploaded business. A live offer can then be judged on them instead of a simulation."""
    if len(body.csv.encode()) > settings.max_csv_bytes:
        raise HTTPException(413, "The file is larger than 2 MB.")
    found = repo.get_business(business_id)
    if found is None:
        raise HTTPException(404, "Business not found. Uploads are deleted after 7 days.")
    if found["is_sample"]:
        raise HTTPException(409, "The mock businesses cannot be changed. Upload your own file first.")
    try:
        rows, weather = importer.parse(body.csv, least_weeks=1)
        with tx() as db:
            db.one("SELECT business_id FROM businesses WHERE business_id = ?" + db.for_update, business_id)
            return importer.append(db, business_id, rows, weather)
    except importer.BadFile as error:
        raise HTTPException(422, {"message": "The file needs fixing", "problems": error.problems}) from None


@router.get("/example.csv", response_class=PlainTextResponse)
def example_file() -> PlainTextResponse:
    return PlainTextResponse(importer.export_csv("clothing"), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="example_sales.csv"'})


# Companies with many branches

def _company(chain_id: str) -> dict:
    if chain_id not in chains.CHAINS:
        raise HTTPException(404, "Company not found")
    title, kind = chains.CHAINS[chain_id][:2]
    total = network.totals(chains.facts()[chain_id])
    weeks = [sum(b["weeks"][w] for b in chains.facts()[chain_id]) for w in range(8)]
    return {"company_id": chain_id, "title": title, "kind": kind, "weeks": weeks} | total


@router.get("/companies")
def companies() -> list[dict]:
    """Invented national companies, to try the agent on."""
    return [_company(c) for c in chains.CHAINS]


@router.get("/companies/{chain_id}")
def company(chain_id: str) -> dict:
    """Every branch on the map. It shows sales only and never hints at a leak."""
    out = _company(chain_id)
    return out | {"map": [{"branch_id": b["branch_id"], "city": b["city"], "area": b["area"],
                           "at": chains.CITIES[b["city"]], "sales": b["sales_after"], "change_pct": network.change_pct(b)}
                          for b in chains.facts()[chain_id]]}


@router.post("/companies/{chain_id}/step")
def office_step(chain_id: str, body: schemas.OfficeStep) -> dict:
    """One more step of the agent at head office, given the steps already done, or its verdict."""
    _company(chain_id)
    return head_office.next_step(chain_id, body.done, runner.for_head_office())


@router.get("/companies/{chain_id}/after/{branch_id}")
def try_next(chain_id: str, branch_id: str) -> dict:
    """Branches with the same leak, where a working offer can be tested next. It is never copied without a test."""
    if (chains.find(branch_id) or [None])[0] != chain_id:
        raise HTTPException(404, "Branch not found")
    return network.try_next(chains.facts()[chain_id], branch_id)


# Runs

@router.post("/runs", status_code=201)
def start_run(body: schemas.StartRun, request: Request) -> dict:
    chains.ensure(body.business_id)
    if repo.get_business(body.business_id) is None:
        raise HTTPException(404, "Business not found")
    return get_run(runner.start(body.business_id, body.suspect, _visitor(request)))


@router.get("/runs/{run_id}")
def get_run(run_id: str) -> dict:
    run = _run_or_404(run_id)
    with tx(write=False) as db:
        events = store.events_after(db, run_id, 0)
        lessons = store.lessons(db, run["journey_id"])
        plans = [{"version": p["version"], "state": p["state"], "summary": p["summary"], "review": p["review"]}
                 for p in store.plans(db, run_id)]
    public = {k: run[k] for k in ("run_id", "journey_id", "cycle", "business_id", "suspect", "status", "trial_round", "limits", "engine")}
    return public | {"plans": plans, "events": events, "journey": _journey(lessons)}


def _journey(lessons: list[dict]) -> dict:
    """What the whole journey has really added so far. Failed offers count against it."""
    return {"extra_profit": sum(x["extra_profit"] for x in lessons), "spent": sum(x["spent"] for x in lessons),
            "weeks": sum(x["rounds"] for x in lessons) * 2, "simulated": any(x["simulated"] for x in lessons),
            "stops": [{k: x[k] for k in ("cycle", "leak", "approach", "decision", "extra_profit", "text")} for x in lessons]}


@router.post("/runs/{run_id}/continue", status_code=201)
def keep_going(run_id: str, request: Request) -> dict:
    """Moves on to the next leak, or tries the same one a different way, using what earlier offers taught."""
    _run_or_404(run_id)
    return get_run(runner.keep_going(run_id, _visitor(request)))


@router.get("/runs/{run_id}/stream")
async def stream(run_id: str, request: Request, after: int = 0) -> StreamingResponse:
    """Server-sent events. Replays saved events after `after`, then continues unfinished work.

    The agent works inside this request because Cloud Run may pause the CPU between requests.
    If another server is already working on the run, this one follows along, and takes over
    if that server disappears.
    """
    await to_thread.run_sync(_run_or_404, run_id)
    last_id = request.headers.get("last-event-id", "")
    start = max(after, int(last_id) if last_id.isdecimal() else 0)
    me = uuid.uuid4().hex

    def saved(position: int) -> tuple[str, list[dict]]:
        with tx(write=False) as db:
            status = store.get_run(db, run_id)["status"]  # read first, so no late event can be missed
            return status, store.events_after(db, run_id, position)

    def work() -> bool:
        with tx() as db:
            if not store.take_lease(db, run_id, me):
                return False
        try:
            runner.advance(run_id, me)
        except store.LostLease:
            return False
        return True

    def release() -> None:
        with tx() as db:
            store.drop_lease(db, run_id, me)

    async def events():
        position = start
        try:
            while True:
                status, batch = await to_thread.run_sync(saved, position)
                for e in batch:
                    position = e["seq"]
                    yield f"id: {e['seq']}\nevent: {e['type']}\ndata: {json.dumps(e['data'])}\n\n"
                if status not in WORKING:
                    yield f"event: done\ndata: {json.dumps({'status': status})}\n\n"
                    return
                if not await to_thread.run_sync(work):
                    yield ": waiting\n\n"
                    await anyio.sleep(0.5)
        finally:
            with anyio.CancelScope(shield=True):
                await to_thread.run_sync(release)

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/runs/{run_id}/refuse")
def refuse(run_id: str, body: schemas.Refuse) -> dict:
    _run_or_404(run_id)
    """The owner's own words, in English or Roman Urdu. The agent replans when the stream is opened again."""
    return runner.refuse(run_id, body.text)


@router.post("/runs/{run_id}/try")
def try_own_offer(run_id: str, body: schemas.OwnOffer) -> dict:
    """The owner's own offer against every rule. Nothing is saved."""
    _run_or_404(run_id)
    return runner.own_offer(run_id, body.discount_pct, body.min_bill, body.gift)


@router.post("/runs/{run_id}/own")
def propose_own_offer(run_id: str, body: schemas.OwnOffer) -> dict:
    """Puts the owner's own offer on the table in place of the agent's. It still needs his approval."""
    _run_or_404(run_id)
    return runner.own_offer(run_id, body.discount_pct, body.min_bill, body.gift, propose=True)


@router.get("/runs/{run_id}/futures")
def rehearse(run_id: str) -> dict:
    """The offer on the table in 1,000 possible fortnights. A rehearsal, not a forecast."""
    _run_or_404(run_id)
    return runner.rehearse(run_id)


@router.post("/runs/{run_id}/approve")
def approve(run_id: str, body: schemas.Approve) -> dict:
    _run_or_404(run_id)
    return runner.approve(run_id, body.plan_version)


@router.post("/runs/{run_id}/ask")
def ask(run_id: str, body: schemas.Ask) -> dict:
    _run_or_404(run_id)
    with tx(write=False) as db:
        run = store.get_run(db, run_id)
        results = run["carried"] | {s["tool"]: s["result"] for s in store.steps(db, run_id) if s["result"] is not None}
        plans = store.plans(db, run_id)
    current = next((p["summary"] for p in reversed(plans) if p["state"] in ("proposed", "approved")), None)
    return answer(body.question, results, current)


@router.post("/advice")
def advice(body: schemas.Advice, request: Request) -> dict:
    """Any question about a business or a company, in English or Roman Urdu, with the evidence behind the answer."""
    if body.scope == "company":
        _company(body.id)
    else:
        chains.ensure(body.id)
        if repo.get_business(body.id) is None:
            raise HTTPException(404, "Business not found. Uploads are deleted after 7 days.")
    return advisor.advise(body.scope, body.id, body.question, runner.for_question(_visitor(request)))


@router.get("/runs/{run_id}/evidence")
def evidence(run_id: str) -> JSONResponse:
    """Everything the agent did and why. Each entry seals the one before it, so later changes can be seen."""
    _run_or_404(run_id)
    return JSONResponse(report.build(run_id), headers={"Content-Disposition": 'attachment; filename="ustad_ji_evidence.json"'})


# The live offer

@router.post("/runs/{run_id}/next")
def next_two_weeks(run_id: str) -> dict:
    """Judges the offer on newer real sales, or simulates two weeks if there are none. Open the stream again to watch the agent judge its own offer."""
    _run_or_404(run_id)
    return campaign.two_weeks_pass(run_id)


@router.get("/runs/{run_id}/campaign")
def get_campaign(run_id: str) -> dict:
    _run_or_404(run_id)
    return campaign.view(run_id)


@router.post("/runs/{run_id}/redeem")
def redeem(run_id: str, body: schemas.Redeem) -> dict:
    """The cashier's check. A code works once, on a bill that is large enough and on the right day."""
    _run_or_404(run_id)
    return campaign.redeem(run_id, body.code, body.bill)


@router.get("/runs/{run_id}/message")
def message(run_id: str, request: Request, language: Literal["roman", "english"] = "roman") -> dict:
    """A message to copy to customers. Nothing is sent."""
    _run_or_404(run_id)
    return messages.draft(run_id, language, runner.for_question(_visitor(request)))


@router.get("/runs/{run_id}/offer-list.csv", response_class=PlainTextResponse)
def offer_list(run_id: str) -> PlainTextResponse:
    _run_or_404(run_id)
    return PlainTextResponse(messages.offer_list(run_id), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="offer_list.csv"'})


@router.post("/runs/{run_id}/stop")
def stop(run_id: str) -> dict:
    _run_or_404(run_id)
    return campaign.stop(run_id)


# One campaign for several shops that share a budget

def _bazaar(state: dict) -> dict:
    public = {k: state[k] for k in ("bazaar_id", "status", "engine", "budget", "round", "events")}
    shops = [{"shop": s, "title": x["title"], "limits": x["limits"], "approved": x["approved"] is not None}
             for s, x in state["shops"].items()]
    return public | {"shops": shops, "checklist": checklist(state)}


def _try(action, *args) -> dict:
    try:
        return _bazaar(action(*args))
    except LookupError:
        raise HTTPException(404, "Campaign not found. Start a new one.") from None


@router.post("/bazaars", status_code=201)
def start_bazaar(body: schemas.StartBazaar, request: Request) -> dict:
    try:
        bazaar_id = Bazaar(runner).start(body.shops, body.budget, _visitor(request))
    except LookupError:
        raise HTTPException(404, "Business not found") from None
    return _bazaar(load_bazaar(bazaar_id)[0])


@router.get("/bazaars/{bazaar_id}")
def get_bazaar(bazaar_id: str) -> dict:
    return _try(lambda: load_bazaar(bazaar_id)[0])


@router.post("/bazaars/{bazaar_id}/step")
def step_bazaar(bazaar_id: str) -> dict:
    """The agent does one piece of work. Call it until the status is no longer EXAMINING or PLANNING."""
    return _try(Bazaar(runner).step, bazaar_id)


@router.post("/bazaars/{bazaar_id}/change")
def change_bazaar(bazaar_id: str, body: schemas.Refuse) -> dict:
    """A shop's refusal or a new shared budget, in English or Roman Urdu."""
    return _try(Bazaar(runner).change, bazaar_id, body.text)


@router.post("/bazaars/{bazaar_id}/approve")
def approve_shop(bazaar_id: str, body: schemas.ApproveShop) -> dict:
    """One shop approves its own part. The campaign starts only when every shop has."""
    return _try(Bazaar(runner).approve, bazaar_id, body.shop, body.fingerprint)


@router.post("/bazaars/{bazaar_id}/next")
def measure_bazaar(bazaar_id: str) -> dict:
    return _try(Bazaar(runner).two_weeks, bazaar_id)
