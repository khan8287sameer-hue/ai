"""SQLite schema definitions for elevyn.log.

All tables use UTC timestamps (ISO 8601). Foreign keys are enforced.
Schema versioning is handled via the schema_migrations table.
"""

# Schema version - increment on every schema change
SCHEMA_VERSION = 8

CREATE_TABLES = [
    """
    CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS application_settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        setting_key TEXT NOT NULL UNIQUE,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        instructions TEXT DEFAULT '',
        default_model TEXT DEFAULT 'qwen3.5:4b',
        generation_settings TEXT DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        model TEXT NOT NULL DEFAULT 'qwen3.5:4b',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        archived_at TEXT,
        message_count INTEGER NOT NULL DEFAULT 0
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'streaming', 'stopped', 'error')),
        model TEXT,
        request_id TEXT,
        generation_metadata TEXT DEFAULT '{}'
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS project_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        original_filename TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        checksum TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS memory_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        category TEXT NOT NULL DEFAULT 'fact',
        content TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual',
        importance INTEGER NOT NULL DEFAULT 5 CHECK (importance >= 1 AND importance <= 10),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS skills (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        instructions TEXT DEFAULT '',
        is_enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS knowledge_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        tags TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS agents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        instructions TEXT DEFAULT '',
        model TEXT NOT NULL DEFAULT 'qwen3.5:4b',
        system_prompt TEXT DEFAULT '',
        allowed_tools TEXT DEFAULT '[]',
        is_enabled INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 0,
        permission_profile TEXT DEFAULT 'restricted',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS agent_activity (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        input_data TEXT DEFAULT '{}',
        output_data TEXT DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'error')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS tools (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        tool_type TEXT NOT NULL DEFAULT 'file',
        command_template TEXT DEFAULT '',
        allowed_paths TEXT DEFAULT '[]',
        allowed_args TEXT DEFAULT '[]',
        is_enabled INTEGER NOT NULL DEFAULT 0,
        requires_approval INTEGER NOT NULL DEFAULT 1,
        timeout_seconds INTEGER NOT NULL DEFAULT 30,
        max_output_size INTEGER NOT NULL DEFAULT 1048576,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS tool_executions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tool_id INTEGER NOT NULL REFERENCES tools(id) ON DELETE CASCADE,
        agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
        command_executed TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'error', 'timeout')),
        exit_code INTEGER,
        output TEXT,
        error_output TEXT,
        execution_time_ms INTEGER,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS git_repositories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        path TEXT NOT NULL UNIQUE,
        remote_url TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT 'github',
        default_branch TEXT NOT NULL DEFAULT '',
        last_synced_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS terminal_sessions (
        id TEXT PRIMARY KEY,
        shell TEXT NOT NULL CHECK (shell IN ('powershell', 'cmd')),
        cwd TEXT NOT NULL,
        workspace_root TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'running'
            CHECK (status IN ('running', 'exited', 'closed', 'error')),
        pid INTEGER,
        exit_code INTEGER,
        ended_reason TEXT NOT NULL DEFAULT '',
        cols INTEGER NOT NULL DEFAULT 100,
        rows INTEGER NOT NULL DEFAULT 28,
        command_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS terminal_audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        approval_id INTEGER,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'user',
        summary TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS terminal_approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        workspace_root TEXT NOT NULL,
        shell TEXT NOT NULL DEFAULT 'powershell'
            CHECK (shell IN ('powershell', 'cmd')),
        command TEXT NOT NULL,
        rationale TEXT NOT NULL DEFAULT '',
        explanation TEXT,
        risk_level TEXT NOT NULL DEFAULT 'medium'
            CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
        risk_reasons TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed', 'expired', 'cancelled')),
        source TEXT NOT NULL DEFAULT 'ai',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        decided_at TEXT,
        decided_by TEXT,
        executed_at TEXT,
        exit_code INTEGER,
        output TEXT,
        error TEXT,
        decision_note TEXT
    )
    """,
]

# Indexes for performance
CREATE_INDEXES = [
    "CREATE INDEX IF NOT EXISTS idx_conversations_project_id ON conversations(project_id)",
    "CREATE INDEX IF NOT EXISTS idx_conversations_updated_at ON conversations(updated_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_conversations_archived_at ON conversations(archived_at)",
    "CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id)",
    "CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at ASC)",
    "CREATE INDEX IF NOT EXISTS idx_messages_status ON messages(status)",
    "CREATE INDEX IF NOT EXISTS idx_project_files_project_id ON project_files(project_id)",
    "CREATE INDEX IF NOT EXISTS idx_memory_entries_project_id ON memory_entries(project_id)",
    "CREATE INDEX IF NOT EXISTS idx_memory_entries_category ON memory_entries(category)",
    "CREATE INDEX IF NOT EXISTS idx_memory_entries_importance ON memory_entries(importance DESC)",
    "CREATE INDEX IF NOT EXISTS idx_application_settings_key ON application_settings(setting_key)",
    "CREATE INDEX IF NOT EXISTS idx_agents_model ON agents(model)",
    "CREATE INDEX IF NOT EXISTS idx_agents_enabled ON agents(is_enabled)",
    "CREATE INDEX IF NOT EXISTS idx_agent_activity_agent_id ON agent_activity(agent_id)",
    "CREATE INDEX IF NOT EXISTS idx_agent_activity_status ON agent_activity(status)",
    "CREATE INDEX IF NOT EXISTS idx_agent_activity_created_at ON agent_activity(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_tools_enabled ON tools(is_enabled)",
    "CREATE INDEX IF NOT EXISTS idx_tool_executions_tool_id ON tool_executions(tool_id)",
    "CREATE INDEX IF NOT EXISTS idx_tool_executions_agent_id ON tool_executions(agent_id)",
    "CREATE INDEX IF NOT EXISTS idx_tool_executions_started_at ON tool_executions(started_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_skills_created_at ON skills(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_knowledge_documents_category ON knowledge_documents(category)",
    "CREATE INDEX IF NOT EXISTS idx_knowledge_documents_updated_at ON knowledge_documents(updated_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_git_repositories_updated_at ON git_repositories(updated_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_terminal_sessions_status ON terminal_sessions(status)",
    "CREATE INDEX IF NOT EXISTS idx_terminal_sessions_created_at ON terminal_sessions(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_terminal_audit_session_id ON terminal_audit_events(session_id)",
    "CREATE INDEX IF NOT EXISTS idx_terminal_audit_created_at ON terminal_audit_events(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_terminal_approvals_status ON terminal_approvals(status)",
    "CREATE INDEX IF NOT EXISTS idx_terminal_approvals_created_at ON terminal_approvals(created_at DESC)",
]

