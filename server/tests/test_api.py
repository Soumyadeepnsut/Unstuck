import gzip
import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def client() -> TestClient:
    s = Settings(
        database_url="sqlite://",
        admin_token="secret-token",
        cors_origins=["http://localhost:5173"],
        max_body_bytes=200_000,
        rate_per_s=1000,
        rate_burst=1000,
    )
    return TestClient(create_app(s, create_tables=True))


def new_participant(c: TestClient) -> str:
    r = c.post(
        "/lab/participants",
        json={
            "device_class": "phone",
            "pointer_type": "coarse",
            "viewport_w": 412,
            "viewport_h": 915,
            "assignment": {"order": ["T1", "T2"], "T1": "friction"},
        },
    )
    assert r.status_code == 201
    return r.json()["id"]


EVENTS = [
    {"t": 10.5, "k": "dn", "x": 100, "y": 200, "id": "pay", "pt": "c", "f": 7},
    {"t": 11, "k": "dis", "id": "pay"},
    {"t": 12, "k": "key", "c": "char", "id": "pin"},
    {"t": 13, "k": "mark", "n": "friction_on", "d": {"task": "T1"}},
]


def test_round_trip_and_export(client: TestClient) -> None:
    pid = new_participant(client)
    body = {"participant_id": pid, "task_id": "T1", "seq": 0, "events": EVENTS}
    assert client.post("/lab/events", json=body).status_code == 201
    # gzip body, as sent by unstuck/lab
    z = gzip.compress(json.dumps({**body, "seq": 1}).encode())
    r = client.post(
        "/lab/events",
        content=z,
        headers={"Content-Type": "application/json", "Content-Encoding": "gzip"},
    )
    assert r.status_code == 201
    # text/plain, as sent by sendBeacon
    r = client.post(
        "/lab/events",
        content=json.dumps({**body, "seq": 2}),
        headers={"Content-Type": "text/plain"},
    )
    assert r.status_code == 201
    lab = {"participant_id": pid, "task_id": "T1", "kind": "friction_on", "t_ms": 13}
    assert client.post("/lab/labels", json=lab).status_code == 201
    res = {
        "participant_id": pid,
        "task_id": "T1",
        "variant": "friction",
        "completed": True,
        "duration_ms": 42000,
        "seq_score": 3,
    }
    assert client.post("/lab/results", json=res).status_code == 201

    r = client.get("/admin/export", headers={"Authorization": "Bearer secret-token"})
    assert r.status_code == 200
    rows = [json.loads(line) for line in r.text.splitlines()]
    kinds = [x["type"] for x in rows]
    assert kinds == ["participant", "batch", "batch", "batch", "label", "result"]
    assert [x["seq"] for x in rows if x["type"] == "batch"] == [0, 1, 2]
    assert rows[1]["payload"] == EVENTS
    # nothing that identifies a person or a network address is stored or exported
    for x in rows:
        assert not {"ip", "ip_address", "email", "name", "user_agent"} & set(x)


def test_duplicate_batch_is_409(client: TestClient) -> None:
    pid = new_participant(client)
    body = {"participant_id": pid, "task_id": "T1", "seq": 0, "events": EVENTS}
    assert client.post("/lab/events", json=body).status_code == 201
    assert client.post("/lab/events", json=body).status_code == 409


@pytest.mark.parametrize(
    "event",
    [
        {"t": 1, "k": "key", "key": "a"},  # raw key
        {"t": 1, "k": "key", "c": "a"},  # not a category
        {"t": 1, "k": "inp", "value": "secret"},  # value smuggling
        {"t": 1, "k": "dn", "id": "x" * 65},
        {"k": "dn"},
    ],
)
def test_rejects_non_compact_events(client: TestClient, event: dict) -> None:
    pid = new_participant(client)
    body = {"participant_id": pid, "seq": 0, "events": [event]}
    assert client.post("/lab/events", json=body).status_code == 422


