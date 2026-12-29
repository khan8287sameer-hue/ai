"""SQLite schema definitions for elevyn.log.

All tables use UTC timestamps (ISO 8601). Foreign keys are enforced.
Schema versioning is handled via the schema_migrations table.
"""

# Schema version - increment on every schema change
SCHEMA_VERSION = 12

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
    # -------------------------------------------------------------------------
    # Cybersecurity Ecosystem (schema v9)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS cyber_security_scopes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        default_policy TEXT NOT NULL DEFAULT 'local_lab_only'
            CHECK (default_policy IN ('local_lab_only', 'authorized_external', 'restricted')),
        allow_passive_recon INTEGER NOT NULL DEFAULT 1
            CHECK (allow_passive_recon IN (0, 1)),
        allow_active_testing INTEGER NOT NULL DEFAULT 0
            CHECK (allow_active_testing IN (0, 1)),
        allow_destructive_testing INTEGER NOT NULL DEFAULT 0
            CHECK (allow_destructive_testing IN (0, 1)),
        allow_external_targets INTEGER NOT NULL DEFAULT 0
            CHECK (allow_external_targets IN (0, 1)),
        max_assessment_duration_seconds INTEGER NOT NULL DEFAULT 3600,
        rate_limit_requests_per_minute INTEGER NOT NULL DEFAULT 60,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_assessments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        domain TEXT NOT NULL
            CHECK (domain IN (
                'reconnaissance', 'web_app_security', 'vulnerability_assessment',
                'network_security', 'source_code_security', 'cloud_infrastructure',
                'osint_threat_intel', 'digital_forensics', 'malware_analysis',
                'security_automation'
            )),
        target TEXT NOT NULL,
        authorized_scope TEXT NOT NULL DEFAULT ''
            CHECK (authorized_scope IN ('local_lab', 'user_owned', 'authorized_external')),
        excluded_targets TEXT NOT NULL DEFAULT '[]',
        permitted_operations TEXT NOT NULL DEFAULT '[]',
        rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
        max_duration_seconds INTEGER NOT NULL DEFAULT 3600,
        network_permission INTEGER NOT NULL DEFAULT 0
            CHECK (network_permission IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'planned'
            CHECK (status IN ('planned', 'approved', 'running', 'completed', 'cancelled', 'expired')),
        approval_state TEXT NOT NULL DEFAULT 'pending'
            CHECK (approval_state IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')),
        created_by TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_assessment_scopes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        assessment_id TEXT NOT NULL REFERENCES cyber_assessments(id) ON DELETE CASCADE,
        target_pattern TEXT NOT NULL,
        is_excluded INTEGER NOT NULL DEFAULT 0
            CHECK (is_excluded IN (0, 1)),
        permitted_operations TEXT NOT NULL DEFAULT '[]',
        requires_approval INTEGER NOT NULL DEFAULT 1
            CHECK (requires_approval IN (0, 1)),
        network_access INTEGER NOT NULL DEFAULT 0
            CHECK (network_access IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_findings (
        id TEXT PRIMARY KEY,
        assessment_id TEXT REFERENCES cyber_assessments(id) ON DELETE SET NULL,
        tool_id INTEGER,
        skill_id INTEGER,
        domain TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        risk_level TEXT NOT NULL DEFAULT 'medium'
            CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
        cvss_score REAL,
        cvss_vector TEXT,
        deduplication_key TEXT NOT NULL,
        evidence TEXT NOT NULL DEFAULT '[]',
        remediation TEXT DEFAULT '',
        source_tool TEXT DEFAULT '',
        source_skill TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'false_positive', 'resolved', 'accepted')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_tools (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tool_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL
            CHECK (category IN (
                'reconnaissance', 'web_app_security', 'vulnerability_assessment',
                'network_security', 'source_code_security', 'cloud_infrastructure',
                'osint_threat_intel', 'digital_forensics', 'malware_analysis',
                'security_automation', 'utility'
            )),
        description TEXT DEFAULT '',
        version TEXT DEFAULT '',
        installation_status TEXT NOT NULL DEFAULT 'unknown'
            CHECK (installation_status IN ('installed', 'not_installed', 'unknown', 'unavailable')),
        availability_status TEXT NOT NULL DEFAULT 'unknown'
            CHECK (availability_status IN ('available', 'unavailable', 'unknown')),
        os_compatibility TEXT NOT NULL DEFAULT '[]',
        required_permissions TEXT NOT NULL DEFAULT '[]',
        input_schema TEXT NOT NULL DEFAULT '{}',
        output_schema TEXT NOT NULL DEFAULT '{}',
        risk_classification TEXT NOT NULL DEFAULT 'medium'
            CHECK (risk_classification IN ('low', 'medium', 'high', 'critical')),
        network_requirements TEXT NOT NULL DEFAULT '[]',
        execution_method TEXT NOT NULL DEFAULT 'powershell'
            CHECK (execution_method IN ('powershell', 'cmd', 'docker', 'windows_sandbox', 'vm', 'python', 'binary')),
        documentation TEXT DEFAULT '',
        test_status TEXT NOT NULL DEFAULT 'untested'
            CHECK (test_status IN ('untested', 'tested', 'failed')),
        detected_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_tool_executions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tool_id INTEGER NOT NULL REFERENCES cyber_tools(id) ON DELETE CASCADE,
        assessment_id TEXT REFERENCES cyber_assessments(id) ON DELETE SET NULL,
        command TEXT NOT NULL,
        adapter_used TEXT NOT NULL DEFAULT 'powershell',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'completed', 'error', 'timeout', 'cancelled')),
        exit_code INTEGER,
        output TEXT,
        error_output TEXT,
        execution_time_ms INTEGER,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT,
        isolation_level TEXT NOT NULL DEFAULT 'application'
            CHECK (isolation_level IN ('application', 'windows_sandbox', 'docker', 'vm', 'none')),
        approved INTEGER NOT NULL DEFAULT 0
            CHECK (approved IN (0, 1)),
        approval_id INTEGER
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_skills (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        skill_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL
            CHECK (category IN (
                'reconnaissance', 'web_app_security', 'vulnerability_assessment',
                'network_security', 'source_code_security', 'cloud_infrastructure',
                'osint_threat_intel', 'digital_forensics', 'malware_analysis',
                'security_automation', 'reporting'
            )),
        objective TEXT NOT NULL,
        description TEXT DEFAULT '',
        required_tools TEXT NOT NULL DEFAULT '[]',
        required_permissions TEXT NOT NULL DEFAULT '[]',
        input_parameters TEXT NOT NULL DEFAULT '[]',
        execution_workflow TEXT NOT NULL DEFAULT '[]',
        expected_outputs TEXT NOT NULL DEFAULT '[]',
        safety_boundaries TEXT NOT NULL DEFAULT '[]',
        validation_criteria TEXT NOT NULL DEFAULT '[]',
        skill_references TEXT NOT NULL DEFAULT '[]',
        version TEXT DEFAULT '1.0.0',
        is_enabled INTEGER NOT NULL DEFAULT 1
            CHECK (is_enabled IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_skill_executions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        skill_id INTEGER NOT NULL REFERENCES cyber_skills(id) ON DELETE CASCADE,
        assessment_id TEXT REFERENCES cyber_assessments(id) ON DELETE SET NULL,
        input_data TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'running', 'completed', 'error', 'cancelled')),
        output_data TEXT NOT NULL DEFAULT '{}',
        findings_generated INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_threat_intel (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ioc_type TEXT NOT NULL
            CHECK (ioc_type IN ('ip', 'domain', 'url', 'hash', 'email', 'certificate')),
        ioc_value TEXT NOT NULL,
        reputation_score REAL,
        reputation_label TEXT DEFAULT 'unknown',
        source TEXT NOT NULL,
        confidence REAL DEFAULT 0.0,
        tags TEXT NOT NULL DEFAULT '[]',
        evidence TEXT NOT NULL DEFAULT '{}',
        retrieved_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_asset_inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        assessment_id TEXT REFERENCES cyber_assessments(id) ON DELETE SET NULL,
        asset_type TEXT NOT NULL
            CHECK (asset_type IN ('domain', 'subdomain', 'ip', 'hostname', 'service', 'technology', 'certificate')),
        asset_value TEXT NOT NULL,
        parent_asset_id INTEGER REFERENCES cyber_asset_inventory(id) ON DELETE SET NULL,
        ports TEXT NOT NULL DEFAULT '[]',
        services TEXT NOT NULL DEFAULT '[]',
        technologies TEXT NOT NULL DEFAULT '[]',
        certificate_info TEXT NOT NULL DEFAULT '{}',
        geolocation TEXT NOT NULL DEFAULT '{}',
        first_discovered TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen TEXT NOT NULL DEFAULT (datetime('now')),
        is_active INTEGER NOT NULL DEFAULT 1
            CHECK (is_active IN (0, 1))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_scans (
        id TEXT PRIMARY KEY,
        assessment_id TEXT REFERENCES cyber_assessments(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        target TEXT NOT NULL,
        description TEXT DEFAULT '',
        tools TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'running', 'completed', 'cancelled', 'failed')),
        created_by TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cyber_scan_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scan_id TEXT NOT NULL REFERENCES cyber_scans(id) ON DELETE CASCADE,
        tool TEXT NOT NULL,
        command TEXT NOT NULL,
        approval_id INTEGER REFERENCES terminal_approvals(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed', 'cancelled')),
        exit_code INTEGER,
        output TEXT,
        error_output TEXT,
        execution_time_ms INTEGER,
        tool_available INTEGER NOT NULL DEFAULT 1
            CHECK (tool_available IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        executed_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS local_projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        absolute_path TEXT NOT NULL UNIQUE,
        detected_tech TEXT NOT NULL DEFAULT '[]',
        package_manager TEXT DEFAULT '',
        git_repository INTEGER NOT NULL DEFAULT 0 CHECK (git_repository IN (0, 1)),
        git_branch TEXT DEFAULT '',
        git_status TEXT DEFAULT 'unknown',
        source_directories TEXT NOT NULL DEFAULT '[]',
        build_commands TEXT NOT NULL DEFAULT '[]',
        test_commands TEXT NOT NULL DEFAULT '[]',
        registration_timestamp TEXT NOT NULL DEFAULT (datetime('now')),
        last_opened_timestamp TEXT,
        indexing_status TEXT NOT NULL DEFAULT 'pending' CHECK (indexing_status IN ('pending', 'indexing', 'indexed', 'failed')),
        project_health TEXT DEFAULT 'unknown' CHECK (project_health IN ('unknown', 'healthy', 'warning', 'error', 'unavailable')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'unavailable')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS task_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        request TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed', 'cancelled', 'partial', 'running', 'completed')),
        source TEXT NOT NULL DEFAULT 'ai'
            CHECK (source IN ('ai', 'manual')),
        subtasks TEXT NOT NULL DEFAULT '[]',
        summary TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        decided_at TEXT,
        executed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS task_subtasks (
        id TEXT PRIMARY KEY,
        plan_id INTEGER NOT NULL REFERENCES task_plans(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        shell_command TEXT,
        tool TEXT NOT NULL DEFAULT 'terminal'
            CHECK (tool IN ('terminal', 'knowledge', 'memory', 'cyber_tool')),
        shell TEXT NOT NULL DEFAULT 'powershell'
            CHECK (shell IN ('powershell', 'cmd')),
        cwd TEXT,
        workspace_root TEXT,
        domain TEXT NOT NULL DEFAULT ''
            CHECK (domain IN ('coding', 'cybersecurity', 'system_administration', 'knowledge', 'memory')),
        risk_level TEXT NOT NULL DEFAULT 'medium'
            CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
        requires_approval INTEGER NOT NULL DEFAULT 1
            CHECK (requires_approval IN (0, 1)),
        dependencies TEXT NOT NULL DEFAULT '[]',
        order_index INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled', 'skipped')),
        approval_id INTEGER REFERENCES terminal_approvals(id) ON DELETE SET NULL,
        exit_code INTEGER,
        output TEXT,
        error TEXT,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS task_execution_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES task_plans(id) ON DELETE CASCADE,
        subtask_id TEXT REFERENCES task_subtasks(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'system',
        summary TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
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
    "CREATE INDEX IF NOT EXISTS idx_cyber_assessments_domain ON cyber_assessments(domain)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_assessments_status ON cyber_assessments(status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_assessments_approval_state ON cyber_assessments(approval_state)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_assessments_created_at ON cyber_assessments(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_assessment_scopes_assessment_id ON cyber_assessment_scopes(assessment_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_findings_assessment_id ON cyber_findings(assessment_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_findings_domain ON cyber_findings(domain)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_findings_risk_level ON cyber_findings(risk_level)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_findings_status ON cyber_findings(status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_findings_dedup_key ON cyber_findings(deduplication_key)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_tools_category ON cyber_tools(category)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_tools_installation_status ON cyber_tools(installation_status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_tools_availability ON cyber_tools(availability_status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_tool_executions_tool_id ON cyber_tool_executions(tool_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_tool_executions_assessment_id ON cyber_tool_executions(assessment_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_tool_executions_status ON cyber_tool_executions(status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_skills_category ON cyber_skills(category)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_skills_enabled ON cyber_skills(is_enabled)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_skill_executions_skill_id ON cyber_skill_executions(skill_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_skill_executions_assessment_id ON cyber_skill_executions(assessment_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_skill_executions_status ON cyber_skill_executions(status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_threat_intel_ioc_type ON cyber_threat_intel(ioc_type)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_threat_intel_ioc_value ON cyber_threat_intel(ioc_value)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_asset_inventory_assessment_id ON cyber_asset_inventory(assessment_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_asset_inventory_type ON cyber_asset_inventory(asset_type)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_asset_inventory_parent ON cyber_asset_inventory(parent_asset_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_scans_assessment_id ON cyber_scans(assessment_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_scans_status ON cyber_scans(status)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_scans_created_at ON cyber_scans(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_scan_steps_scan_id ON cyber_scan_steps(scan_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_scan_steps_approval_id ON cyber_scan_steps(approval_id)",
    "CREATE INDEX IF NOT EXISTS idx_cyber_scan_steps_status ON cyber_scan_steps(status)",
    "CREATE INDEX IF NOT EXISTS idx_local_projects_absolute_path ON local_projects(absolute_path)",
    "CREATE INDEX IF NOT EXISTS idx_local_projects_status ON local_projects(status)",
    "CREATE INDEX IF NOT EXISTS idx_local_projects_indexing_status ON local_projects(indexing_status)",
    "CREATE INDEX IF NOT EXISTS idx_local_projects_detected_tech ON local_projects(detected_tech)",
    "CREATE INDEX IF NOT EXISTS idx_task_plans_status ON task_plans(status)",
    "CREATE INDEX IF NOT EXISTS idx_task_plans_created_at ON task_plans(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_task_subtasks_plan_id ON task_subtasks(plan_id)",
    "CREATE INDEX IF NOT EXISTS idx_task_subtasks_status ON task_subtasks(status)",
    "CREATE INDEX IF NOT EXISTS idx_task_subtasks_approval_id ON task_subtasks(approval_id)",
    "CREATE INDEX IF NOT EXISTS idx_task_execution_events_plan_id ON task_execution_events(plan_id)",
    "CREATE INDEX IF NOT EXISTS idx_task_execution_events_created_at ON task_execution_events(created_at DESC)",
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
    (9, "cybersecurity_ecosystem"),
    (10, "local_projects"),
    (11, "task_plans"),
    (12, "cyber_scans"),
]

INSERT_SCHEMA_VERSION = [
    f"INSERT OR IGNORE INTO schema_migrations (version, name) VALUES ({version}, '{name}')"
    for version, name in SCHEMA_MIGRATIONS
]