# FTS5 virtual tables for search
FTS_TABLES = [
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS conversations_fts USING fts5(
        title,
        content=conversations,
        content_rowid=id
    )
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        content,
        content=messages,
        content_rowid=id
    )
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS projects_fts USING fts5(
        name,
        description,
        content=projects,
        content_rowid=id
    )
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
        content,
        content=memory_entries,
        content_rowid=id
    )
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
        title,
        content,
        content=knowledge_documents,
        content_rowid=id
    )
    """,
]

# FTS triggers to keep virtual tables in sync
FTS_TRIGGERS = [
    """
    CREATE TRIGGER IF NOT EXISTS conversations_ai AFTER INSERT ON conversations BEGIN
        INSERT INTO conversations_fts(rowid, title) VALUES (new.id, new.title);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS conversations_ad AFTER DELETE ON conversations BEGIN
        INSERT INTO conversations_fts(conversations_fts, rowid, title) VALUES ('delete', old.id, old.title);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS conversations_au AFTER UPDATE ON conversations BEGIN
        INSERT INTO conversations_fts(conversations_fts, rowid, title) VALUES ('delete', old.id, old.title);
        INSERT INTO conversations_fts(rowid, title) VALUES (new.id, new.title);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS projects_ai AFTER INSERT ON projects BEGIN
        INSERT INTO projects_fts(rowid, name, description) VALUES (new.id, new.name, new.description);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS projects_ad AFTER DELETE ON projects BEGIN
        INSERT INTO projects_fts(projects_fts, rowid, name, description) VALUES ('delete', old.id, old.name, old.description);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_ai AFTER INSERT ON memory_entries BEGIN
        INSERT INTO memory_fts(rowid, content) VALUES (new.id, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_ad AFTER DELETE ON memory_entries BEGIN
        INSERT INTO memory_fts(memory_fts, rowid, content) VALUES ('delete', old.id, old.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_au AFTER UPDATE ON memory_entries BEGIN
        INSERT INTO memory_fts(memory_fts, rowid, content) VALUES ('delete', old.id, old.content);
        INSERT INTO memory_fts(rowid, content) VALUES (new.id, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
        INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS projects_au AFTER UPDATE ON projects BEGIN
        INSERT INTO projects_fts(projects_fts, rowid, name, description) VALUES ('delete', old.id, old.name, old.description);
        INSERT INTO projects_fts(rowid, name, description) VALUES (new.id, new.name, new.description);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS knowledge_ai AFTER INSERT ON knowledge_documents BEGIN
        INSERT INTO knowledge_fts(rowid, title, content) VALUES (new.id, new.title, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS knowledge_ad AFTER DELETE ON knowledge_documents BEGIN
        INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content) VALUES ('delete', old.id, old.title, old.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS knowledge_au AFTER UPDATE ON knowledge_documents BEGIN
        INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content) VALUES ('delete', old.id, old.title, old.content);
        INSERT INTO knowledge_fts(rowid, title, content) VALUES (new.id, new.title, new.content);
    END
    """,
]

# FTS index rebuild statements. Executed during a migration so that rows
# created/updated before update triggers existed are indexed as well.
FTS_REBUILD = [
    "INSERT INTO conversations_fts(conversations_fts) VALUES('rebuild')",
    "INSERT INTO messages_fts(messages_fts) VALUES('rebuild')",
    "INSERT INTO projects_fts(projects_fts) VALUES('rebuild')",
    "INSERT INTO memory_fts(memory_fts) VALUES('rebuild')",
    "INSERT INTO knowledge_fts(knowledge_fts) VALUES('rebuild')",
]

INSERT_DEFAULT_SETTINGS = [
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('default_model', 'qwen3.5:4b')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('temperature', '0.7')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('context_length', '4096')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('max_tokens', '2048')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('top_p', '0.9')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('top_k', '40')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('repeat_penalty', '1.1')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('streaming_enabled', 'true')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('memory_retrieval_enabled', 'true')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('thinking_enabled', 'false')",
]

# Ordered migration history. The last entry must match SCHEMA_VERSION.
SCHEMA_MIGRATIONS = [
    (1, "initial_schema"),
    (2, "agents_schema"),
    (3, "tools_schema"),
    (4, "skills_schema"),
    (5, "knowledge_schema"),
    (6, "thinking_setting"),
    (7, "git_repositories"),
    (8, "terminal_sessions_approvals"),
]

INSERT_SCHEMA_VERSION = [
    f"INSERT OR IGNORE INTO schema_migrations (version, name) VALUES ({version}, '{name}')"
    for version, name in SCHEMA_MIGRATIONS
]
