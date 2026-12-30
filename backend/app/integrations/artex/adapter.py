"""Payload adapters between ARTEX records and elevyn.log shapes.

Pure functions only: no I/O, no mutation of source records. ARTEX payloads
keep their original fields; adapters add elevyn.log provenance fields
(`artex_task_id`, `artex_source`) instead of rewriting evidence.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any


def map_artex_finding_to_evidence(finding: dict[str, Any], investigation_id: str) -> dict[str, Any]:
    """Map an ARTEX finding payload to an elevyn OSINT evidence item."""
    raw = json.dumps(finding, sort_keys=True, default=str)
    return {
        "investigation_id": investigation_id,
        "evidence_type": "artex_finding",
        "original_observation": raw[:8000],
        "normalized_observation": str(finding.get("title") or finding.get("name") or "")[:500],
        "source_url": str(finding.get("url") or ""),
        "collector_name": "artex",
        "confidence": "medium",
        "verification_state": "unverified",
        "tags": ["artex", "finding"],
        "related_entities": [],
        "metadata": {
            "artex_task_id": finding.get("task_id") or finding.get("taskId"),
            "artex_finding_id": finding.get("id"),
            "content_sha256": hashlib.sha256(raw.encode("utf-8")).hexdigest(),
        },
    }


def map_artex_asset_to_entity(asset: dict[str, Any], investigation_id: str) -> dict[str, Any]:
    """Map an ARTEX asset payload to an elevyn OSINT entity."""
    value = str(asset.get("value") or asset.get("host") or asset.get("name") or "")
    asset_type = str(asset.get("type") or asset.get("asset_type") or "domain")
    return {
        "investigation_id": investigation_id,
        "entity_type": asset_type,
        "entity_value": value,
        "normalized_value": value.lower().strip(),
        "metadata": {
            "artex_asset_id": asset.get("id"),
            "artex_source": "artex_asset_graph",
        },
    }
