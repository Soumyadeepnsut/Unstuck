"""Unstuck backend: study (lab) data and aggregate counters.

Privacy: run uvicorn with ``--no-access-log``. The app never reads, stores or logs client IP
addresses; rate limits are per process and per route group, not per client.
"""

import hmac
import json
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import Settings
from .db import (
    AggCount,
    Base,
    EventBatch,
    Label,
    Participant,
    TaskResult,
    make_engine,
    make_sessionmaker,
)
from .limits import BodyMiddleware, TokenBucket
from .schemas import EventsIn, IncrementIn, LabelIn, ParticipantIn, ResultIn, SummaryRow

# Counterbalancing: each pattern lists the tasks shown in their friction version; the rest are
# clean. Patterns come in complementary pairs, and participants are assigned in rotation, so after
# every 4 participants each task has appeared exactly twice in each version.
TASKS = ["T1", "T2", "T3", "T4", "T5", "T6"]
PATTERNS = [
    {"T1", "T3", "T5"},
    {"T2", "T4", "T6"},
    {"T1", "T4", "T6"},
    {"T2", "T3", "T5"},
]


def versions_for(index: int) -> dict[str, str]:
    friction = PATTERNS[index % len(PATTERNS)]
    return {t: "friction" if t in friction else "clean" for t in TASKS}


