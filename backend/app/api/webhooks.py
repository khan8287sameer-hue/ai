"""Webhooks API: webhook endpoint management and delivery."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import webhook_service

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class WebhookEndpointCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    url: str = Field(..., min_length=1, max_length=500)
    event_types: List[str] = Field(default_factory=lambda: ["*"])
    secret: str = Field("", max_length=256)
    enabled: bool = True


class WebhookEndpointUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    url: Optional[str] = Field(None, min_length=1, max_length=500)
    event_types: Optional[List[str]] = None
    secret: Optional[str] = Field(None, max_length=256)
    enabled: Optional[bool] = None


class WebhookDeliveryRequest(BaseModel):
    endpoint_id: int = Field(..., ge=1)
    event_type: str = Field(..., min_length=1, max_length=100)
    payload: Dict[str, Any] = Field(default_factory=dict)
    async_delivery: bool = True


# ---------------------------------------------------------------------------
# Webhook Endpoints CRUD
# ---------------------------------------------------------------------------

@router.post(
    "/endpoints",
    status_code=status.HTTP_201_CREATED,
    summary="Create a webhook endpoint",
)
def create_webhook_endpoint(payload: WebhookEndpointCreate) -> Dict[str, Any]:
    try:
        return webhook_service.create_webhook_endpoint(
            name=payload.name,
            url=payload.url,
            event_types=payload.event_types,
            secret=payload.secret,
            enabled=payload.enabled,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/endpoints", summary="List webhook endpoints")
def list_webhook_endpoints(enabled: Optional[bool] = None) -> List[Dict[str, Any]]:
    return webhook_service.list_webhook_endpoints(enabled=enabled)


@router.get("/endpoints/{endpoint_id}", summary="Get a webhook endpoint (secret masked)")
def get_webhook_endpoint(endpoint_id: int) -> Dict[str, Any]:
    endpoint = webhook_service.get_webhook_endpoint(endpoint_id)
    if endpoint is None:
        raise HTTPException(status_code=404, detail={"detail": "Endpoint not found", "type": "not_found"})
    return endpoint


@router.patch("/endpoints/{endpoint_id}", summary="Update a webhook endpoint")
def update_webhook_endpoint(endpoint_id: int, payload: WebhookEndpointUpdate) -> Dict[str, Any]:
    try:
        data = {k: v for k, v in payload.model_dump().items() if v is not None}
        updated = webhook_service.update_webhook_endpoint(endpoint_id, data)
        if updated is None:
            raise HTTPException(status_code=404, detail={"detail": "Endpoint not found", "type": "not_found"})
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.delete("/endpoints/{endpoint_id}", summary="Delete a webhook endpoint")
def delete_webhook_endpoint(endpoint_id: int) -> Dict[str, Any]:
    if not webhook_service.delete_webhook_endpoint(endpoint_id):
        raise HTTPException(status_code=404, detail={"detail": "Endpoint not found", "type": "not_found"})
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Delivery
# ---------------------------------------------------------------------------

@router.post("/deliver", summary="Deliver a webhook event")
def deliver_webhook(payload: WebhookDeliveryRequest) -> Dict[str, Any]:
    try:
        return webhook_service.deliver_webhook(
            endpoint_id=payload.endpoint_id,
            event_type=payload.event_type,
            payload=payload.payload,
            async_delivery=payload.async_delivery,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/deliveries", summary="List webhook delivery history")
def list_webhook_deliveries(
    endpoint_id: Optional[int] = None,
    event_type: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return webhook_service.list_webhook_deliveries(
        endpoint_id=endpoint_id, event_type=event_type, limit=limit, offset=offset
    )