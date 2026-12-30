"""Health probing for the local ARTEX service."""

from __future__ import annotations

from typing import Any, Optional

from app.integrations.artex.client import ArtexClient


async def probe_artex(client: Optional[ArtexClient] = None) -> dict[str, Any]:
    """Return an honest reachability report. Never raises."""
    client = client or ArtexClient()
    return await client.health()
