"""Conversation management API routes."""

import json
import uuid
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.core.config import settings
from app.db import repositories
from app.models.ai import ChatRequest, ChatMessage, StopRequest
from app.models.database import (
    ConversationCreate,
    ConversationListResponse,
    ConversationResponse,
    ConversationUpdate,
    MessageCreate,
    MessageListResponse,
    MessageResponse,
)
from app.services.ai.ollama_service import (
    OllamaService,
    OllamaServiceError,
    OllamaConnectionError,
    OllamaModelNotFoundError,
)

router = APIRouter()

_service: OllamaService | None = None


def _get_service() -> OllamaService:
    global _service
    if _service is None:
        _service = OllamaService()
    return _service


def _get_default_model() -> str:
    return settings.DEFAULT_MODEL or "qwen3.5:4b"


# ---------------------------------------------------------------------------
# Conversation CRUD
# ---------------------------------------------------------------------------

@router.get(
    "/conversations",
    response_model=ConversationListResponse,
    summary="List conversations",
    description="List all conversations, optionally filtered by project.",
)
async def list_conversations(
    project_id: Optional[int] = Query(None, description="Filter by project ID"),
    include_archived: bool = Query(False, description="Include archived conversations"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List conversations ordered by updated_at DESC."""
    rows = repositories.list_conversations(
        project_id=project_id,
        include_archived=include_archived,
        limit=limit,
        offset=offset,
    )
    return {
        "conversations": rows,
        "total": len(rows),
    }


@router.post(
    "/conversations",
    response_model=ConversationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a conversation",
    description="Create a new conversation, optionally within a project.",
)
async def create_conversation(conv: ConversationCreate):
    """Create a new conversation."""
    # Validate project exists if provided
    if conv.project_id is not None:
        project = repositories.get_project(conv.project_id)
        if project is None:
            raise HTTPException(
                status_code=404,
                detail={"detail": "Project not found", "type": "not_found"},
            )
        model = conv.model or project.get("default_model") or _get_default_model()
    else:
        model = conv.model or _get_default_model()

    return repositories.create_conversation(
        title=conv.title,
        model=model,
        project_id=conv.project_id,
    )


@router.get(
    "/conversations/{conversation_id}",
    response_model=ConversationResponse,
    summary="Get a conversation",
    description="Get a single conversation by ID.",
)
async def get_conversation(conversation_id: int):
    """Get a conversation by ID."""
    conv = repositories.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Conversation not found", "type": "not_found"},
        )
    return conv


@router.patch(
    "/conversations/{conversation_id}",
    response_model=ConversationResponse,
    summary="Update a conversation",
    description="Rename, change model, or archive/restore a conversation.",
)
async def update_conversation(conversation_id: int, update: ConversationUpdate):
    """Update a conversation."""
    conv = repositories.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Conversation not found", "type": "not_found"},
        )
    return repositories.update_conversation(
        conversation_id=conversation_id,
        title=update.title,
        model=update.model,
        archived=update.archived,
    )


@router.delete(
    "/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a conversation",
    description="Delete a conversation and all its messages.",
)
async def delete_conversation(conversation_id: int):
    """Delete a conversation."""
    success = repositories.delete_conversation(conversation_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Conversation not found", "type": "not_found"},
        )
    return None


# ---------------------------------------------------------------------------
# Messages
# ---------------------------------------------------------------------------

@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=MessageListResponse,
    summary="List messages",
    description="List messages for a conversation, oldest first.",
)
async def list_messages(
    conversation_id: int,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """List messages for a conversation."""
    # Verify conversation exists
    conv = repositories.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Conversation not found", "type": "not_found"},
        )
    rows = repositories.list_messages(
        conversation_id=conversation_id,
        limit=limit,
        offset=offset,
    )
    return {"messages": rows, "total": len(rows)}


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Send a message",
    description="Send a user message and start streaming the assistant response.",
)
async def send_message(conversation_id: int, chat_request: ChatRequest):
    """Send a message and stream the assistant response.

    This endpoint:
    1. Validates the conversation exists
    2. Stores the user message
    3. Streams the assistant response via SSE
    4. Persists the completed assistant response
    """
    # Verify conversation exists
    conv = repositories.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Conversation not found", "type": "not_found"},
        )

    # Check idempotency - if request_id already used, return existing message
    if chat_request.request_id:
        existing = repositories.get_message_by_request_id(chat_request.request_id)
        if existing:
            return existing

    # Validate model
    service = _get_service()
    try:
        models_response = await service.list_models()
        model_names = [m.name for m in models_response.models]
        if chat_request.model not in model_names:
            raise HTTPException(
                status_code=400,
                detail={
                    "detail": f"Model '{chat_request.model}' is not installed.",
                    "type": "model_not_found",
                },
            )
    except OllamaConnectionError:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": "Ollama is not available.",
                "type": "connection_error",
            },
        )

    # Store user message
    user_msg = repositories.create_message(
        conversation_id=conversation_id,
        role="user",
        content=chat_request.messages[-1].content,
        model=chat_request.model,
        request_id=chat_request.request_id,
        status="completed",
    )

    # Create assistant message placeholder (streaming)
    assistant_msg = repositories.create_message(
        conversation_id=conversation_id,
        role="assistant",
        content="",
        model=chat_request.model,
        request_id=f"{chat_request.request_id}-assistant",
        status="streaming",
        generation_metadata={
            "temperature": chat_request.temperature,
            "context_length": chat_request.context_length,
            "max_tokens": chat_request.max_tokens,
        },
    )

    # Build message history for Ollama
    messages = [
        {"role": m.role, "content": m.content}
        for m in chat_request.messages
    ]

    return {
        "user_message": user_msg,
        "assistant_message_id": assistant_msg["id"],
        "request_id": chat_request.request_id,
        "stream_url": f"/api/conversations/{conversation_id}/messages/stream",
    }


@router.post(
    "/conversations/{conversation_id}/messages/stream",
    summary="Stream assistant response",
    description="Server-sent events endpoint for streaming assistant responses.",
)
async def stream_message(conversation_id: int, chat_request: ChatRequest):
    """Stream the assistant response via SSE."""
    from fastapi.responses import StreamingResponse

    # Verify conversation exists
    conv = repositories.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Conversation not found", "type": "not_found"},
        )

    service = _get_service()
    request_id = chat_request.request_id or str(uuid.uuid4())

    # Check idempotency
    if repositories.get_message_by_request_id(request_id):
        raise HTTPException(
            status_code=409,
            detail={"detail": "Request already processed", "type": "duplicate_request"},
        )

    # Store user message if not already stored
    user_msg = repositories.create_message(
        conversation_id=conversation_id,
        role="user",
        content=chat_request.messages[-1].content,
        model=chat_request.model,
        request_id=request_id,
        status="completed",
    )

    # Create assistant placeholder
    assistant_msg = repositories.create_message(
        conversation_id=conversation_id,
        role="assistant",
        content="",
        model=chat_request.model,
        request_id=f"{request_id}-assistant",
        status="streaming",
        generation_metadata={
            "temperature": chat_request.temperature,
            "context_length": chat_request.context_length,
            "max_tokens": chat_request.max_tokens,
        },
    )

    messages = [
        {"role": m.role, "content": m.content}
        for m in chat_request.messages
    ]

    async def event_generator():
        accumulated = ""
        try:
            async for chunk in service.chat(
                model=chat_request.model,
                messages=messages,
                temperature=chat_request.temperature,
                context_length=chat_request.context_length,
                max_tokens=chat_request.max_tokens,
                stream=True,
                request_id=request_id,
            ):
                if "message" in chunk and "content" in chunk["message"]:
                    content = chunk["message"]["content"]
                    done = chunk.get("done", False)
                    accumulated += content
                    # Update the assistant message incrementally
                    repositories.update_message(
                        assistant_msg["id"],
                        content=accumulated,
                        status="streaming",
                    )
                    data = {
                        "content": content,
                        "done": done,
                        "model": chunk.get("model", chat_request.model),
                        "message_id": assistant_msg["id"],
                    }
                    yield f"data: {json.dumps(data)}\n\n"
                    if done:
                        # Mark assistant message as completed
                        repositories.update_message(
                            assistant_msg["id"],
                            status="completed",
                        )
                        repositories.increment_message_count(conversation_id)
                        break
                elif chunk.get("done"):
                    repositories.update_message(
                        assistant_msg["id"],
                        status="completed",
                    )
                    repositories.increment_message_count(conversation_id)
                    yield f"data: {json.dumps({'done': True, 'model': chat_request.model})}\n\n"
                    break
        except OllamaModelNotFoundError as exc:
            repositories.mark_message_error(assistant_msg["id"])
            yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"
        except OllamaConnectionError as exc:
            repositories.mark_message_error(assistant_msg["id"])
            yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"
        except OllamaServiceError as exc:
            repositories.mark_message_error(assistant_msg["id"])
            yield f"data: {json.dumps({'error': exc.message, 'done': True})}\n\n"
        except Exception as exc:
            repositories.mark_message_error(assistant_msg["id"])
            yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/conversations/{conversation_id}/messages/stop",
    summary="Stop message generation",
    description="Stop an active streaming generation for a conversation.",
)
async def stop_message(conversation_id: int, stop_request: StopRequest):
    """Stop an active generation."""
    service = _get_service()
    try:
        stopped = await service.stop_stream(stop_request.request_id)
        # Mark the assistant message as stopped
        # Find the streaming message for this request
        msg = repositories.get_message_by_request_id(f"{stop_request.request_id}-assistant")
        if msg:
            repositories.mark_message_stopped(msg["id"])
        return {
            "stopped": stopped,
            "message": "Generation stop requested.",
        }
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={
                "detail": f"Failed to stop generation: {str(exc)}",
                "type": "server_error",
            },
        )
