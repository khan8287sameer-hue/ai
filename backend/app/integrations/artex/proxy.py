"""Same-origin reverse proxy for the vendored ARTEX web UI + API.

Why a proxy instead of an iframe to :8787 or ARTEX_FRAME_ANCESTORS:
ARTEX serves its embedded SPA with `frame-ancestors 'self'` and its JS calls
same-origin `/api/...`. Serving ARTEX through the elevyn backend origin
(:8000) makes it a first-class part of elevyn.log:

- UI HTML/assets: proxied verbatim (absolute `/_next/...` paths work because
  the backend catch-all forwards them upstream).
- API/SSE calls: ARTEX JS bundles contain the literal `/api` prefix; proxied
  JavaScript responses rewrite `/api` -> `/artex-api`, and
  `/artex-api/{path}` is streamed to `{base}/api/{path}` unbuffered (SSE-safe).
- Framing: only proxied responses have `X-Frame-Options` /
  `Content-Security-Policy: frame-ancestors` removed so elevyn can embed the
  console. ARTEX standalone on :8787 keeps its original headers untouched.
- elevyn's own `/api/*` routes are never proxied: the catch-all only handles
  non-API paths, and `/artex-api/*` is matched before it.

When ARTEX is unreachable the proxy returns an honest 502 JSON payload.
"""

from __future__ import annotations

from typing import AsyncIterator, Optional

import httpx
from fastapi import Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

from app.integrations.artex.config import get_artex_config

_PROXY_STRIP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "x-frame-options",
    "content-security-policy",
    # CORP: same-origin / COOP on ARTEX responses would make browsers refuse to
    # render the proxied console inside elevyn's iframe (the frontend runs on
    # http://localhost:3000 while the proxy is http://127.0.0.1:8000).
    "cross-origin-resource-policy",
    "cross-origin-opener-policy",
    "cross-origin-embedder-policy",
    "content-length",
    # httpx transparently decodes gzip/br; forwarding the encoding header
    # would make browsers double-decompress. Recompressed by the server
    # layer automatically when beneficial.
    "content-encoding",
}

_JS_REWRITES: tuple[tuple[bytes, bytes], ...] = (
    (b'`/api', b'`/artex-api'),
    (b'"/api/', b'"/artex-api/'),
    (b"'/api/", b"'/artex-api/"),
    (b'"/api"', b'"/artex-api"'),
    (b"'/api'", b"'/artex-api'"),
)


def _upstream_base() -> str:
    return get_artex_config().base_url.rstrip("/")


def _is_javascript(path: str, content_type: str) -> bool:
    return "javascript" in content_type or path.endswith((".js", ".mjs"))


def _filtered_response_headers(resp: httpx.Response) -> dict[str, str]:
    return {
        k: v
        for k, v in resp.headers.items()
        if k.lower() not in _PROXY_STRIP_HEADERS
    }


async def _proxy_stream(
    request: Request,
    upstream_path: str,
    *,
    rewrite_js: bool = False,
) -> Response:
    cfg = get_artex_config()
    if not cfg.enabled:
        return JSONResponse(
            status_code=502,
            content={"detail": "ARTEX integration is disabled", "type": "artex_disabled"},
        )
    upstream_url = f"{_upstream_base()}{upstream_path}"
    headers = {
        k: v
        for k, v in request.headers.items()
        if k.lower() not in ("host", "connection", "content-length")
    }
    body = await request.body() if request.method not in ("GET", "HEAD") else None

    client = httpx.AsyncClient(timeout=cfg.timeout_seconds * 12, follow_redirects=False)
    try:
        upstream_req = client.build_request(
            request.method, upstream_url, headers=headers, content=body
        )
        upstream = await client.send(upstream_req, stream=True)
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout, httpx.HTTPError):
        await client.aclose()
        return JSONResponse(
            status_code=502,
            content={
                "detail": "ARTEX service is not reachable. Start it with: "
                "cd third_party/artex; docker compose up -d --build postgres artex artex-runner",
                "type": "artex_unavailable",
            },
        )

    resp_headers = _filtered_response_headers(upstream)
    content_type = upstream.headers.get("content-type", "")
    path = upstream_path

    if rewrite_js and _is_javascript(path, content_type):
        raw = await upstream.aread()
        await upstream.aclose()
        await client.aclose()
        for old, new in _JS_REWRITES:
            raw = raw.replace(old, new)
        return Response(content=raw, status_code=upstream.status_code, headers=resp_headers)

    async def _stream() -> AsyncIterator[bytes]:
        try:
            async for chunk in upstream.aiter_bytes():
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        _stream(),
        status_code=upstream.status_code,
        headers=resp_headers,
        media_type=content_type or None,
    )


async def proxy_artex_ui(request: Request, path: str) -> Response:
    """Proxy a UI/asset path to ARTEX. `path` has no leading slash."""
    from fastapi.responses import RedirectResponse

    # FastAPI serves its own schema at /api/docs, /api/redoc and
    # /api/openapi.json. The ARTEX catch-all would otherwise swallow the
    # conventional root paths and return an ARTEX error shell, so link them
    # to the real backend schema endpoints instead.
    if path in ("docs", "redoc", "openapi.json"):
        return RedirectResponse(url=f"/api/{path}", status_code=307)
    # ARTEX has no page at "/" (its Next.js static export returns an error
    # shell there). Send visitors to the real entry point instead.
    if not path:
        return RedirectResponse(url="/artex-app/login", status_code=307)
    upstream_path = "/" + path
    # Never swallow elevyn API traffic.
    if upstream_path.startswith("/api/") or upstream_path == "/api":
        return JSONResponse(status_code=404, content={"detail": "Not found", "type": "not_found"})
    return await _proxy_stream(request, upstream_path, rewrite_js=True)


async def proxy_artex_api(request: Request, path: str) -> Response:
    """Proxy /artex-api/{path} -> ARTEX /api/{path} (streaming, SSE-safe)."""
    upstream_path = f"/api/{path}" if path else "/api"
    return await _proxy_stream(request, upstream_path, rewrite_js=False)