def create_app(settings: Settings | None = None, create_tables: bool = False) -> FastAPI:
    s = settings or Settings()
    engine = make_engine(s.database_url)
    if create_tables:
        Base.metadata.create_all(engine)
    Sessions = make_sessionmaker(engine)

    app = FastAPI(title="Unstuck API", version="0.1.0", docs_url=None, redoc_url=None)
    app.add_middleware(BodyMiddleware, max_bytes=s.max_body_bytes)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", "Content-Encoding", "Authorization"],
        max_age=600,
    )
    buckets = {g: TokenBucket(s.rate_per_s, s.rate_burst) for g in ("lab", "agg", "admin")}

    def limit(group: str):
        def dep() -> None:
            if not buckets[group].take():
                raise HTTPException(429, "rate limited")

        return Depends(dep)

    api = APIRouter()

    def db() -> Iterator[Session]:
        with Sessions() as session:
            yield session

    async def body(request: Request, model):
        """Parse JSON from application/json or text/plain (sendBeacon) bodies."""
        try:
            return model.model_validate(json.loads(await request.body()))
        except (ValueError, ValidationError) as e:
            detail = (
                json.loads(e.json(include_url=False))
                if isinstance(e, ValidationError)
                else "bad json"
            )
            raise HTTPException(422, detail) from None

    def participant(session: Session, pid: uuid.UUID) -> Participant:
        p = session.get(Participant, pid)
        if not p:
            raise HTTPException(404, "unknown participant")
        return p

    @api.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    # ---------------- lab ----------------

    @api.post("/lab/participants", status_code=201, dependencies=[limit("lab")])
    async def create_participant(request: Request, session: Session = Depends(db)):
        data = await body(request, ParticipantIn)
        p = Participant(**data.model_dump())
        if "versions" not in p.assignment:
            n = session.scalar(select(func.count()).select_from(Participant)) or 0
            p.assignment = {
                **p.assignment,
                "pattern": n % len(PATTERNS),
                "versions": versions_for(n),
            }
        session.add(p)
        session.commit()
        return {"id": str(p.id), "assignment": p.assignment}

    @api.post("/lab/events", status_code=201, dependencies=[limit("lab")])
    async def add_events(request: Request, session: Session = Depends(db)):
        data = await body(request, EventsIn)
        participant(session, data.participant_id)
        session.add(
            EventBatch(
                participant_id=data.participant_id,
                task_id=data.task_id or "",
                seq=data.seq,
                payload=data.events,
            )
        )
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            raise HTTPException(409, "duplicate batch") from None
        return {"stored": len(data.events)}

    @api.post("/lab/labels", status_code=201, dependencies=[limit("lab")])
    async def add_label(request: Request, session: Session = Depends(db)):
        data = await body(request, LabelIn)
        participant(session, data.participant_id)
        session.add(Label(**data.model_dump()))
        session.commit()
        return {"ok": True}

    @api.post("/lab/results", status_code=201, dependencies=[limit("lab")])
    async def add_result(request: Request, session: Session = Depends(db)):
        data = await body(request, ResultIn)
        participant(session, data.participant_id)
        session.merge(TaskResult(**data.model_dump()))
        session.commit()
        return {"ok": True}

    @api.delete("/lab/participants/{pid}", status_code=204, dependencies=[limit("lab")])
    def delete_participant(pid: uuid.UUID, session: Session = Depends(db)) -> Response:
        for t in (EventBatch, Label, TaskResult):
            session.execute(delete(t).where(t.participant_id == pid))
        n = session.execute(delete(Participant).where(Participant.id == pid)).rowcount
        session.commit()
        if not n:
            raise HTTPException(404, "unknown participant")
        return Response(status_code=204)

    # ---------------- aggregate ----------------

    @api.post("/agg/increment", status_code=204, dependencies=[limit("agg")])
    async def increment(request: Request, session: Session = Depends(db)) -> Response:
        data = await body(request, IncrementIn)
        key = dict(data.model_dump(), day=datetime.now(UTC).date())
        row = session.get(AggCount, key)
        if row:
            row.count += 1
        else:
            session.add(AggCount(**key, count=1))
        try:
            session.commit()
        except IntegrityError:  # concurrent first insert
            session.rollback()
            session.get(AggCount, key).count += 1  # type: ignore[union-attr]
            session.commit()
        return Response(status_code=204)

    @api.get("/agg/summary", dependencies=[limit("agg")])
    def summary(
        site: str = Query(min_length=1, max_length=64),
        from_: date | None = Query(default=None, alias="from"),
        to: date | None = None,
        session: Session = Depends(db),
    ) -> list[SummaryRow]:
        q = select(AggCount).where(AggCount.site == site)
        if from_:
            q = q.where(AggCount.day >= from_)
        if to:
            q = q.where(AggCount.day <= to)
        rows = session.scalars(q.order_by(AggCount.day, AggCount.step)).all()
        return [SummaryRow.model_validate(r, from_attributes=True) for r in rows]

    # ---------------- admin ----------------

    def admin(authorization: str = Header(default="")) -> None:
        token = s.admin_token
        given = authorization.removeprefix("Bearer ").strip()
        if not token or not hmac.compare_digest(given.encode(), token.encode()):
            raise HTTPException(401, "admin token required")

    @api.get("/admin/export", dependencies=[limit("admin"), Depends(admin)])
    def export(session: Session = Depends(db)) -> StreamingResponse:
        def lines() -> Iterator[str]:
            def row(kind: str, obj, fields: list[str]) -> str:
                d = {f: getattr(obj, f) for f in fields}
                return json.dumps({"type": kind, **d}, default=str) + "\n"

            for p in session.scalars(select(Participant).order_by(Participant.created_at)):
                yield row(
                    "participant",
                    p,
                    ["id", "created_at", "device_class", "pointer_type", "viewport_w",
                     "viewport_h", "assignment"],
                )  # fmt: skip
            for b in session.scalars(
                select(EventBatch).order_by(
                    EventBatch.participant_id, EventBatch.task_id, EventBatch.seq
                )
            ):
                yield row(
                    "batch", b, ["participant_id", "task_id", "seq", "received_at", "payload"]
                )
            for lab in session.scalars(select(Label).order_by(Label.participant_id, Label.t_ms)):
                yield row("label", lab, ["participant_id", "task_id", "kind", "t_ms", "value"])
            for r in session.scalars(select(TaskResult)):
                yield row(
                    "result",
                    r,
                    [
                        "participant_id",
                        "task_id",
                        "variant",
                        "completed",
                        "duration_ms",
                        "seq_score",
                    ],
                )

        return StreamingResponse(lines(), media_type="application/x-ndjson")

    # API under /api (same-origin study mode) and at the root (hosted mode, render.yaml)
    app.include_router(api, prefix="/api")
    app.include_router(api)
    lab = Path(s.lab_dist)
    if (lab / "index.html").is_file():
        app.mount("/", StaticFiles(directory=lab, html=True), name="lab")
    return app


app = create_app()
