"""Tests for the custom VPN (WireGuard control plane).

All tests use an isolated temporary database and mock the WireGuard binary —
no real tunnel is created, no elevation is required, and no network traffic
leaves the machine. Private keys must only ever exist in the Secrets Vault,
never in the vpn_peers table.
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database, get_current_version
from app.db.session import close_connection, get_connection
from app.services import secrets_vault
from main import app


@pytest.fixture()
def db(tmp_path, monkeypatch):
    db_path = tmp_path / "vpn_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield
    close_connection()


@pytest.fixture()
def client(db):
    with TestClient(app) as test_client:
        yield test_client


def test_schema_version_is_21(db):
    assert get_current_version() >= 21


def test_status_reports_not_installed_honestly(client, monkeypatch):
    monkeypatch.setattr("app.services.vpn_service.find_wireguard_exe", lambda: None)
    monkeypatch.setattr("app.services.vpn_service._is_tunnel_running", lambda iface: False)
    resp = client.get("/api/vpn/status")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["wireguard_installed"] is False
    assert data["tunnel_running"] is False
    assert "wireguard.com/install" in data["install_hint"]


def test_toggle_on_refused_when_wireguard_missing(client, monkeypatch):
    monkeypatch.setattr("app.services.vpn_service.find_wireguard_exe", lambda: None)
    resp = client.post("/api/vpn/toggle", json={"enabled": True})
    assert resp.status_code == 503
    assert resp.json()["detail"]["type"] == "wireguard_not_installed"


def test_peer_crud_and_key_privacy(client):
    resp = client.post("/api/vpn/peers", json={"name": "laptop"})
    assert resp.status_code == 201, resp.text
    peer = resp.json()
    assert peer["name"] == "laptop"
    assert peer["allowed_ips"] == "10.8.0.2/32"
    # Public key is a 44-char base64 X25519 key; private key must be in vault only.
    assert len(peer["public_key"]) == 44
    base64.b64decode(peer["public_key"], validate=True)
    assert secrets_vault.get_secret(f"vpn_peer_{peer['id']}_private_key")

    duplicate = client.post("/api/vpn/peers", json={"name": "laptop"})
    assert duplicate.status_code == 409

    second = client.post("/api/vpn/peers", json={"name": "phone"}).json()
    assert second["allowed_ips"] == "10.8.0.3/32"

    listed = client.get("/api/vpn/peers").json()
    assert listed["total"] == 2
    # DB must not contain any private key material.
    conn = get_connection()
    rows = conn.execute("SELECT public_key FROM vpn_peers").fetchall()
    priv = secrets_vault.get_secret(f"vpn_peer_{peer['id']}_private_key")
    assert all(r[0] != priv for r in rows)


def test_peer_config_contains_both_keys(client):
    peer = client.post("/api/vpn/peers", json={"name": "tablet"}).json()
    resp = client.get(f"/api/vpn/peers/{peer['id']}/config")
    assert resp.status_code == 200, resp.text
    text = resp.text
    assert "PrivateKey =" in text
    assert "PublicKey =" in text
    assert "AllowedIPs = 0.0.0.0/0, ::/0" in text
    assert client.get("/api/vpn/peers/9999/config").status_code == 404


def test_server_config_lists_enabled_peers_only(client):
    p1 = client.post("/api/vpn/peers", json={"name": "a"}).json()
    client.post("/api/vpn/peers", json={"name": "b"})
    client.patch(f"/api/vpn/peers/{p1['id']}", json={"enabled": False})
    text = client.get("/api/vpn/server-config").text
    assert "[Interface]" in text
    assert "ListenPort = 51820" in text
    # disabled peer's public key must not appear
    disabled = client.get("/api/vpn/peers").json()["peers"][0]
    assert disabled["public_key"] not in text


def test_toggle_on_invokes_wireguard_service(client, monkeypatch):
    calls: list[list[str]] = []

    def fake_run(args, **kwargs):
        class P:
            returncode = 0
            stdout = "ok"
            stderr = ""

        calls.append(args)
        return P()

    running = {"value": False}
    monkeypatch.setattr("app.services.vpn_service.find_wireguard_exe", lambda: r"C:\WireGuard\wireguard.exe")
    monkeypatch.setattr("app.services.vpn_service.subprocess.run", fake_run)
    monkeypatch.setattr(
        "app.services.vpn_service._is_tunnel_running",
        lambda iface: running["value"],
    )

    # ON: config file written, wireguard invoked, file cleaned up.
    resp = client.post("/api/vpn/toggle", json={"enabled": True})
    assert resp.status_code == 200, resp.text
    assert resp.json()["enabled_setting"] is True
    assert any(str(a).startswith("/installtunnelservice:") for a in calls[0])

    # OFF: uninstall invoked.
    resp = client.post("/api/vpn/toggle", json={"enabled": False})
    assert resp.status_code == 200, resp.text
    assert resp.json()["enabled_setting"] is False
    assert any(str(a).startswith("/uninstalltunnelservice:") for a in calls[1])


def test_delete_peer_removes_vault_key(client):
    peer = client.post("/api/vpn/peers", json={"name": "gone"}).json()
    secret_name = f"vpn_peer_{peer['id']}_private_key"
    assert secrets_vault.get_secret(secret_name)
    resp = client.delete(f"/api/vpn/peers/{peer['id']}")
    assert resp.status_code == 200
    assert secrets_vault.get_secret(secret_name) is None
    assert client.get("/api/vpn/peers").json()["total"] == 0
