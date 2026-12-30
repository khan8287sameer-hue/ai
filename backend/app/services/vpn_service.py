"""Custom VPN service (WireGuard-based control plane).

elevyn.log manages WireGuard peers and generates standard WireGuard
configuration files. Cryptography is never hand-rolled: Curve25519 keys come
from the `cryptography` library (X25519), and the tunnel itself is created by
the official WireGuard for Windows service (`wireguard.exe
/installtunnelservice`), which elevyn invokes only after explicit user
confirmation in the UI. Private keys live exclusively in the encrypted
Secrets Vault; the database stores public keys only.

If WireGuard is not installed, status reports that honestly (with manual
install instructions) and toggling is refused — elevyn never downloads or
installs drivers itself.
"""

from __future__ import annotations

import base64
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any, Optional

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from app.db import repositories
from app.services import secrets_vault

SERVER_SECRET_NAME = "vpn_server_private_key"
DEFAULT_INTERFACE = "elevyn"


class VpnError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "vpn_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


# ---------------------------------------------------------------------------
# Key handling
# ---------------------------------------------------------------------------


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _generate_keypair() -> tuple[str, str]:
    """Return (private_b64, public_b64) for a fresh X25519 keypair."""
    key = X25519PrivateKey.generate()
    priv = key.private_bytes(
        serialization.Encoding.Raw,
        serialization.PrivateFormat.Raw,
        serialization.NoEncryption(),
    )
    pub = key.public_key().public_bytes(
        serialization.Encoding.Raw,
        serialization.PublicFormat.Raw,
    )
    return _b64(priv), _b64(pub)


def _public_from_private(private_b64: str) -> str:
    raw = base64.b64decode(private_b64)
    key = X25519PrivateKey.from_private_bytes(raw)
    pub = key.public_key().public_bytes(
        serialization.Encoding.Raw,
        serialization.PublicFormat.Raw,
    )
    return _b64(pub)


def _peer_secret_name(peer_id: int) -> str:
    return f"vpn_peer_{peer_id}_private_key"


def ensure_server_keypair() -> str:
    """Return the server public key, generating+storing the private key in
    the vault on first use."""
    existing = secrets_vault.get_secret(SERVER_SECRET_NAME)
    if existing:
        return _public_from_private(existing)
    priv, pub = _generate_keypair()
    secrets_vault.set_secret(SERVER_SECRET_NAME, priv, kind="api_key", hint="elevyn VPN server key")
    return pub


# ---------------------------------------------------------------------------
# Settings helpers
# ---------------------------------------------------------------------------


def _setting(key: str, default: str) -> str:
    try:
        val = repositories.get_setting(key)
    except Exception:
        val = None
    return str(val) if val else default


def get_vpn_settings() -> dict[str, str]:
    return {
        "interface": _setting("vpn_interface", DEFAULT_INTERFACE),
        "listen_port": _setting("vpn_listen_port", "51820"),
        "address": _setting("vpn_address", "10.8.0.1/24"),
        "dns": _setting("vpn_dns", "1.1.1.1"),
        "public_endpoint": _setting("vpn_public_endpoint", ""),
        "enabled": _setting("vpn_enabled", "false"),
    }


def _set_setting(key: str, value: str) -> None:
    repositories.set_setting(key, value)


# ---------------------------------------------------------------------------
# WireGuard detection / status
# ---------------------------------------------------------------------------


def find_wireguard_exe() -> Optional[str]:
    """Locate wireguard.exe (PATH first, then standard install dirs)."""
    found = shutil.which("wireguard")
    if found:
        return found
    candidates = [
        r"C:\Program Files\WireGuard\wireguard.exe",
        r"C:\Program Files (x86)\WireGuard\wireguard.exe",
    ]
    for cand in candidates:
        if Path(cand).exists():
            return cand
    return None


