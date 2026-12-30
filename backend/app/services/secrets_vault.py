"""Local secrets vault for elevyn.log.

API keys and other credentials are encrypted at rest locally. On Windows the
vault uses the OS Data Protection API (DPAPI) via ``CryptProtectData`` /
``CryptUnprotectData`` scoped to the current user account. On other platforms
(or if DPAPI fails) values are stored as clearly-flagged ``insecure_base64``
so the UI can warn honestly instead of pretending they are encrypted.

Plaintext values are never logged, returned by metadata helpers, or written
to audit metadata.
"""

from __future__ import annotations

import base64
import ctypes
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.db.session import get_connection, transaction

_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
_VALID_KINDS = {"api_key", "token", "password", "generic"}
_ENTROPY = b"elevyn.log.vault.v1"
_CRYPTPROTECT_UI_FORBIDDEN = 0x1

_DPAPI_AVAILABLE = False
_DPAPI_BROKEN = False
_crypt32: Any = None
_kernel32: Any = None


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.c_uint32),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


if sys.platform == "win32":
    try:
        from ctypes import wintypes

        _crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
        _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

        _crypt32.CryptProtectData.argtypes = [
            ctypes.POINTER(_DataBlob),
            ctypes.c_void_p,
            ctypes.POINTER(_DataBlob),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_DataBlob),
        ]
        _crypt32.CryptProtectData.restype = wintypes.BOOL

        _crypt32.CryptUnprotectData.argtypes = [
            ctypes.POINTER(_DataBlob),
            ctypes.c_void_p,
            ctypes.POINTER(_DataBlob),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_DataBlob),
        ]
        _crypt32.CryptUnprotectData.restype = wintypes.BOOL

        _kernel32.LocalFree.argtypes = [ctypes.c_void_p]
        _kernel32.LocalFree.restype = ctypes.c_void_p

        _DPAPI_AVAILABLE = True
    except Exception:  # pragma: no cover - defensive on unusual Windows envs
        _DPAPI_AVAILABLE = False
        _crypt32 = None
        _kernel32 = None


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _blob_from_bytes(data: bytes) -> Tuple[_DataBlob, Any]:
    buf = ctypes.create_string_buffer(data, len(data))
    blob = _DataBlob(
        len(data),
        ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)),
    )
    return blob, buf


