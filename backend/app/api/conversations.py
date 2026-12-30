"""Conversation management API routes."""

import asyncio
import json
import uuid
from typing import List, Optional, Set

from fastapi import APIRouter, HTTPException, Query, status

from app.core.config import settings
from app.db import repositories
from app.models.ai import ChatRequest, ChatMessage, StopRequest

# Optional RAG context injection. Imported lazily so chat never depends on the
# knowledge module being fully wired, and failures fall back to plain chat.
def _get_rag_service():
    try:
        from app.services import rag_service
        return rag_service
    except Exception:
        return None


def _rag_enabled() -> bool:
    try:
        return (
            repositories.get_all_settings().get("rag_enabled", "true") == "true"
        )
    except Exception:
        return False


def _rag_top_k() -> int:
    try:
        return int(repositories.get_all_settings().get("rag_top_k", "5"))
    except Exception:
        return 5


async def _with_rag_context(
    query: str, messages: list[dict]
) -> list[dict]:
    """Prepend retrieved knowledge as a system message when RAG is enabled.

    Returns the (possibly unchanged) messages list. Never raises — on any
    failure (RAG unavailable, no results, import error) it returns the
    original messages so chat keeps working honestly.
    """
    if not _rag_enabled():
        return messages
    rag = _get_rag_service()
    if rag is None:
        return messages
    try:
        context = await rag.build_context(
            query=query, top_k=_rag_top_k(), max_chars=4000
        )
    except Exception:
        return messages
    if not context or not context.get("used"):
        return messages
    sources = context.get("sources", []) or []
    source_lines = []
    for s in sources:
        source_lines.append(
            f"  [{s.get('index')}] {s.get('title')} "
            f"(document #{s.get('document_id')}, chunk {s.get('chunk_index')}, "
            f"source: {s.get('source')})"
        )
    system_message = {
        "role": "system",
        "content": (
            "You are a helpful assistant. Use the following retrieved "
            "knowledge from the local knowledge base to answer the user's "
            "question. Only use it when relevant; cite sources by their "
            "bracketed numbers when you do. If the knowledge base does not "
            "contain the answer, say so and answer from your own knowledge.\n\n"
            "Retrieved knowledge:\n" + context.get("context", "") + "\n\n"
            "Sources:\n" + "\n".join(source_lines)
        ),
    }
    return [system_message, *messages]
from app.models.database import (
    ConversationCreate,
    ConversationListResponse,
    ConversationResponse,
    ConversationUpdate,
    MessageCreate,
    MessageListResponse,
    MessageResponse,
    SendMessageResponse,
)
from app.services.ai import provider_gateway
from app.services.ai.ollama_service import (
    OllamaService,
    OllamaServiceError,
    OllamaConnectionError,
    OllamaModelNotFoundError,
)

router = APIRouter()

_service: OllamaService | None = None

# Request IDs for which a stop was requested while the assistant message was
# still streaming. Used to distinguish a user-initiated stop from an upstream
# error so the persisted message status is recorded correctly.
_stop_requests: Set[str] = set()


def _get_service() -> OllamaService:
    global _service
    if _service is None:
        _service = OllamaService()
    return _service


async def _validate_provider_or_http(provider_id: int) -> dict:
    """Resolve a provider for chat requests, mapping errors to HTTP codes."""
    try:
        return await provider_gateway.resolve_provider(provider_id)
    except provider_gateway.ProviderError as exc:
        code = exc.code or "provider_error"
        if code == "provider_not_found":
            status_code = 404
        elif code == "vault_unavailable":
            status_code = 503
        else:
            status_code = 400
        raise HTTPException(
            status_code=status_code,
            detail={"detail": exc.message, "type": code},
        ) from exc


def _get_default_model() -> str:
    """Active model from persisted settings (falls back to env default)."""
    try:
        stored = repositories.get_setting("default_model")
        if stored and str(stored).strip():
            return str(stored).strip()
    except Exception:
        pass
    return settings.DEFAULT_MODEL or "qwen3.5:4b"


