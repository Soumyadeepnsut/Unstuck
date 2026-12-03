# Unstuck server

FastAPI backend for the study (lab) data and aggregate counters. Phase 0 has only `/health`;
the lab and aggregate endpoints, Postgres (Neon) and Alembic migrations arrive in Phase 2.

```sh
python3.11 -m venv .venv && . .venv/bin/activate   # Windows: py -3.11 -m venv .venv; .venv\Scripts\activate
pip install -e ".[dev]"
ruff check . && pytest
uvicorn app.main:app --reload --no-access-log
```

The access log is switched off so client IP addresses are never logged.