def _dpapi_protect(data: bytes) -> bytes:
    if not _DPAPI_AVAILABLE or _crypt32 is None or _kernel32 is None:
        raise RuntimeError("Windows DPAPI is not available")
    in_blob, _in_buf = _blob_from_bytes(data)
    entropy_blob, _entropy_buf = _blob_from_bytes(_ENTROPY)
    out_blob = _DataBlob()
    ok = _crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        None,
        ctypes.byref(entropy_blob),
        None,
        None,
        _CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(ctypes.get_last_error() or 0, "CryptProtectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            _kernel32.LocalFree(ctypes.cast(out_blob.pbData, ctypes.c_void_p))


def _dpapi_unprotect(data: bytes) -> bytes:
    if not _DPAPI_AVAILABLE or _crypt32 is None or _kernel32 is None:
        raise RuntimeError("Windows DPAPI is not available")
    in_blob, _in_buf = _blob_from_bytes(data)
    entropy_blob, _entropy_buf = _blob_from_bytes(_ENTROPY)
    out_blob = _DataBlob()
    ok = _crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        ctypes.byref(entropy_blob),
        None,
        None,
        _CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(ctypes.get_last_error() or 0, "CryptUnprotectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            _kernel32.LocalFree(ctypes.cast(out_blob.pbData, ctypes.c_void_p))


def is_os_encryption_available() -> bool:
    """Return True when OS-level encryption (Windows DPAPI) is usable."""
    return bool(_DPAPI_AVAILABLE and not _DPAPI_BROKEN)


def _encrypt_value(value: str) -> Tuple[str, str]:
    """Encrypt a secret value; return (base64 ciphertext, encryption mode)."""
    global _DPAPI_BROKEN
    raw = value.encode("utf-8")
    if is_os_encryption_available():
        try:
            protected = _dpapi_protect(raw)
            return base64.b64encode(protected).decode("ascii"), "dpapi"
        except Exception:
            # Honest fallback: mark as insecure rather than silently claiming
            # DPAPI protection.
            _DPAPI_BROKEN = True
    return base64.b64encode(raw).decode("ascii"), "insecure_base64"


def _decrypt_value(ciphertext: str, encryption: str) -> str:
    """Decrypt a stored value according to its recorded encryption mode."""
    try:
        raw = base64.b64decode(ciphertext.encode("ascii"), validate=True)
    except Exception as exc:
        raise RuntimeError("Stored secret ciphertext is corrupted") from exc

    if encryption == "dpapi":
        if not _DPAPI_AVAILABLE:
            raise RuntimeError(
                "Windows DPAPI is not available to decrypt this secret"
            )
        try:
            plain = _dpapi_unprotect(raw)
            return plain.decode("utf-8")
        except Exception as exc:
            raise RuntimeError("Failed to decrypt secret with Windows DPAPI") from exc
    if encryption == "insecure_base64":
        try:
            return raw.decode("utf-8")
        except Exception as exc:
            raise RuntimeError("Stored secret could not be decoded") from exc
    raise RuntimeError(f"Unsupported secret encryption mode: {encryption}")


def validate_secret_name(name: str) -> None:
    """Validate a secret name; raise ValueError when invalid."""
    if not isinstance(name, str) or not _NAME_RE.fullmatch(name):
        raise ValueError(
            "Secret name must be 1-64 characters using letters, digits, "
            "'_', '.' or '-'."
        )


def _row_to_meta(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "kind": row["kind"],
        "encryption": row["encryption"],
        "last4": row["last4"],
        "hint": row["hint"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "last_used_at": row["last_used_at"],
    }


def _append_audit(
    conn: Any,
    secret_name: str,
    action: str,
    metadata: Optional[Dict[str, Any]] = None,
    actor: str = "local_user",
) -> None:
    """Append a hash-chained audit event using the given connection."""
    created_at = _utc_now()
    metadata_json = json.dumps(
        metadata or {}, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    last = conn.execute(
        "SELECT entry_hash FROM vault_audit_events ORDER BY id DESC LIMIT 1"
    ).fetchone()
    prev_hash = last["entry_hash"] if last and last["entry_hash"] else ""
    material = prev_hash + secret_name + action + metadata_json + created_at
    entry_hash = hashlib.sha256(material.encode("utf-8")).hexdigest()
    conn.execute(
        """
        INSERT INTO vault_audit_events
            (secret_name, action, actor, metadata, prev_hash, entry_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            secret_name,
            action,
            actor,
            metadata_json,
            prev_hash,
            entry_hash,
            created_at,
        ),
    )


def set_secret(
    name: str, value: str, kind: str = "generic", hint: str = ""
) -> Dict[str, Any]:
    """Create or update a secret, returning masked metadata."""
    validate_secret_name(name)
    if kind not in _VALID_KINDS:
        raise ValueError(
            "Secret kind must be one of: " + ", ".join(sorted(_VALID_KINDS))
        )
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Secret value must not be empty")

    hint_text = (hint or "").strip()[:200] if isinstance(hint, str) else ""
    ciphertext, encryption = _encrypt_value(value)
    last4 = value[-4:]
    now = _utc_now()

    with transaction() as conn:
        existing = conn.execute(
            "SELECT id, created_at FROM vault_secrets WHERE name = ?", (name,)
        ).fetchone()
        if existing is not None:
            conn.execute(
                """
                UPDATE vault_secrets
                SET kind = ?, ciphertext = ?, encryption = ?, last4 = ?,
                    hint = ?, updated_at = ?
                WHERE name = ?
                """,
                (kind, ciphertext, encryption, last4, hint_text, now, name),
            )
            action = "updated"
        else:
            conn.execute(
                """
                INSERT INTO vault_secrets
                    (name, kind, ciphertext, encryption, last4, hint, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    name,
                    kind,
                    ciphertext,
                    encryption,
                    last4,
                    hint_text,
                    now,
                    now,
                ),
            )
            action = "created"
        _append_audit(
            conn,
            name,
            action,
            {"kind": kind, "last4": last4, "encryption": encryption},
        )

    meta = get_secret_meta(name)
    if meta is None:  # pragma: no cover - defensive
        raise RuntimeError("Secret could not be stored")
    return meta


def get_secret(name: str) -> Optional[str]:
    """Decrypt and return a secret value, auditing access. None if missing."""
    conn = get_connection()
    row = conn.execute(
        "SELECT name, ciphertext, encryption, last4 FROM vault_secrets WHERE name = ?",
        (name,),
    ).fetchone()
    if row is None:
        return None

    value = _decrypt_value(row["ciphertext"], row["encryption"])
    now = _utc_now()
    with transaction() as txn:
        txn.execute(
            "UPDATE vault_secrets SET last_used_at = ? WHERE name = ?",
            (now, name),
        )
        _append_audit(
            txn,
            name,
            "accessed",
            {"last4": row["last4"]},
        )
    return value


def get_secret_meta(name: str) -> Optional[Dict[str, Any]]:
    """Return masked metadata for a secret (never ciphertext/plaintext)."""
    conn = get_connection()
    row = conn.execute(
        """
        SELECT id, name, kind, encryption, last4, hint,
               created_at, updated_at, last_used_at
        FROM vault_secrets WHERE name = ?
        """,
        (name,),
    ).fetchone()
    return _row_to_meta(row) if row is not None else None


def list_secrets() -> List[Dict[str, Any]]:
    """List all secrets as masked metadata."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT id, name, kind, encryption, last4, hint,
               created_at, updated_at, last_used_at
        FROM vault_secrets
        ORDER BY name COLLATE NOCASE ASC
        """
    ).fetchall()
    return [_row_to_meta(row) for row in rows]


def delete_secret(name: str) -> bool:
    """Delete a secret and audit the deletion. Returns False if missing."""
    with transaction() as conn:
        row = conn.execute(
            "SELECT last4 FROM vault_secrets WHERE name = ?", (name,)
        ).fetchone()
        if row is None:
            return False
        conn.execute("DELETE FROM vault_secrets WHERE name = ?", (name,))
        _append_audit(conn, name, "deleted", {"last4": row["last4"]})
    return True


def list_audit_events(limit: int = 100) -> List[Dict[str, Any]]:
    """Return the most recent audit events (newest first)."""
    try:
        lim = int(limit)
    except (TypeError, ValueError):
        lim = 100
    lim = max(1, min(lim, 500))
    rows = get_connection().execute(
        """
        SELECT id, secret_name, action, actor, metadata, prev_hash,
               entry_hash, created_at
        FROM vault_audit_events
        ORDER BY id DESC
        LIMIT ?
        """,
        (lim,),
    ).fetchall()
    events: List[Dict[str, Any]] = []
    for row in rows:
        item = {key: row[key] for key in row.keys()}
        try:
            item["metadata"] = json.loads(item.get("metadata") or "{}")
        except Exception:
            item["metadata"] = {}
        events.append(item)
    return events
