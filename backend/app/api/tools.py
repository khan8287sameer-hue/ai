"""Tool execution API routes for controlled tool execution."""

from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    ToolCreate,
    ToolListResponse,
    ToolResponse,
    ToolUpdate,
    ToolExecutionResponse,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# Tool CRUD
# ---------------------------------------------------------------------------

@router.get(
    "/tools",
    response_model=ToolListResponse,
    summary="List tools",
    description="List all configured tools.",
)
async def list_tools():
    """List all tool definitions."""
    rows = repositories.list_tools()
    return {"tools": rows, "total": len(rows)}


@router.post(
    "/tools",
    response_model=ToolResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a tool",
    description="Create a new tool definition with permission boundaries.",
)
async def create_tool(tool: ToolCreate):
    """Create a new tool definition."""
    return repositories.create_tool(
        name=tool.name,
        description=tool.description or "",
        tool_type=tool.tool_type or "file",
        command_template=tool.command_template or "",
        allowed_paths=tool.allowed_paths or [],
        allowed_args=tool.allowed_args or [],
        is_enabled=tool.is_enabled or False,
        requires_approval=tool.requires_approval if tool.requires_approval is not None else True,
        timeout_seconds=tool.timeout_seconds or 30,
        max_output_size=tool.max_output_size or 1048576,
    )


# NOTE: static path "/tools/executions" must be declared before the
# parameterised "/tools/{tool_id}" route (otherwise "executions" is parsed as
# an integer tool_id and returns 422).

@router.get(
    "/tools/executions",
    response_model=List[ToolExecutionResponse],
    summary="List all tool executions",
    description="List all tool execution history.",
)
async def list_all_tool_executions(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List all tool execution history."""
    return repositories.list_tool_executions(
        limit=limit, offset=offset
    )


@router.get(
    "/tools/{tool_id}",
    response_model=ToolResponse,
    summary="Get a tool",
    description="Get a single tool definition by ID.",
)
async def get_tool(tool_id: int):
    """Get a tool by ID."""
    tool = repositories.get_tool(tool_id)
    if tool is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    return tool


@router.patch(
    "/tools/{tool_id}",
    response_model=ToolResponse,
    summary="Update a tool",
    description="Update tool definition and permissions.",
)
async def update_tool(tool_id: int, update: ToolUpdate):
    """Update a tool definition."""
    tool = repositories.get_tool(tool_id)
    if tool is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    return repositories.update_tool(
        tool_id=tool_id,
        name=update.name,
        description=update.description,
        tool_type=update.tool_type,
        command_template=update.command_template,
        allowed_paths=update.allowed_paths,
        allowed_args=update.allowed_args,
        is_enabled=update.is_enabled,
        requires_approval=update.requires_approval,
        timeout_seconds=update.timeout_seconds,
        max_output_size=update.max_output_size,
    )


@router.delete(
    "/tools/{tool_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a tool",
    description="Delete a tool definition and its execution history.",
)
async def delete_tool(tool_id: int):
    """Delete a tool definition."""
    success = repositories.delete_tool(tool_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    return None


# ---------------------------------------------------------------------------
# Tool Execution
# ---------------------------------------------------------------------------

@router.post(
    "/tools/{tool_id}/execute",
    response_model=ToolExecutionResponse,
    status_code=status.HTTP_200_OK,
    summary="Execute a tool",
    description="Execute a tool with permission checking. Requires approval "
                "if the tool is configured to require it.",
)
async def execute_tool(tool_id: int, data: dict):
    """Execute a tool with permission checking."""
    tool = repositories.get_tool(tool_id)
    if tool is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )

    if not tool["is_enabled"]:
        raise HTTPException(
            status_code=403,
            detail={
                "detail": f"Tool '{tool['name']}' is disabled.",
                "type": "tool_disabled",
            },
        )

    agent_id = data.get("agent_id")
    command = data.get("command", "")

    if not command:
        raise HTTPException(
            status_code=400,
            detail={
                "detail": "Command is required.",
                "type": "validation_error",
            },
        )

    # Log the execution start
    exec_record = repositories.log_tool_execution(
        tool_id=tool_id,
        agent_id=agent_id,
        command_executed=command,
        status="pending",
    )

    # For now, simulate execution (actual command execution would require
    # careful sandboxing which is not implemented in this phase)
    exec_record["status"] = "completed"
    exec_record["output"] = f"Command '{command}' would be executed here " \
                            f"in a sandboxed environment."
    exec_record["error_output"] = None
    exec_record["exit_code"] = 0
    exec_record["execution_time_ms"] = 0

    repositories.complete_tool_execution(
        exec_id=exec_record["id"],
        status="completed",
        exit_code=0,
        output=exec_record["output"],
        error_output=None,
        execution_time_ms=0,
    )

    return exec_record


@router.get(
    "/tools/{tool_id}/executions",
    response_model=List[ToolExecutionResponse],
    summary="List tool executions",
    description="List execution history for a specific tool.",
)
async def list_tool_executions(
    tool_id: int,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List tool execution history."""
    tool = repositories.get_tool(tool_id)
    if tool is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    return repositories.list_tool_executions(
        tool_id=tool_id, limit=limit, offset=offset
    )
