"""Learning Lab: real model evaluation harness.

Runs side-by-side evaluations across configured AI providers / models on a
shared dataset of prompts. Every call is honest: if a provider is unreachable
or a call fails, the result row records the error and nothing is fabricated.

Background execution is tracked in a module-level dict so a restart can be
detected and interrupted runs marked honestly as failed.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

from app.db.session import get_connection, transaction
from app.services.ai import provider_gateway

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

RUN_STATUSES = ("pending", "running", "completed", "failed", "cancelled")
TERMINAL_RUN_STATUSES = ("completed", "failed", "cancelled")

MAX_DATASET_CASES = 25
MAX_MODELS = 8
DEFAULT_TEMPERATURE = 0.7
DEFAULT_MAX_TOKENS = 1024
EVAL_TIMEOUT_SECONDS = 120.0

# ---------------------------------------------------------------------------
# Active run registry
# ---------------------------------------------------------------------------

_active_lock = threading.RLock()
_active_runs: Dict[int, asyncio.Task] = {}


def _register_active(run_id: int, task: asyncio.Task) -> None:
    with _active_lock:
        _active_runs[run_id] = task


def _pop_active(run_id: int, task: Optional[asyncio.Task] = None) -> None:
    with _active_lock:
        current = _active_runs.get(run_id)
        if current is not None and (task is None or current is task):
            _active_runs.pop(run_id, None)


def _on_run_task_done(run_id: int, task: asyncio.Task) -> None:
    _pop_active(run_id, task)
    try:
        exc = task.exception()
    except asyncio.CancelledError:
        return
    except Exception:
        return
    if exc is not None:  # pragma: no cover - defensive logging
        logger.error("Learning lab run %s background task crashed: %s", run_id, exc)


def start_run(run_id: int) -> None:
    """Schedule the background runner for an existing eval run row."""
    with _active_lock:
        existing = _active_runs.get(run_id)
        if existing is not None and not existing.done():
            return
    loop = asyncio.get_running_loop()
    task = loop.create_task(_run_eval(run_id), name=f"learning-lab-run-{run_id}")
    _register_active(run_id, task)
    task.add_done_callback(lambda t, rid=run_id: _on_run_task_done(rid, t))


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_int(value: Any) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _to_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _row_dict(row: Any) -> Dict[str, Any]:
    return {key: row[key] for key in row.keys()}


def _loads_json(value: Any, default: Any) -> Any:
    if value is None:
        return default
    if isinstance(value, type(default)):
        return value
    if not isinstance(value, str):
        return default
    try:
        parsed = json.loads(value)
    except (TypeError, ValueError):
        return default
    return parsed if isinstance(parsed, type(default)) else default


def _provider_error_text(exc: BaseException) -> str:
    message = getattr(exc, "message", None) or str(exc) or exc.__class__.__name__
    return str(message)


# ---------------------------------------------------------------------------
# Validation / normalisation
# ---------------------------------------------------------------------------


def _normalize_dataset(raw: Any) -> List[Dict[str, Any]]:
    """Coerce dataset entries into {name, prompt} dicts.

    Each entry may be a string (treated as the prompt) or a dict with a
    non-empty ``prompt`` and optional ``name``.
    """
    if not isinstance(raw, list):
        raise ValueError("dataset must be a JSON array")
    if not raw:
        raise ValueError("dataset must contain at least one case")
    if len(raw) > MAX_DATASET_CASES:
        raise ValueError(f"dataset must contain at most {MAX_DATASET_CASES} cases")

    normalized: List[Dict[str, Any]] = []
    for index, item in enumerate(raw):
        if isinstance(item, str):
            prompt = item.strip()
            name = item[:120]
        elif isinstance(item, dict):
            prompt = item.get("prompt", "")
            if not isinstance(prompt, str):
                prompt = str(prompt)
            prompt = prompt.strip()
            name = item.get("name", "") or ""
            if not isinstance(name, str):
                name = str(name)
            name = name.strip() or f"Case {index + 1}"
        else:
            raise ValueError(f"dataset case {index + 1} must be a string or object")
        if not prompt:
            raise ValueError(f"dataset case {index + 1} has an empty prompt")
        normalized.append({"name": name[:200], "prompt": prompt[:4000]})
    return normalized


def _normalize_models(
    raw: Any, default_temperature: float, default_max_tokens: int
) -> List[Dict[str, Any]]:
    if not isinstance(raw, list):
        raise ValueError("models must be a JSON array")
    if not raw:
        raise ValueError("models must contain at least one model")
    if len(raw) > MAX_MODELS:
        raise ValueError(f"models must contain at most {MAX_MODELS} models")

    normalized: List[Dict[str, Any]] = []
    for index, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ValueError(f"model entry {index + 1} must be an object")
        provider_id = item.get("provider_id")
        if provider_id is not None and not isinstance(provider_id, int):
            try:
                provider_id = int(provider_id)
            except (TypeError, ValueError):
                provider_id = None
        model = item.get("model", "")
        if not isinstance(model, str):
            model = str(model)
        model = model.strip()
        if not model:
            raise ValueError(f"model entry {index + 1} has an empty model")
        temperature = _to_float(item.get("temperature", default_temperature))
        if temperature is None:
            temperature = default_temperature
        temperature = max(0.0, min(2.0, temperature))
        max_tokens = _to_int(item.get("max_tokens", default_max_tokens))
        if max_tokens is None or max_tokens <= 0:
            max_tokens = default_max_tokens
        max_tokens = max(1, min(8192, max_tokens))
        normalized.append(
            {
                "provider_id": provider_id,
                "model": model,
                "temperature": temperature,
                "max_tokens": max_tokens,
            }
        )
    return normalized


# ---------------------------------------------------------------------------
# Public run API
# ---------------------------------------------------------------------------


async def create_run(
    name: str,
    description: str = "",
    dataset: Optional[List[Any]] = None,
    models: Optional[List[Any]] = None,
    temperature: float = DEFAULT_TEMPERATURE,
    max_tokens: int = DEFAULT_MAX_TOKENS,
) -> Dict[str, Any]:
    """Validate, persist and start a new eval run."""
    clean_name = (name or "").strip() if isinstance(name, str) else ""
    if not clean_name:
        raise ValueError("Run name is required.")
    if len(clean_name) > 200:
        clean_name = clean_name[:200]
    clean_description = (description or "").strip() if isinstance(description, str) else ""
    if len(clean_description) > 2000:
        clean_description = clean_description[:2000]

    temp = _to_float(temperature)
    if temp is None:
        temp = DEFAULT_TEMPERATURE
    temp = max(0.0, min(2.0, temp))
    tokens = _to_int(max_tokens)
    if tokens is None or tokens <= 0:
        tokens = DEFAULT_MAX_TOKENS
    tokens = max(1, min(8192, tokens))

    normalized_dataset = _normalize_dataset(dataset or [])
    normalized_models = _normalize_models(models or [], temp, tokens)

    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            "INSERT INTO eval_runs "
            "(name, description, dataset, models, status, metrics, error, created_at) "
            "VALUES (?, ?, ?, ?, 'pending', '{}', '', ?)",
            (
                clean_name,
                clean_description,
                json.dumps(normalized_dataset),
                json.dumps(normalized_models),
                now,
            ),
        )
        run_id = int(cur.lastrowid)

    start_run(run_id)
    return get_run(run_id)


def get_run(run_id: int) -> Dict[str, Any]:
    """Return a full run detail payload including results."""
    row = get_connection().execute(
        "SELECT * FROM eval_runs WHERE id = ?", (run_id,)
    ).fetchone()
    if row is None:
        raise ValueError(f"Eval run #{run_id} was not found.")
    run = _row_dict(row)
    run["dataset"] = _loads_json(run.get("dataset"), [])
    run["models"] = _loads_json(run.get("models"), [])
    run["metrics"] = _loads_json(run.get("metrics"), {})

    result_rows = get_connection().execute(
        "SELECT * FROM eval_results WHERE run_id = ? ORDER BY case_index ASC, id ASC",
        (run_id,),
    ).fetchall()
    run["results"] = [_row_dict(r) for r in result_rows]
    return run


def list_runs(
    status: Optional[str] = None, limit: int = 50, offset: int = 0
) -> Dict[str, Any]:
    """List runs newest first with result counts."""
    status_filter = status if status not in (None, "", "all") else None
    if status_filter is not None and status_filter not in RUN_STATUSES:
        raise ValueError("Invalid run status filter.")
    limit = max(1, min(200, _to_int(limit) or 50))
    offset = max(0, _to_int(offset) or 0)

    conn = get_connection()
    where = "WHERE status = ?" if status_filter else ""
    params: List[Any] = [status_filter] if status_filter else []
    total = int(
        conn.execute(f"SELECT COUNT(*) AS c FROM eval_runs {where}", params).fetchone()[
            "c"
        ]
    )
    rows = conn.execute(
        f"SELECT * FROM eval_runs {where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
        params + [limit, offset],
    ).fetchall()

    runs: List[Dict[str, Any]] = []
    if rows:
        run_ids = [int(r["id"]) for r in rows]
        placeholders = ",".join("?" for _ in run_ids)
        grouped = conn.execute(
            f"SELECT run_id, COUNT(*) AS c FROM eval_results "
            f"WHERE run_id IN ({placeholders}) GROUP BY run_id",
            run_ids,
        ).fetchall()
        counts_map: Dict[int, int] = {jid: 0 for jid in run_ids}
        for row in grouped:
            counts_map[int(row["run_id"])] = int(row["c"])
        for row in rows:
            item = _row_dict(row)
            item["dataset"] = _loads_json(item.get("dataset"), [])
            item["models"] = _loads_json(item.get("models"), [])
            item["metrics"] = _loads_json(item.get("metrics"), {})
            item["result_count"] = counts_map[int(row["id"])]
            runs.append(item)
    return {"runs": runs, "total": total}


def cancel_run(run_id: int) -> Dict[str, Any]:
    """Cancel an active eval run."""
    row = get_connection().execute(
        "SELECT * FROM eval_runs WHERE id = ?", (run_id,)
    ).fetchone()
    if row is None:
        raise ValueError(f"Eval run #{run_id} was not found.")
    status = row["status"]
    if status == "cancelled":
        return get_run(run_id)
    if status in ("completed", "failed"):
        raise ValueError(
            f"Eval run #{run_id} is already {status} and cannot be cancelled."
        )

    with _active_lock:
        task = _active_runs.pop(run_id, None)
    if task is not None and not task.done():
        task.cancel()
    # Persist cancellation honourably so a subsequent get_run reflects it.
    now = _utc_now()
    with transaction() as conn:
        conn.execute(
            "UPDATE eval_runs SET status = 'cancelled', completed_at = ? "
            "WHERE id = ? AND status IN ('pending', 'running')",
            (now, run_id),
        )
    return get_run(run_id)


def delete_run(run_id: int) -> bool:
    """Delete a finished run (and its results)."""
    row = get_connection().execute(
        "SELECT * FROM eval_runs WHERE id = ?", (run_id,)
    ).fetchone()
    if row is None:
        raise ValueError(f"Eval run #{run_id} was not found.")
    if row["status"] not in TERMINAL_RUN_STATUSES:
        raise ValueError(
            f"Eval run #{run_id} is {row['status']} and cannot be deleted while active."
        )
    with transaction() as conn:
        conn.execute("DELETE FROM eval_results WHERE run_id = ?", (run_id,))
        conn.execute("DELETE FROM eval_runs WHERE id = ?", (run_id,))
    return True


# ---------------------------------------------------------------------------
# Recovery
# ---------------------------------------------------------------------------


def recover_stale_runs() -> int:
    """Fail runs left pending/running by a previous process."""
    with _active_lock:
        active_ids = {
            run_id
            for run_id, task in _active_runs.items()
            if not task.done()
        }
    conn = get_connection()
    rows = conn.execute(
        "SELECT id FROM eval_runs WHERE status IN ('pending', 'running')"
    ).fetchall()
    stale_ids = [int(r["id"]) for r in rows if int(r["id"]) not in active_ids]
    if not stale_ids:
        return 0

    now = _utc_now()
    message = "Interrupted by server restart."
    with transaction() as tx:
        for run_id in stale_ids:
            tx.execute(
                "UPDATE eval_runs SET status = 'failed', error = ?, completed_at = ? "
                "WHERE id = ? AND status IN ('pending', 'running')",
                (message, now, run_id),
            )
    return len(stale_ids)


# ---------------------------------------------------------------------------
# Eval runner
# ---------------------------------------------------------------------------


def _build_metrics(
    cases: int,
    models: int,
    total_calls: int,
    succeeded: int,
    failed: int,
    latencies: List[float],
    tokens_in: int,
    tokens_out: int,
    errors: List[str],
) -> Dict[str, Any]:
    avg_latency: Optional[float] = None
    if latencies:
        avg_latency = round(sum(latencies) / len(latencies), 2)
    return {
        "cases": cases,
        "models": models,
        "total_calls": total_calls,
        "succeeded": succeeded,
        "failed": failed,
        "avg_latency_ms": avg_latency,
        "total_tokens_in": tokens_in,
        "total_tokens_out": tokens_out,
        "errors": errors[:50],
    }


async def _run_eval(run_id: int) -> None:
    current_async_task = asyncio.current_task()
    try:
        row = get_connection().execute(
            "SELECT * FROM eval_runs WHERE id = ?", (run_id,)
        ).fetchone()
        if row is None:
            return
        if row["status"] == "cancelled":
            return

        run = _row_dict(row)
        dataset: List[Dict[str, Any]] = _loads_json(run.get("dataset"), [])
        models: List[Dict[str, Any]] = _loads_json(run.get("models"), [])

        now = _utc_now()
        with transaction() as conn:
            conn.execute(
                "UPDATE eval_runs SET status = 'running', started_at = ?, "
                "completed_at = NULL, error = '' WHERE id = ?",
                (now, run_id),
            )

        total_calls = 0
        succeeded = 0
        failed = 0
        latencies: List[float] = []
        tokens_in = 0
        tokens_out = 0
        errors: List[str] = []
        seen_errors: Set[str] = set()

        cancelled = False
        try:
            for case_index, case in enumerate(dataset):
                case_name = str(case.get("name", f"Case {case_index + 1}"))
                prompt = str(case.get("prompt", ""))
                for model_entry in models:
                    provider_id = model_entry.get("provider_id")
                    model_name = str(model_entry.get("model", ""))
                    temperature = float(model_entry.get("temperature", DEFAULT_TEMPERATURE))
                    max_tokens = int(model_entry.get("max_tokens", DEFAULT_MAX_TOKENS))

                    start_mono = time.monotonic()
                    try:
                        result = await provider_gateway.complete(
                            provider_id=provider_id,
                            model=model_name,
                            messages=[{"role": "user", "content": prompt}],
                            temperature=temperature,
                            max_tokens=max_tokens,
                            timeout=EVAL_TIMEOUT_SECONDS,
                        )
                        latency_ms = int((time.monotonic() - start_mono) * 1000)
                        output = (
                            str(result.get("content") or "")
                            if isinstance(result, dict)
                            else ""
                        )
                        result_tokens_in = (
                            _to_int(result.get("tokens_in")) if isinstance(result, dict) else None
                        )
                        result_tokens_out = (
                            _to_int(result.get("tokens_out")) if isinstance(result, dict) else None
                        )

                        with transaction() as conn:
                            conn.execute(
                                "INSERT INTO eval_results "
                                "(run_id, case_index, case_name, provider_id, model, prompt, output, "
                                "latency_ms, tokens_in, tokens_out, error, created_at) "
                                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)",
                                (
                                    run_id,
                                    case_index,
                                    case_name,
                                    provider_id,
                                    model_name,
                                    prompt,
                                    output,
                                    latency_ms,
                                    result_tokens_in,
                                    result_tokens_out,
                                    now,
                                ),
                            )
                        total_calls += 1
                        succeeded += 1
                        latencies.append(latency_ms)
                        if result_tokens_in:
                            tokens_in += result_tokens_in
                        if result_tokens_out:
                            tokens_out += result_tokens_out
                    except asyncio.CancelledError:
                        raise
                    except Exception as exc:  # noqa: BLE001 - honest failure, continue
                        latency_ms = int((time.monotonic() - start_mono) * 1000)
                        error_text = _provider_error_text(exc)
                        with transaction() as conn:
                            conn.execute(
                                "INSERT INTO eval_results "
                                "(run_id, case_index, case_name, provider_id, model, prompt, output, "
                                "latency_ms, tokens_in, tokens_out, error, created_at) "
                                "VALUES (?, ?, ?, ?, ?, ?, '', ?, 0, 0, ?, ?)",
                                (
                                    run_id,
                                    case_index,
                                    case_name,
                                    provider_id,
                                    model_name,
                                    prompt,
                                    latency_ms,
                                    error_text,
                                    now,
                                ),
                            )
                        total_calls += 1
                        failed += 1
                        if error_text and error_text not in seen_errors:
                            seen_errors.add(error_text)
                            errors.append(error_text)
        except asyncio.CancelledError:
            cancelled = True

        now = _utc_now()
        if cancelled:
            with transaction() as conn:
                conn.execute(
                    "UPDATE eval_runs SET status = 'cancelled', completed_at = ? WHERE id = ?",
                    (now, run_id),
                )
            return

        metrics = _build_metrics(
            len(dataset),
            len(models),
            total_calls,
            succeeded,
            failed,
            latencies,
            tokens_in,
            tokens_out,
            errors,
        )
        run_error = ""
        if failed == total_calls and total_calls > 0:
            run_error = "All model calls failed; see results for errors."
        with transaction() as conn:
            conn.execute(
                "UPDATE eval_runs SET status = 'completed', metrics = ?, error = ?, completed_at = ? WHERE id = ?",
                (
                    json.dumps(metrics),
                    run_error,
                    now,
                    run_id,
                ),
            )
    except asyncio.CancelledError:
        try:
            with transaction() as conn:
                conn.execute(
                    "UPDATE eval_runs SET status = 'cancelled', completed_at = ? WHERE id = ?",
                    (_utc_now(), run_id),
                )
        except Exception:  # pragma: no cover - best effort
            logger.exception("Could not persist cancellation for run %s", run_id)
        return
    except Exception as exc:  # noqa: BLE001 - runner safety net
        logger.exception("Learning lab run %s crashed", run_id)
        try:
            with transaction() as conn:
                conn.execute(
                    "UPDATE eval_runs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?",
                    (str(exc)[:2000], _utc_now(), run_id),
                )
        except Exception:  # pragma: no cover
            logger.exception("Could not persist failure for run %s", run_id)
        return
    finally:
        _pop_active(run_id, current_async_task)
