# ELEVYN.LOG - Master Database Design

**Date:** 2026-12-28  
**Status:** Active  
**Schema Version:** 10

## Schema Versions

| Version | Name | Description |
|---------|------|-------------|
| 1 | initial_schema | Base tables |
| 2 | agents_schema | Agents table |
| 3 | tools_schema | Tools table |
| 4 | skills_schema | Skills table |
| 5 | knowledge_schema | Knowledge documents |
| 6 | thinking_setting | Thinking setting |
| 7 | git_repositories | Git repositories |
| 8 | terminal_sessions_approvals | Terminal sessions, approvals, audit |
| 9 | cybersecurity_ecosystem | Cybersecurity tables |
| 10 | local_projects | Local project registration |

## Core Tables

| Table | Description |
|-------|-------------|
| schema_migrations | Migration tracking |
| application_settings | Application settings |
| projects | Project records |
| conversations | Conversation records |
| messages | Message records |
| project_files | Project file metadata |
| memory_entries | Memory entries |
| skills | Skill definitions |
| knowledge_documents | Knowledge base documents |
| agents | Agent definitions |
| agent_activity | Agent activity logs |
| tools | Tool definitions |
| tool_executions | Tool execution logs |
| git_repositories | Git repository records |

## Terminal Tables (Schema v8)

| Table | Description |
|-------|-------------|
| terminal_sessions | PTY session metadata |
| terminal_audit_events | Terminal audit events |
| terminal_approvals | Approval requests and decisions |

**Relationships:**
- terminal_sessions.id -> terminal_audit_events.session_id
- terminal_sessions.id -> terminal_approvals.session_id

## Cybersecurity Tables (Schema v9)

| Table | Description |
|-------|-------------|
| cyber_security_scopes | Security scope policies |
| cyber_assessments | Security assessments |
| cyber_assessment_scopes | Assessment scope rules |
| cyber_findings | Security findings |
| cyber_tools | Tool registry |
| cyber_tool_executions | Tool execution logs |
| cyber_skills | Skill definitions |
| cyber_skill_executions | Skill execution logs |
| cyber_threat_intel | Threat intelligence |
| cyber_asset_inventory | Discovered assets |

**Relationships:**
- cyber_assessments.id -> cyber_assessment_scopes.assessment_id
- cyber_assessments.id -> cyber_findings.assessment_id
- cyber_assessments.id -> cyber_skill_executions.assessment_id
- cyber_assessments.id -> cyber_asset_inventory.assessment_id
- cyber_tools.id -> cyber_tool_executions.tool_id
- cyber_skills.id -> cyber_skill_executions.skill_id
- cyber_asset_inventory.id -> cyber_asset_inventory.parent_asset_id (self-referential)

## Local Project Table (Schema v10)

| Table | Description |
|-------|-------------|
| local_projects | Registered local project workspaces |

**Relationships:**
- None (standalone table)

## Indexes

Indexes exist on:
- All foreign key columns
- status columns
- created_at/updated_at columns
- deduplication_key (cyber_findings)
- ioc_type/ioc_value (cyber_threat_intel)
- asset_type/parent_asset_id (cyber_asset_inventory)

## FTS5 Tables

Full-text search tables for:
- conversations (title)
- messages (content)
- projects (name, description)
- memory_entries (content)
- knowledge_documents (title, content)

## Migration Strategy

- All schema changes are versioned
- Migrations are idempotent (CREATE IF NOT EXISTS)
- Schema version tracked in schema_migrations table
- Backward compatible - existing data preserved
