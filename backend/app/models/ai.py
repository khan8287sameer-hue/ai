"""Pydantic models for AI/chat functionality."""

from typing import Optional, List
from pydantic import BaseModel, Field, ConfigDict


class ModelInfo(BaseModel):
    """Information about an installed Ollama model."""

    model_config = ConfigDict(from_attributes=True)

    name: str = Field(..., description="Model name (e.g. 'qwen3.5:4b')")
    size: Optional[int] = Field(
        None, description="Model size in bytes"
    )
    family: Optional[str] = Field(
        None, description="Model family (e.g. 'qwen35')"
    )
    parameter_size: Optional[str] = Field(
        None, description="Parameter size (e.g. '4.2B')"
    )
    quantization: Optional[str] = Field(
        None, description="Quantization level (e.g. 'Q4_K_M')"
    )
    context_length: Optional[int] = Field(
        None, description="Context length in tokens"
    )
    capabilities: List[str] = Field(
        default_factory=list,
        description="Model capabilities reported by Ollama (e.g. 'completion', 'thinking')",
    )
    installed: bool = Field(
        True, description="Whether the model is installed locally"
    )
    running: bool = Field(
        False, description="Whether the model is currently loaded in Ollama"
    )


class ModelsListResponse(BaseModel):
    """Response for GET /api/models."""

    models: List[ModelInfo] = Field(
        default_factory=list, description="List of installed models"
    )
    default_model: Optional[str] = Field(
        None, description="The default model name"
    )


class RuntimeStatusResponse(BaseModel):
    """Response for GET /api/runtime/status."""

    ollama_connected: bool = Field(
        ..., description="Whether Ollama is reachable"
    )
    ollama_url: str = Field(
        ..., description="Ollama base URL"
    )
    current_model: Optional[str] = Field(
        None, description="Currently selected model"
    )
    active_models: List[str] = Field(
        default_factory=list, description="Models currently loaded in Ollama"
    )


class ChatMessage(BaseModel):
    """A single chat message."""

    model_config = ConfigDict(from_attributes=True)

    role: str = Field(
        ..., description="Message role: 'user', 'assistant', or 'system'"
    )
    content: str = Field(..., description="Message content")


class ChatRequest(BaseModel):
    """Request for POST /api/chat."""

    request_id: str = Field(
        ..., description="Unique request id for stop correlation"
    )
    model: str = Field(
        ..., description="Model name to use for generation"
    )
    provider_id: Optional[int] = Field(
        None,
        description="Optional AI provider id; when omitted uses local Ollama",
    )
    messages: List[ChatMessage] = Field(
        ..., min_length=1, description="Conversation history"
    )
    temperature: Optional[float] = Field(
        0.7, ge=0.0, le=2.0, description="Sampling temperature"
    )
    context_length: Optional[int] = Field(
        4096, ge=128, le=131072, description="Context window size"
    )
    max_tokens: Optional[int] = Field(
        2048, ge=1, le=8192, description="Maximum output tokens"
    )
    stream: Optional[bool] = Field(
        True, description="Whether to stream the response"
    )


class ChatResponse(BaseModel):
    """Response for POST /api/chat (non-streaming)."""

    model: str = Field(..., description="Model used")
    message: ChatMessage = Field(..., description="Assistant response")
    done: bool = Field(True, description="Whether generation is complete")


class StopRequest(BaseModel):
    """Request for POST /api/chat/stop."""

    request_id: str = Field(
        ..., description="Request id of the generation to stop"
    )


class ErrorResponse(BaseModel):
    """Standard error response."""

    detail: str = Field(..., description="Error description")
    type: str = Field("error", description="Error type")
    code: Optional[int] = Field(None, description="Error code")
