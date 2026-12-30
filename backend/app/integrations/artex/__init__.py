"""ARTEX integration layer for elevyn.log.

The complete ARTEX source (Go server, runner, worker, egress proxy, web UI,
skills, extension) is vendored under ``third_party/artex/`` from the exact
fork commit recorded in ``docs/ARTEX_SOURCE_PROVENANCE.md``. elevyn.log talks
to it only through this package's loopback HTTP client. No runtime dependency
on GitHub or any upstream ARTEX infrastructure exists.
"""

from app.integrations.artex.client import ArtexClient, ArtexUnavailable
from app.integrations.artex.config import ArtexConfig, get_artex_config
from app.integrations.artex.health import probe_artex

__all__ = [
    "ArtexClient",
    "ArtexUnavailable",
    "ArtexConfig",
    "get_artex_config",
    "probe_artex",
]

ARTEX_SOURCE_COMMIT = "556506c7381546f18a51de9c790569127285cb08"
ARTEX_SOURCE_REPO = "https://github.com/sohelkhan8287sameer-code/ARTEX-ai"
