"""Unstuck backend.

Privacy: run uvicorn with ``--no-access-log``; the app never reads or stores client IP addresses.
"""

from fastapi import FastAPI

app = FastAPI(title="Unstuck API", version="0.0.0")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
