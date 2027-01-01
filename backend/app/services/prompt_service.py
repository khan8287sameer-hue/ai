"""Prompt template library service for elevyn.log.

Manages reusable prompt templates with variables, categories, tags, and versioning.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Prompt Templates CRUD
# ---------------------------------------------------------------------------

def create_prompt_template(
    name: str,
    content: str,
    category: str = "general",
    description: str = "",
    variables: Optional[List[str]] = None,
    tags: Optional[List[str]] = None,
    is_builtin: bool = False,
) -> Dict[str, Any]:
    """Create a new prompt template."""
    # Validate variables format
    vars_list = variables or []
    for v in vars_list:
        if not re.match(r'^[a-zA-Z_][a-zA-Z0-9_]*$', v):
            raise ValueError(f"Invalid variable name: {v}")

    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO prompt_templates (name, category, description, content, variables, tags, is_builtin, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (name, category, description, content, json.dumps(vars_list),
             json.dumps(tags or []), 1 if is_builtin else 0, now, now),
        )
        template_id = cur.lastrowid

    return get_prompt_template(template_id)  # type: ignore[return-value]


def get_prompt_template(template_id: int) -> Optional[Dict[str, Any]]:
    """Get a prompt template by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM prompt_templates WHERE id = ?", (template_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["variables"] = json.loads(result["variables"] or "[]")
    result["tags"] = json.loads(result["tags"] or "[]")
    result["is_builtin"] = bool(result["is_builtin"])
    return result


def get_prompt_template_by_name(name: str) -> Optional[Dict[str, Any]]:
    """Get a prompt template by name."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM prompt_templates WHERE name = ?", (name,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["variables"] = json.loads(result["variables"] or "[]")
    result["tags"] = json.loads(result["tags"] or "[]")
    result["is_builtin"] = bool(result["is_builtin"])
    return result


def list_prompt_templates(
    category: Optional[str] = None,
    tag: Optional[str] = None,
    include_builtin: bool = True,
    limit: int = 100,
    offset: int = 0,
) -> Dict[str, Any]:
    """List prompt templates with filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if not include_builtin:
        where.append("is_builtin = 0")
    if category:
        where.append("category = ?")
        params.append(category)
    if tag:
        where.append("tags LIKE ?")
        params.append(f"%{tag}%")
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    total = conn.execute(f"SELECT COUNT(*) FROM prompt_templates {where_sql}", params).fetchone()[0]
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM prompt_templates {where_sql} ORDER BY updated_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    templates = [dict(r) for r in rows]
    for t in templates:
        t["variables"] = json.loads(t["variables"] or "[]")
        t["tags"] = json.loads(t["tags"] or "[]")
        t["is_builtin"] = bool(t["is_builtin"])
    return {"templates": templates, "total": total}


def update_prompt_template(template_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Update a prompt template."""
    existing = get_prompt_template(template_id)
    if existing is None:
        return None
    if existing.get("is_builtin"):
        raise ValueError("Built-in templates are read-only")

    fields = []
    params: List[Any] = []
    for key in ("name", "category", "description", "content", "variables", "tags"):
        if key in payload:
            if key in ("variables", "tags"):
                if not isinstance(payload[key], list):
                    raise ValueError(f"{key} must be a list")
                fields.append(f"{key} = ?")
                params.append(json.dumps(payload[key]))
            else:
                fields.append(f"{key} = ?")
                params.append(payload[key])

    if not fields:
        return existing

    fields.append("updated_at = ?")
    params.append(_utc_now())
    params.append(template_id)

    with transaction() as conn:
        conn.execute(f"UPDATE prompt_templates SET {', '.join(fields)} WHERE id = ?", params)

    return get_prompt_template(template_id)


def delete_prompt_template(template_id: int) -> bool:
    """Delete a prompt template."""
    existing = get_prompt_template(template_id)
    if existing is None:
        return False
    if existing.get("is_builtin"):
        raise ValueError("Built-in templates are read-only")

    with transaction() as conn:
        cur = conn.execute("DELETE FROM prompt_templates WHERE id = ?", (template_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Rendering
# ---------------------------------------------------------------------------

def render_prompt_template(template_id: int, variables: Dict[str, str]) -> Dict[str, Any]:
    """Render a prompt template with provided variables."""
    template = get_prompt_template(template_id)
    if template is None:
        raise ValueError("Template not found")

    content = template["content"]
    required_vars = template["variables"]

    # Check required variables
    missing = [v for v in required_vars if v not in variables]
    if missing:
        raise ValueError(f"Missing required variables: {missing}")

    # Substitute {{variable}} placeholders
    def replacer(match):
        var_name = match.group(1)
        return variables.get(var_name, match.group(0))

    rendered = re.sub(r'\{\{(\w+)\}\}', replacer, content)

    return {
        "template_id": template_id,
        "name": template["name"],
        "rendered": rendered,
        "variables_used": variables,
    }


def search_prompt_templates(query: str, limit: int = 20) -> List[Dict[str, Any]]:
    """Search prompt templates by name, description, content, or tags."""
    conn = get_connection()
    search_term = f"%{query}%"
    rows = conn.execute(
        """
        SELECT * FROM prompt_templates
        WHERE name LIKE ? OR description LIKE ? OR content LIKE ? OR tags LIKE ?
        ORDER BY updated_at DESC LIMIT ?
        """,
        (search_term, search_term, search_term, search_term, limit),
    ).fetchall()
    templates = [dict(r) for r in rows]
    for t in templates:
        t["variables"] = json.loads(t["variables"] or "[]")
        t["tags"] = json.loads(t["tags"] or "[]")
        t["is_builtin"] = bool(t["is_builtin"])
    return templates