def _is_tunnel_running(interface: str) -> bool:
    """Check the WireGuardTunnel$<interface> service state via sc.exe."""
    service = f"WireGuardTunnel${interface}"
    try:
        proc = subprocess.run(
            ["sc.exe", "query", service],
            capture_output=True,
            text=True,
            timeout=10,
            shell=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return proc.returncode == 0 and "RUNNING" in (proc.stdout or "").upper()


def get_status() -> dict[str, Any]:
    cfg = get_vpn_settings()
    exe = find_wireguard_exe()
    installed = exe is not None
    running = _is_tunnel_running(cfg["interface"]) if installed else False
    try:
        server_pub = ensure_server_keypair()
    except Exception:
        server_pub = ""
    conn = repositories.get_connection()
    peer_count = conn.execute("SELECT COUNT(*) FROM vpn_peers").fetchone()[0]
    return {
        "enabled_setting": cfg["enabled"] == "true",
        "wireguard_installed": installed,
        "wireguard_path": exe or "",
        "tunnel_running": running,
        "interface": cfg["interface"],
        "listen_port": cfg["listen_port"],
        "address": cfg["address"],
        "dns": cfg["dns"],
        "public_endpoint": cfg["public_endpoint"],
        "server_public_key": server_pub,
        "peer_count": peer_count,
        "install_hint": (
            "Install WireGuard for Windows from https://www.wireguard.com/install/, "
            "then use the dashboard toggle. elevyn never downloads drivers itself."
            if not installed
            else ""
        ),
    }


# ---------------------------------------------------------------------------
# Config generation
# ---------------------------------------------------------------------------


def _enabled_peers() -> list[dict[str, Any]]:
    conn = repositories.get_connection()
    rows = conn.execute(
        "SELECT * FROM vpn_peers WHERE enabled = 1 ORDER BY id"
    ).fetchall()
    return [{k: r[k] for k in r.keys()} for r in rows]


def build_server_config() -> str:
    cfg = get_vpn_settings()
    priv = secrets_vault.get_secret(SERVER_SECRET_NAME)
    if not priv:
        ensure_server_keypair()
        priv = secrets_vault.get_secret(SERVER_SECRET_NAME)
    lines = [
        "[Interface]",
        f"Address = {cfg['address']}",
        f"ListenPort = {cfg['listen_port']}",
        f"PrivateKey = {priv}",
        "",
    ]
    for peer in _enabled_peers():
        lines.append("[Peer]")
        lines.append(f"# {peer['name']}")
        lines.append(f"PublicKey = {peer['public_key']}")
        lines.append(f"AllowedIPs = {peer['allowed_ips']}")
        lines.append("")
    return "\n".join(lines)


def build_peer_config(peer_id: int) -> str:
    cfg = get_vpn_settings()
    conn = repositories.get_connection()
    row = conn.execute("SELECT * FROM vpn_peers WHERE id = ?", (peer_id,)).fetchone()
    if row is None:
        raise VpnError("Peer not found", 404, "peer_not_found")
    peer = {k: row[k] for k in row.keys()}
    priv = secrets_vault.get_secret(_peer_secret_name(peer_id))
    if not priv:
        raise VpnError("Peer private key missing from vault", 503, "key_missing")
    server_pub = ensure_server_keypair()
    endpoint = peer["endpoint"] or cfg["public_endpoint"]
    # Peer address: first usable host inside AllowedIPs network is the peer's
    # own /32 entry; UI shows the peer AllowedIPs as its tunnel address.
    lines = [
        "[Interface]",
        f"Address = {peer['allowed_ips']}",
        f"PrivateKey = {priv}",
        f"DNS = {cfg['dns']}",
        "",
        "[Peer]",
        f"# elevyn VPN server ({cfg['interface']})",
        f"PublicKey = {server_pub}",
    ]
    if endpoint:
        lines.append(f"Endpoint = {endpoint}")
    lines.append("AllowedIPs = 0.0.0.0/0, ::/0")
    keepalive = peer.get("persistent_keepalive") or 25
    lines.append(f"PersistentKeepalive = {keepalive}")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# Peer CRUD
# ---------------------------------------------------------------------------


def list_peers() -> list[dict[str, Any]]:
    conn = repositories.get_connection()
    rows = conn.execute("SELECT * FROM vpn_peers ORDER BY id").fetchall()
    peers = []
    for r in rows:
        d = {k: r[k] for k in r.keys()}
        d["enabled"] = bool(d["enabled"])
        d["has_private_key"] = secrets_vault.get_secret(_peer_secret_name(d["id"])) is not None
        peers.append(d)
    return peers


def create_peer(name: str, allowed_ips: str = "", endpoint: str = "", persistent_keepalive: int = 25) -> dict[str, Any]:
    name = (name or "").strip()
    if not name:
        raise VpnError("Peer name is required", 400, "invalid_name")
    conn = repositories.get_connection()
    existing = conn.execute("SELECT id FROM vpn_peers WHERE name = ?", (name,)).fetchone()
    if existing:
        raise VpnError("A peer with this name already exists", 409, "duplicate_peer")
    if not allowed_ips:
        # Default: next free /32 inside 10.8.0.0/24 builder-side.
        used = {r[0] for r in conn.execute("SELECT allowed_ips FROM vpn_peers").fetchall()}
        n = 2
        while f"10.8.0.{n}/32" in used:
            n += 1
        allowed_ips = f"10.8.0.{n}/32"
    priv, pub = _generate_keypair()
    cur = conn.execute(
        "INSERT INTO vpn_peers (name, public_key, allowed_ips, endpoint, persistent_keepalive) VALUES (?, ?, ?, ?, ?)",
        (name, pub, allowed_ips, endpoint, int(persistent_keepalive)),
    )
    conn.commit()
    peer_id = int(cur.lastrowid)
    secrets_vault.set_secret(_peer_secret_name(peer_id), priv, kind="api_key", hint=f"elevyn VPN peer {name}")
    return get_peer(peer_id)


def get_peer(peer_id: int) -> dict[str, Any]:
    conn = repositories.get_connection()
    row = conn.execute("SELECT * FROM vpn_peers WHERE id = ?", (peer_id,)).fetchone()
    if row is None:
        raise VpnError("Peer not found", 404, "peer_not_found")
    d = {k: row[k] for k in row.keys()}
    d["enabled"] = bool(d["enabled"])
    return d


def update_peer(peer_id: int, **fields: Any) -> dict[str, Any]:
    allowed = {"name", "allowed_ips", "endpoint", "persistent_keepalive", "enabled"}
    updates = {k: v for k, v in fields.items() if k in allowed and v is not None}
    if not updates:
        raise VpnError("No fields to update", 400, "no_fields")
    sets, params = [], []
    for k, v in updates.items():
        sets.append(f"{k} = ?")
        params.append(int(v) if k == "enabled" else v)
    params.append(peer_id)
    conn = repositories.get_connection()
    try:
        conn.execute(
            f"UPDATE vpn_peers SET {', '.join(sets)}, updated_at = datetime('now') WHERE id = ?",
            params,
        )
        conn.commit()
    except Exception as exc:
        if "UNIQUE" in str(exc):
            raise VpnError("A peer with this name already exists", 409, "duplicate_peer") from exc
        raise
    return get_peer(peer_id)


def delete_peer(peer_id: int) -> bool:
    conn = repositories.get_connection()
    row = conn.execute("SELECT id FROM vpn_peers WHERE id = ?", (peer_id,)).fetchone()
    if row is None:
        return False
    conn.execute("DELETE FROM vpn_peers WHERE id = ?", (peer_id,))
    conn.commit()
    secrets_vault.delete_secret(_peer_secret_name(peer_id))
    return True


# ---------------------------------------------------------------------------
# Tunnel on/off (WireGuard for Windows service)
# ---------------------------------------------------------------------------


def _run_wireguard(args: list[str], timeout: int = 180) -> tuple[int, str]:
    exe = find_wireguard_exe()
    if not exe:
        raise VpnError(
            "WireGuard for Windows is not installed. Install it from "
            "https://www.wireguard.com/install/ and try again.",
            503,
            "wireguard_not_installed",
        )
    try:
        proc = subprocess.run(
            [exe, *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            shell=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise VpnError("WireGuard command timed out (elevation prompt cancelled?)", 504, "timeout") from exc
    except OSError as exc:
        raise VpnError(f"Failed to run WireGuard: {exc}", 500, "exec_failed") from exc
    output = ((proc.stdout or "") + (proc.stderr or "")).strip()
    return proc.returncode, output


def set_tunnel_enabled(enabled: bool) -> dict[str, Any]:
    """Install/uninstall the elevyn tunnel service. Requires the user's
    explicit confirmation in the UI (UAC prompt will also appear)."""
    cfg = get_vpn_settings()
    iface = cfg["interface"]
    if enabled:
        config_text = build_server_config()
        workspace = Path(__file__).resolve().parents[2] / "workspace" / "vpn"
        workspace.mkdir(parents=True, exist_ok=True)
        conf_path = workspace / f"{iface}.conf"
        conf_path.write_text(config_text, encoding="utf-8")
        try:
            code, output = _run_wireguard([f"/installtunnelservice:{conf_path}"])
            if code != 0:
                raise VpnError(
                    f"WireGuard tunnel install failed (exit {code}): {output[-400:]}",
                    500,
                    "install_failed",
                )
        finally:
            try:
                conf_path.unlink(missing_ok=True)
            except OSError:
                pass
        _set_setting("vpn_enabled", "true")
    else:
        code, output = _run_wireguard([f"/uninstalltunnelservice:{iface}"])
        if code != 0 and _is_tunnel_running(iface):
            raise VpnError(
                f"WireGuard tunnel uninstall failed (exit {code}): {output[-400:]}",
                500,
                "uninstall_failed",
            )
        _set_setting("vpn_enabled", "false")
    return get_status()