def _thinking_enabled() -> bool:
    """Return whether reasoning-model thinking is enabled in settings.

    Disabled by default: hidden thinking tokens are not shown in the UI and
    can stall or exhaust the reply budget on CPU-only local runtimes.
    """
    try:
        return (
            repositories.get_all_settings().get("thinking_enabled", "false")
            == "true"
        )
    except Exception:
        return False


def _with_memory_context(
    conversation: dict,
    messages: list[dict],
    max_memories: int = 5,
) -> list[dict]:
    """Prepend locally stored memories to the Ollama prompt when enabled.

    Retrieval is controlled by the ``memory_retrieval_enabled`` application
    setting. Global memories plus project-scoped memories (when the
    conversation belongs to a project) are included, ordered by importance.
    """
    try:
        settings_dict = repositories.get_all_settings()
        if settings_dict.get("memory_retrieval_enabled", "true") != "true":
            return messages
        memories = repositories.list_memory_entries(
            project_id=conversation.get("project_id"),
            limit=max_memories,
        )
    except Exception:
        return messages

    lines = [
        f"- [{m.get('category', 'fact')}] {m.get('content', '')}"
        for m in memories
        if (m.get("content") or "").strip()
    ]
    if not lines:
        return messages

    system_message = {
        "role": "system",
        "content": (
            "The user has saved the following local memories. Use them only "
            "when relevant to the conversation:\n" + "\n".join(lines)
        ),
    }
    return [system_message, *messages]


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
    response_model=SendMessageResponse,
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

    # Validate model / provider
    if chat_request.provider_id is None:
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
    else:
        await _validate_provider_or_http(chat_request.provider_id)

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

    repositories.refresh_message_count(conversation_id)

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

    # Validate hosted/configured provider before persisting any messages.
    if chat_request.provider_id is not None:
        await _validate_provider_or_http(chat_request.provider_id)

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

    # Persist the accurate message count (user + assistant placeholder).
    repositories.refresh_message_count(conversation_id)

    messages = [
        {"role": m.role, "content": m.content}
        for m in chat_request.messages
    ]
    messages = _with_memory_context(conv, messages)
    # Inject retrieved knowledge base context as a system message when RAG
    # is enabled. Query is the latest user turn.
    rag_query = chat_request.messages[-1].content if chat_request.messages else ""
    messages = await _with_rag_context(rag_query, messages)
    assistant_id = assistant_msg["id"]

    async def event_generator():
        accumulated = ""
        completed = False
        stopped_seen = False

        def stopped_event() -> str:
            return f"data: {json.dumps({'stopped': True, 'done': True, 'message_id': assistant_id})}\n\n"

        try:
            if chat_request.provider_id is None:
                stream_iter = service.chat(
                    model=chat_request.model,
                    messages=messages,
                    temperature=chat_request.temperature,
                    context_length=chat_request.context_length,
                    max_tokens=chat_request.max_tokens,
                    stream=True,
                    request_id=request_id,
                    think=_thinking_enabled(),
                )
            else:
                stream_iter = provider_gateway.stream_chat(
                    provider_id=chat_request.provider_id,
                    model=chat_request.model,
                    messages=messages,
                    temperature=(
                        float(chat_request.temperature)
                        if chat_request.temperature is not None
                        else 0.7
                    ),
                    max_tokens=(
                        int(chat_request.max_tokens)
                        if chat_request.max_tokens is not None
                        else 2048
                    ),
                    request_id=request_id,
                    think=_thinking_enabled(),
                )

            async for chunk in stream_iter:
                if request_id in _stop_requests:
                    stopped_seen = True
                    break

                if "message" in chunk and "content" in chunk["message"]:
                    content = chunk["message"]["content"]
                    done = bool(chunk.get("done", False))
                    accumulated += content
                    repositories.update_message(
                        assistant_id,
                        content=accumulated,
                        status="completed" if done else "streaming",
                    )
                    data = {
                        "content": content,
                        "done": done,
                        "model": chunk.get("model", chat_request.model),
                        "message_id": assistant_id,
                    }
                    yield f"data: {json.dumps(data)}\n\n"
                    if done:
                        completed = True
                        break
                elif chunk.get("done"):
                    completed = True
                    yield f"data: {json.dumps({'done': True, 'model': chat_request.model, 'message_id': assistant_id})}\n\n"
                    break

            if request_id in _stop_requests:
                stopped_seen = True

            if stopped_seen:
                repositories.mark_message_stopped(assistant_id)
                yield stopped_event()
            elif completed:
                # Ensure the final status is persisted even for empty responses.
                repositories.update_message(assistant_id, status="completed")
            else:
                # Upstream ended without a done marker. Persist whatever was
                # received as a completed response instead of leaving it stuck
                # in "streaming".
                repositories.update_message(
                    assistant_id,
                    content=accumulated,
                    status="completed",
                )
                yield f"data: {json.dumps({'done': True, 'model': chat_request.model, 'message_id': assistant_id})}\n\n"
        except (asyncio.CancelledError, GeneratorExit):
            # Client disconnected mid-stream (e.g. page closed). Keep the
            # partial content and mark the message stopped.
            repositories.mark_message_stopped(assistant_id)
            raise
        except OllamaModelNotFoundError as exc:
            if request_id in _stop_requests:
                repositories.mark_message_stopped(assistant_id)
                yield stopped_event()
            else:
                repositories.mark_message_error(assistant_id)
                yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"
        except OllamaConnectionError as exc:
            if request_id in _stop_requests:
                repositories.mark_message_stopped(assistant_id)
                yield stopped_event()
            else:
                repositories.mark_message_error(assistant_id)
                yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"
        except OllamaServiceError as exc:
            if request_id in _stop_requests:
                repositories.mark_message_stopped(assistant_id)
                yield stopped_event()
            else:
                repositories.mark_message_error(assistant_id)
                yield f"data: {json.dumps({'error': exc.message, 'done': True})}\n\n"
        except provider_gateway.ProviderError as exc:
            if request_id in _stop_requests:
                repositories.mark_message_stopped(assistant_id)
                yield stopped_event()
            else:
                repositories.mark_message_error(assistant_id)
                yield f"data: {json.dumps({'error': exc.message, 'done': True})}\n\n"
        except Exception as exc:
            if request_id in _stop_requests:
                repositories.mark_message_stopped(assistant_id)
                yield stopped_event()
            else:
                repositories.mark_message_error(assistant_id)
                yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"
        finally:
            _stop_requests.discard(request_id)
            repositories.refresh_message_count(conversation_id)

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
    """Stop an active generation and mark the assistant message as stopped."""
    service = _get_service()
    try:
        msg = repositories.get_message_by_request_id(
            f"{stop_request.request_id}-assistant"
        )
        # Only a message that is still streaming can be stopped. This prevents
        # a late stop request from overwriting a completed (or errored) reply.
        is_streaming = msg is not None and msg.get("status") == "streaming"
        if is_streaming:
            # Record the stop *before* closing the upstream stream so the
            # generator reports "stopped" rather than an upstream error.
            _stop_requests.add(stop_request.request_id)

        stopped = await service.stop_stream(stop_request.request_id)
        try:
            if await provider_gateway.stop_stream(stop_request.request_id):
                stopped = True
        except Exception:
            pass

        if is_streaming and msg is not None:
            repositories.mark_message_stopped(msg["id"])
            repositories.refresh_message_count(conversation_id)
        elif not is_streaming:
            _stop_requests.discard(stop_request.request_id)

        return {
            "stopped": stopped,
            "message": "Generation stop requested.",
        }
    except Exception as exc:
        _stop_requests.discard(stop_request.request_id)
        raise HTTPException(
            status_code=500,
            detail={
                "detail": f"Failed to stop generation: {str(exc)}",
                "type": "server_error",
            },
        )
