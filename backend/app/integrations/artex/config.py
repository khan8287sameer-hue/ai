"""Configuration for the local ARTEX integration.

Defaults are loopback-only and fully local: no upstream ARTEX servers,
registries, or GitHub endpoints are contacted at runtime. A non-loopback
base URL requires the explicit ARTEX_ALLOW_NONLOOPBACK=1 opt-in.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from urllib.parse import urlparse

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


@dataclass(frozen=True)
class ArtexConfig:
    base_url: str = "http://127.0.0.1:8787"
    timeout_seconds: float = 5.0
    enabled: bool = True

    def validate(self) -> None:
        parsed = urlparse(self.base_url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError(f"Invalid ARTEX base URL: {self.base_url!r}")
        host = parsed.hostname.lower()
        if host not in LOOPBACK_HOSTS and os.environ.get("ARTEX_ALLOW_NONLOOPBACK") != "1":
            raise ValueError(
                "ARTEX base URL must be loopback by default; "
                "set ARTEX_ALLOW_NONLOOPBACK=1 to allow a remote local-network service"
            )


def get_artex_config() -> ArtexConfig:
    timeout = float(os.environ.get("ARTEX_TIMEOUT_SECONDS", "5") or 5)
    enabled = os.environ.get("ARTEX_ENABLED", "1") not in ("0", "false", "no")
    cfg = ArtexConfig(
        base_url=os.environ.get("ARTEX_BASE_URL", "http://127.0.0.1:8787").rstrip("/"),
        timeout_seconds=timeout,
        enabled=enabled,
    )
    cfg.validate()
    return cfg
