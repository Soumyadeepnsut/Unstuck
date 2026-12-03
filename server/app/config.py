"""Settings from environment variables. Nothing here is logged."""

import os
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
# Laptop study mode: SQLite at <repo>/data/unstuck.db (gitignored). Set DATABASE_URL for Postgres.
DEFAULT_DB = "sqlite:///" + (REPO / "data" / "unstuck.db").as_posix()
DEFAULT_LAB = REPO / "apps" / "lab" / "dist"


def _csv(v: str) -> list[str]:
    return [x.strip() for x in v.split(",") if x.strip()]


@dataclass(frozen=True)
class Settings:
    database_url: str = field(default_factory=lambda: os.environ.get("DATABASE_URL") or DEFAULT_DB)
    admin_token: str = field(default_factory=lambda: os.environ.get("ADMIN_TOKEN", ""))
    cors_origins: list[str] = field(
        default_factory=lambda: _csv(os.environ.get("CORS_ORIGINS", "http://localhost:5173"))
    )
    # decoded (post-gzip) request body limit
    max_body_bytes: int = field(
        default_factory=lambda: int(os.environ.get("MAX_BODY_BYTES", str(2 * 1024 * 1024)))
    )
    # requests per second per process, per route group
    rate_per_s: float = field(default_factory=lambda: float(os.environ.get("RATE_PER_S", "50")))
    rate_burst: int = field(default_factory=lambda: int(os.environ.get("RATE_BURST", "200")))
    # built lab site served at / when the directory exists (same origin as /api: no CORS needed)
    lab_dist: str = field(default_factory=lambda: os.environ.get("LAB_DIST", str(DEFAULT_LAB)))


def normalise_db_url(url: str) -> str:
    """Render/Neon give postgres:// or postgresql://; use the psycopg 3 driver."""
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    return url
