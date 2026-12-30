"""Async client for the locally-hosted ARTEX service.

The client only ever talks to the base URL configured in
``app.integrations.artex.config`` (loopback by default). It never contacts
GitHub or any upstream ARTEX infrastructure at runtime.
"""

from __future__ import annotations

from typing import Any, Optional

import httpx

from app.integrations.artex.config import ArtexConfig, get_artex_config


class ArtexUnavailable(Exception):
    """Raised when the local ARTEX service cannot be reached."""


class ArtexClient:
    def __init__(self, config: Optional[ArtexConfig] = None, transport: Any = None):
        self.config = config or get_artex_config()
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.config.base_url,
            timeout=self.config.timeout_seconds,
            transport=self._transport,
        )

    async def get(self, path: str) -> tuple[int, Any]:
        """GET a JSON path. Returns (status_code, parsed_body_or_none)."""
        try:
            async with self._client() as client:
                resp = await client.get(path)
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout) as exc:
            raise ArtexUnavailable(f"ARTEX service unreachable: {exc}") from exc
        except httpx.HTTPError as exc:
            raise ArtexUnavailable(f"ARTEX request failed: {exc}") from exc
        body: Any = None
        try:
            body = resp.json()
        except ValueError:
            body = resp.text[:2000]
        return resp.status_code, body

    async def health(self) -> dict[str, Any]:
        """Probe /api/health then /api/ready. Never raises; reports honestly."""
        result: dict[str, Any] = {
            "reachable": False,
            "status_code": None,
            "health": None,
            "ready": None,
            "error": "",
        }
        for label, path in (("health", "/api/health"), ("ready", "/api/ready")):
            try:
                code, body = await self.get(path)
            except ArtexUnavailable as exc:
                result["error"] = str(exc)
                return result
            result["reachable"] = True
            result["status_code"] = code
            result[label] = body
            if code == 401 or code == 403:
                result["error"] = "Service reachable but authentication is required"
                return result
        return result
