"""Idempotent synchronization planning between ARTEX and elevyn.log.

elevyn.log keeps ownership of its OSINT tables; ARTEX keeps ownership of its
PostgreSQL database. Synchronization is therefore diff-based and append-aware:
running the same sync twice produces an empty plan the second time.
"""

from __future__ import annotations


def plan_sync(existing_external_ids: list[str], incoming_external_ids: list[str]) -> dict[str, list[str]]:
    """Return {create, skip} ID lists. Duplicates in the incoming set are
    de-duplicated (first occurrence wins, order preserved)."""
    existing = set(existing_external_ids)
    seen: set[str] = set()
    create: list[str] = []
    skip: list[str] = []
    for ext_id in incoming_external_ids:
        if ext_id in seen:
            continue
        seen.add(ext_id)
        if ext_id in existing:
            skip.append(ext_id)
        else:
            create.append(ext_id)
    return {"create": create, "skip": skip}
