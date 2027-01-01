"""Report generation service for elevyn.log.

Generates Markdown, HTML, and JSON reports for cases, investigations, audits,
agent runs, and platform summaries with SHA-256 integrity.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction
from app.services import case_service


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash_content(content: str) -> str:
    return hashlib.sha256(content.encode()).hexdigest()


# ---------------------------------------------------------------------------
# Report CRUD
# ---------------------------------------------------------------------------

def create_report(
    title: str,
    kind: str,
    content: str,
    case_id: Optional[int] = None,
    format: str = "markdown",
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Create a new report."""
    if kind not in ("case", "investigation", "audit", "agent", "platform"):
        raise ValueError("Invalid report kind")
    if format not in ("markdown", "html", "json"):
        raise ValueError("Invalid format")

    if case_id is not None:
        case = case_service.get_case(case_id)
        if case is None:
            raise ValueError("Case not found")

    sha256 = _hash_content(content)
    now = _utc_now()
    meta = metadata or {}

    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO reports (title, kind, case_id, format, summary, content, metadata, sha256, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (title, kind, case_id, format, summary, content, json.dumps(meta), sha256, now),
        )
        report_id = cur.lastrowid

    return get_report(report_id)  # type: ignore[return-value]


def get_report(report_id: int) -> Optional[Dict[str, Any]]:
    """Get a report by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["metadata"] = json.loads(result["metadata"] or "{}")
    return result


def list_reports(
    kind: Optional[str] = None,
    case_id: Optional[int] = None,
    limit: int = 50,
    offset: int = 0,
) -> Dict[str, Any]:
    """List reports with optional filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if kind:
        where.append("kind = ?")
        params.append(kind)
    if case_id is not None:
        where.append("case_id = ?")
        params.append(case_id)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    total = conn.execute(f"SELECT COUNT(*) FROM reports {where_sql}", params).fetchone()[0]
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM reports {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    reports = [dict(r) for r in rows]
    for r in reports:
        r["metadata"] = json.loads(r["metadata"] or "{}")
    return {"reports": reports, "total": total}


def delete_report(report_id: int) -> bool:
    """Delete a report."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM reports WHERE id = ?", (report_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Report Generators
# ---------------------------------------------------------------------------

def generate_case_report(case_id: int, format: str = "markdown") -> Dict[str, Any]:
    """Generate a comprehensive report for a case."""
    case = case_service.get_case(case_id)
    if case is None:
        raise ValueError("Case not found")

    items = case_service.list_case_items(case_id)
    timeline = case_service.list_timeline_events(case_id)

    if format == "markdown":
        content = _render_case_markdown(case, items, timeline)
    elif format == "html":
        content = _render_case_html(case, items, timeline)
    else:
        content = json.dumps({
            "case": case,
            "items": items,
            "timeline": timeline,
        }, indent=2, default=str)

    title = f"Case Report: {case['title']}"
    summary = f"Case {case['id']} ({case['status']}, {case['severity']}) — {len(items)} items, {len(timeline)} timeline events"

    report = create_report(
        title=title,
        kind="case",
        content=content,
        case_id=case_id,
        format=format,
        summary=summary,
        metadata={"case_id": case_id, "item_count": len(items), "timeline_count": len(timeline)},
    )
    return report


def _render_case_markdown(case: Dict, items: List[Dict], timeline: List[Dict]) -> str:
    lines = [
        f"# {case['title']}",
        "",
        f"**Case ID:** {case['id']}",
        f"**Status:** {case['status']}",
        f"**Severity:** {case['severity']}",
        f"**Owner:** {case['owner']}",
        f"**Created:** {case['created_at']}",
        f"**Updated:** {case['updated_at']}",
        "",
        "## Description",
        case['description'] or "_No description_",
        "",
        "## Items",
        "",
    ]
    if items:
        for item in items:
            lines.append(f"- **[{item['item_type'].upper()}]** {item['title']} (`{item['item_id']}`)")
            if item['summary']:
                lines.append(f"  - {item['summary']}")
            lines.append(f"  - SHA256: `{item['sha256']}`")
            lines.append(f"  - Added: {item['created_at']}")
    else:
        lines.append("_No items_")
    lines.append("")
    lines.append("## Timeline")
    lines.append("")
    if timeline:
        for event in timeline:
            lines.append(f"- **{event['created_at']}** [{event['event_type']}] {event['summary']}")
    else:
        lines.append("_No timeline events_")
    return "\n".join(lines)


def _render_case_html(case: Dict, items: List[Dict], timeline: List[Dict]) -> str:
    md = _render_case_markdown(case, items, timeline)
    # Simple markdown to HTML conversion for basic elements
    html = md.replace("\n\n", "</p><p>").replace("\n", "<br>")
    html = f"<html><body><p>{html}</p></body></html>"
    return html


def generate_audit_report(start_date: str, end_date: str, format: str = "markdown") -> Dict[str, Any]:
    """Generate an audit chain report for a date range."""
    from app.services.audit_service import verify_chain, get_chain_events

    events = get_chain_events(category="audit", limit=10000)
    filtered = [e for e in events if start_date <= e['created_at'][:10] <= end_date]

    if format == "markdown":
        lines = [
            f"# Audit Report ({start_date} to {end_date})",
            "",
            f"**Events:** {len(filtered)}",
            f"**Generated:** {_utc_now()}",
            "",
        ]
        verified = verify_chain()
        lines.append(f"**Chain Integrity:** {'VERIFIED' if verified else 'BROKEN'}")
        lines.append("")
        for e in filtered:
            lines.append(f"- **{e['created_at']}** [{e['event_type']}] {e['summary']} (hash: {e['entry_hash'][:16]}...)")
        content = "\n".join(lines)
    else:
        content = json.dumps(filtered, indent=2, default=str)

    report = create_report(
        title=f"Audit Report {start_date} to {end_date}",
        kind="audit",
        content=content,
        format=format,
        summary=f"{len(filtered)} audit events, chain {'verified' if verified else 'BROKEN'}",
        metadata={"start_date": start_date, "end_date": end_date, "event_count": len(filtered)},
    )
    return report