def test_unknown_participant_and_extra_fields(client: TestClient) -> None:
    body = {"participant_id": str(uuid.uuid4()), "seq": 0, "events": []}
    assert client.post("/lab/events", json=body).status_code == 404
    r = client.post(
        "/lab/participants",
        json={
            "device_class": "phone",
            "pointer_type": "coarse",
            "viewport_w": 400,
            "viewport_h": 800,
            "email": "someone@example.com",
        },
    )
    assert r.status_code == 422


def test_delete_participant_removes_everything(client: TestClient) -> None:
    pid = new_participant(client)
    client.post("/lab/events", json={"participant_id": pid, "seq": 0, "events": EVENTS})
    assert client.delete(f"/lab/participants/{pid}").status_code == 204
    assert client.delete(f"/lab/participants/{pid}").status_code == 404
    r = client.get("/admin/export", headers={"Authorization": "Bearer secret-token"})
    assert r.text == ""


def test_admin_export_requires_token(client: TestClient) -> None:
    assert client.get("/admin/export").status_code == 401
    assert client.get("/admin/export", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_admin_export_disabled_without_token() -> None:
    c = TestClient(create_app(Settings(database_url="sqlite://", admin_token=""), True))
    assert c.get("/admin/export", headers={"Authorization": "Bearer "}).status_code == 401


def test_body_limits(client: TestClient) -> None:
    pid = new_participant(client)
    big = [{"t": i, "k": "mv", "x": 1, "y": 1} for i in range(20_000)]
    body = json.dumps({"participant_id": pid, "seq": 0, "events": big})
    assert len(body) > 200_000
    assert client.post("/lab/events", content=body).status_code == 413
    # gzip bomb: small compressed, huge decoded
    bomb = gzip.compress(b"[" + b" " * 5_000_000 + b"]")
    r = client.post("/lab/events", content=bomb, headers={"Content-Encoding": "gzip"})
    assert r.status_code == 413
    r = client.post("/lab/events", content=b"not gzip", headers={"Content-Encoding": "gzip"})
    assert r.status_code == 400


def test_aggregate_counters(client: TestClient) -> None:
    inc = {"site": "demo", "step": "payment", "state": "blocked", "reason": "disabled_press"}
    for _ in range(3):
        assert client.post("/agg/increment", json=inc).status_code == 204
    client.post("/agg/increment", json={**inc, "state": "searching", "reason": "revisits"})
    rows = client.get("/agg/summary", params={"site": "demo"}).json()
    counts = {(r["state"], r["reason"]): r["count"] for r in rows}
    assert counts == {("blocked", "disabled_press"): 3, ("searching", "revisits"): 1}
    # no session ids or extra fields accepted
    assert client.post("/agg/increment", json={**inc, "session": "abc"}).status_code == 422
    assert client.post("/agg/increment", json={**inc, "state": "angry"}).status_code == 422


def test_rate_limit() -> None:
    s = Settings(database_url="sqlite://", rate_per_s=0.001, rate_burst=2)
    c = TestClient(create_app(s, create_tables=True))
    inc = {"site": "d", "step": "s", "state": "idle", "reason": "no_input"}
    codes = [c.post("/agg/increment", json=inc).status_code for _ in range(4)]
    assert codes == [204, 204, 429, 429]


def test_cors_allowlist(client: TestClient) -> None:
    ok = client.options(
        "/lab/events",
        headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"},
    )
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = client.options(
        "/lab/events",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in bad.headers


def test_counterbalancing_is_exact_every_four(client: TestClient) -> None:
    counts: dict[str, dict[str, int]] = {}
    for _ in range(8):
        r = client.post(
            "/lab/participants",
            json={"device_class": "desktop", "pointer_type": "fine", "viewport_w": 1280,
                  "viewport_h": 720, "assignment": {"order": ["T6", "T1"]}},
        )  # fmt: skip
        a = r.json()["assignment"]
        assert a["order"] == ["T6", "T1"]  # client order kept
        for t, v in a["versions"].items():
            counts.setdefault(t, {"friction": 0, "clean": 0})[v] += 1
    assert all(c == {"friction": 4, "clean": 4} for c in counts.values())
