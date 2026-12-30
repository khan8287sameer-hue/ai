"""Custom VPN (WireGuard control plane) API routes.

Manages VPN peers, generates WireGuard configs, and toggles the local tunnel
service through the official WireGuard for Windows CLI. Private keys are
returned only in a peer's own config download (local, loopback API) and are
stored encrypted in the Secrets Vault — never in the database.
"""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, Field

from app.services import vpn_service

router = APIRouter()


def _http_error(status_code: int, message: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": message, "type": code},
    )


def _raise_service_error(exc: Exception) -> None:
    if isinstance(exc, vpn_service.VpnError):
        raise _http_error(exc.status_code, exc.message, exc.code) from exc
    raise exc


class PeerCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    allowed_ips: str = Field(default="")
    endpoint: str = Field(default="")
    persistent_keepalive: int = Field(default=25, ge=0, le=3600)


class PeerUpdate(BaseModel):
    name: Optional[str] = None
    allowed_ips: Optional[str] = None
    endpoint: Optional[str] = None
    persistent_keepalive: Optional[int] = None
    enabled: Optional[bool] = None


class ToggleRequest(BaseModel):
    enabled: bool


@router.get("/vpn/status", summary="VPN status")
def vpn_status() -> dict[str, Any]:
    return vpn_service.get_status()


@router.post("/vpn/toggle", summary="Turn the VPN tunnel on or off")
def vpn_toggle(payload: ToggleRequest) -> dict[str, Any]:
    try:
        return vpn_service.set_tunnel_enabled(payload.enabled)
    except vpn_service.VpnError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code) from exc


@router.get("/vpn/peers", summary="List VPN peers")
def list_peers() -> dict[str, Any]:
    peers = vpn_service.list_peers()
    return {"peers": peers, "total": len(peers)}


@router.post("/vpn/peers", status_code=status.HTTP_201_CREATED, summary="Create a VPN peer")
def create_peer(payload: PeerCreate) -> dict[str, Any]:
    try:
        return vpn_service.create_peer(
            payload.name,
            payload.allowed_ips,
            payload.endpoint,
            payload.persistent_keepalive,
        )
    except vpn_service.VpnError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code) from exc


@router.patch("/vpn/peers/{peer_id}", summary="Update a VPN peer")
def update_peer(peer_id: int, payload: PeerUpdate) -> dict[str, Any]:
    try:
        return vpn_service.update_peer(peer_id, **payload.model_dump(exclude_none=True))
    except vpn_service.VpnError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code) from exc


@router.delete("/vpn/peers/{peer_id}", summary="Delete a VPN peer")
def delete_peer(peer_id: int) -> dict[str, Any]:
    if not vpn_service.delete_peer(peer_id):
        raise _http_error(404, "Peer not found", "peer_not_found")
    return {"deleted": True, "id": peer_id}


@router.get("/vpn/peers/{peer_id}/config", summary="Download a peer's WireGuard config")
def peer_config(peer_id: int) -> Response:
    try:
        text = vpn_service.build_peer_config(peer_id)
        peer = vpn_service.get_peer(peer_id)
    except vpn_service.VpnError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code) from exc
    filename = f"elevyn-vpn-{peer['name']}.conf".replace(" ", "-")
    return Response(
        content=text,
        media_type="text/plain",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/vpn/server-config", summary="Download the server WireGuard config")
def server_config() -> Response:
    text = vpn_service.build_server_config()
    return Response(
        content=text,
        media_type="text/plain",
        headers={"Content-Disposition": 'attachment; filename="elevyn-vpn-server.conf"'},
    )
