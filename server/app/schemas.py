"""Request bodies. Strict: unknown fields are rejected, strings are bounded."""

import uuid
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Name = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_.:-]+$")]
TaskId = Annotated[str, Field(max_length=32, pattern=r"^[A-Za-z0-9_.:-]*$")]
State = Literal["blocked", "searching", "hesitating", "agitated", "idle"]

# Compact event fields the recorder may produce (docs/DESIGN.md §3). Anything else is rejected,
# so a misbehaving client cannot smuggle text or values into the study data.
EVENT_KEYS = {"t", "k", "x", "y", "id", "pt", "f", "c", "v", "w", "h", "n", "g", "sec", "d"}
KINDS = {
    "mv", "dn", "dis", "dead", "empty", "sc", "key", "fo", "inv", "vis", "out", "in", "rs", "zm",
    "step", "prog", "mark", "open", "opt", "pr",
}  # fmt: skip
KEY_CATS = {"char", "backspace", "delete", "enter", "tab", "nav"}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ParticipantIn(Strict):
    device_class: Literal["desktop", "tablet", "phone"]
    pointer_type: Literal["fine", "coarse", "mixed"]
    viewport_w: int = Field(ge=100, le=10000)
    viewport_h: int = Field(ge=100, le=10000)
    assignment: dict[str, Any] = Field(default_factory=dict)


class EventsIn(Strict):
    participant_id: uuid.UUID
    task_id: TaskId | None = None
    seq: int = Field(ge=0, le=1_000_000)
    events: list[dict[str, Any]] = Field(max_length=20_000)

    @field_validator("events")
    @classmethod
    def compact_only(cls, v: list[dict[str, Any]]) -> list[dict[str, Any]]:
        for e in v:
            extra = set(e) - EVENT_KEYS
            if extra:
                raise ValueError(f"unexpected event fields: {sorted(extra)}")
            if e.get("k") not in KINDS or not isinstance(e.get("t"), int | float):
                raise ValueError("event needs a known kind and a numeric time")
            if "c" in e and e["c"] not in KEY_CATS:
                raise ValueError("key events carry a category only")
            for s in ("id", "g", "sec", "n"):
                if s in e and (not isinstance(e[s], str) or len(e[s]) > 64):
                    raise ValueError(f"{s} must be a short string")
        return v


class LabelIn(Strict):
    participant_id: uuid.UUID
    task_id: TaskId
    kind: Name
    t_ms: float = Field(ge=0)
    value: dict[str, str | int | float | bool] = Field(default_factory=dict, max_length=16)


class ResultIn(Strict):
    participant_id: uuid.UUID
    task_id: TaskId
    variant: Literal["friction", "clean", "A", "B"]
    completed: bool
    duration_ms: int = Field(ge=0, le=3_600_000)
    seq_score: int | None = Field(default=None, ge=1, le=7)


class IncrementIn(Strict):
    site: Name
    step: Name
    state: State
    reason: Name


class SummaryRow(BaseModel):
    site: str
    step: str
    state: str
    reason: str
    day: date
    count: int
