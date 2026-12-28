"""Ustad Ji. Run locally: uvicorn app.main:app --reload"""

import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.agent.campaign import Refused
from app.agent.head_office import Unknown
from app.agent.runner import Conflict, NotUnderstood, TooMany
from app.api.routes import router
from app.config import ROOT, settings
from app.data import db, samples

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
log = logging.getLogger("izafa.app")


def prepare() -> None:
    """Create tables and sample businesses if needed, then refuse to start if any sample number has drifted."""
    with db.tx() as connection:
        connection.lock_startup()
        db.create_schema(connection)
        samples.add_missing(connection)
    samples.check()


@asynccontextmanager
async def lifespan(_: FastAPI):
    prepare()
    yield
    db.close()


app = FastAPI(title="Ustad Ji", description="Nothing is ever sent to customers.",
              version="3.0.0", lifespan=lifespan)


@app.middleware("http")
async def refuse_huge_bodies(request: Request, call_next):
    size = request.headers.get("content-length", "0")
    if not size.isdecimal() or int(size) > settings.max_csv_bytes * 2:
        return JSONResponse({"detail": "The request is too large."}, 413)
    return await call_next(request)


@app.middleware("http")
async def trace(request: Request, call_next):
    """A number for every request, how long it took, and the usual browser protections."""
    began, number = time.perf_counter(), uuid.uuid4().hex[:12]
    try:
        response = await call_next(request)
    except Exception:
        log.exception("request=%s path=%s failed", number, request.url.path)
        response = JSONResponse({"detail": f"Something went wrong on our side. Please try again. Reference: {number}"}, 500)
    ms = round(1000 * (time.perf_counter() - began))
    response.headers.update({"X-Request-Id": number, "Server-Timing": f"app;dur={ms}", "X-Content-Type-Options": "nosniff",
                             "Referrer-Policy": "same-origin", "Permissions-Policy": "camera=(), microphone=(self), geolocation=()"})
    if ms > 3000 and not request.url.path.endswith("/stream"):
        log.warning("slow request=%s path=%s ms=%s", number, request.url.path, ms)
    return response


def _problem(status: int):
    async def handler(_: Request, error: Exception) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status)
    return handler


app.add_exception_handler(Conflict, _problem(409))
app.add_exception_handler(Refused, _problem(409))
app.add_exception_handler(NotUnderstood, _problem(422))
app.add_exception_handler(Unknown, _problem(422))
app.add_exception_handler(TooMany, _problem(429))
app.include_router(router)
app.mount("/", StaticFiles(directory=ROOT / "static", html=True), name="static")
