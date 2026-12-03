import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from app.backup import backup
from app.config import Settings
from app.main import create_app


def test_sqlite_file_uses_wal_and_api_prefix(tmp_path: Path) -> None:
    db = tmp_path / "sub" / "unstuck.db"
    lab = tmp_path / "lab"
    lab.mkdir()
    (lab / "index.html").write_text("<!doctype html><title>Basket study</title>")
    s = Settings(database_url=f"sqlite:///{db.as_posix()}", admin_token="t", lab_dist=str(lab))
    c = TestClient(create_app(s, create_tables=True))
    assert c.get("/api/health").json() == {"status": "ok"}
    assert c.get("/health").json() == {"status": "ok"}  # hosted mode paths still work
    assert "Basket study" in c.get("/").text  # lab served from the same origin
    r = c.post(
        "/api/lab/participants",
        json={
            "device_class": "phone",
            "pointer_type": "coarse",
            "viewport_w": 400,
            "viewport_h": 800,
        },
    )
    assert r.status_code == 201
    mode = sqlite3.connect(db).execute("PRAGMA journal_mode").fetchone()[0]
    assert mode == "wal"
    dest = backup(db, tmp_path / "backups")
    rows = sqlite3.connect(dest).execute("select count(*) from participants").fetchone()[0]
    assert rows == 1


def test_default_database_is_repo_data_sqlite(monkeypatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    url = Settings().database_url
    assert url.startswith("sqlite:///") and url.endswith("data/unstuck.db")
