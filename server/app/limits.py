"""Per-process rate limiting and body handling. Never keyed by, or logging, client IPs."""

import gzip
import time
import zlib

from starlette.types import ASGIApp, Message, Receive, Scope, Send


class TokenBucket:
    def __init__(self, rate: float, burst: int) -> None:
        self.rate, self.burst = rate, burst
        self.tokens = float(burst)
        self.at = time.monotonic()

    def take(self) -> bool:
        t = time.monotonic()
        self.tokens = min(self.burst, self.tokens + (t - self.at) * self.rate)
        self.at = t
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True


class BodyMiddleware:
    """Enforces a raw and decoded size limit and transparently gunzips request bodies.

    Raw ASGI middleware so it can stop reading as soon as a limit is exceeded.
    """

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app, self.max = app, max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        chunks: list[bytes] = []
        size = 0
        more = True
        while more:
            msg = await receive()
            body = msg.get("body", b"")
            size += len(body)
            if size > self.max:
                return await _reply(send, 413, b'{"detail":"body too large"}')
            chunks.append(body)
            more = msg.get("more_body", False)
        data = b"".join(chunks)
        if headers.get(b"content-encoding", b"").lower() == b"gzip":
            try:
                d = zlib.decompressobj(16 + zlib.MAX_WBITS)
                data = d.decompress(data, self.max + 1)
                if len(data) > self.max or d.unconsumed_tail:
                    return await _reply(send, 413, b'{"detail":"body too large"}')
            except (zlib.error, gzip.BadGzipFile):
                return await _reply(send, 400, b'{"detail":"bad gzip body"}')
            scope = dict(scope)
            scope["headers"] = [
                (k, v)
                for k, v in scope["headers"]
                if k not in (b"content-encoding", b"content-length")
            ] + [(b"content-length", str(len(data)).encode())]
        sent = False

        async def replay() -> Message:
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": data, "more_body": False}

        await self.app(scope, replay, send)


async def _reply(send: Send, status: int, body: bytes) -> None:
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [(b"content-type", b"application/json")],
        }
    )
    await send({"type": "http.response.body", "body": body})
