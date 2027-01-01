"""SQLite schema definitions for elevyn.log.

All tables use UTC timestamps (ISO 8601). Foreign keys are enforced.
Schema versioning is handled via the schema_migrations table.
"""

# Schema version - increment on every schema change
SCHEMA_VERSION = 26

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
    # -------------------------------------------------------------------------
    # Power Pack: Secrets vault + AI providers (schema v13)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS vault_secrets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL DEFAULT 'generic'
            CHECK (kind IN ('api_key', 'token', 'password', 'generic')),
        ciphertext TEXT NOT NULL,
        encryption TEXT NOT NULL DEFAULT 'dpapi'
            CHECK (encryption IN ('dpapi', 'insecure_base64')),
        last4 TEXT NOT NULL DEFAULT '',
        hint TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_used_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS vault_audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        secret_name TEXT NOT NULL,
        action TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'local_user',
        metadata TEXT NOT NULL DEFAULT '{}',
        prev_hash TEXT NOT NULL DEFAULT '',
        entry_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_providers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL
            CHECK (kind IN ('ollama', 'openai', 'anthropic', 'google', 'openrouter', 'groq', 'mistral', 'deepseek', 'xai', 'custom')),
        base_url TEXT NOT NULL DEFAULT '',
        secret_name TEXT,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        default_model TEXT NOT NULL DEFAULT '',
        models TEXT NOT NULL DEFAULT '[]',
        extra_headers TEXT NOT NULL DEFAULT '{}',
        last_checked_at TEXT,
        last_status TEXT NOT NULL DEFAULT 'unknown',
        last_error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Power Pack: Guard engine, evidence vault, asset/exploration graph (v14)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS guard_policies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        scope TEXT NOT NULL DEFAULT 'global'
            CHECK (scope IN ('global', 'task', 'scan', 'agent', 'mcp')),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        allow_network INTEGER NOT NULL DEFAULT 0 CHECK (allow_network IN (0, 1)),
        allowed_tools TEXT NOT NULL DEFAULT '[]',
        blocked_tools TEXT NOT NULL DEFAULT '[]',
        allowed_paths TEXT NOT NULL DEFAULT '[]',
        require_approval INTEGER NOT NULL DEFAULT 1 CHECK (require_approval IN (0, 1)),
        max_runtime_seconds INTEGER NOT NULL DEFAULT 300,
        max_turns INTEGER NOT NULL DEFAULT 20,
        max_tokens INTEGER NOT NULL DEFAULT 100000,
        max_requests_per_minute INTEGER NOT NULL DEFAULT 30,
        rules TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS guard_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'general',
        status TEXT NOT NULL DEFAULT 'active'
            CHECK (status IN ('active', 'paused', 'completed', 'cancelled', 'failed')),
        policy_id INTEGER REFERENCES guard_policies(id) ON DELETE SET NULL,
        max_turns INTEGER NOT NULL DEFAULT 20,
        max_tokens INTEGER NOT NULL DEFAULT 100000,
        max_runtime_seconds INTEGER NOT NULL DEFAULT 300,
        max_requests_per_minute INTEGER NOT NULL DEFAULT 30,
        used_turns INTEGER NOT NULL DEFAULT 0,
        used_tokens INTEGER NOT NULL DEFAULT 0,
        request_timestamps TEXT NOT NULL DEFAULT '[]',
        started_at TEXT,
        ended_at TEXT,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS guard_decisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER REFERENCES guard_tasks(id) ON DELETE SET NULL,
        policy_id INTEGER REFERENCES guard_policies(id) ON DELETE SET NULL,
        actor TEXT NOT NULL DEFAULT 'system',
        action_type TEXT NOT NULL,
        tool_name TEXT NOT NULL DEFAULT '',
        payload_summary TEXT NOT NULL DEFAULT '',
        payload_hash TEXT NOT NULL DEFAULT '',
        decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny', 'require_approval')),
        reasons TEXT NOT NULL DEFAULT '[]',
        latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS sec_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_type TEXT NOT NULL
            CHECK (asset_type IN ('host', 'service', 'repo', 'file', 'dependency', 'domain', 'package', 'endpoint', 'other')),
        value TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual',
        metadata TEXT NOT NULL DEFAULT '{}',
        first_seen TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen TEXT NOT NULL DEFAULT (datetime('now')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (asset_type, value)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS sec_findings (
        id TEXT PRIMARY KEY,
        asset_id INTEGER REFERENCES sec_assets(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        severity TEXT NOT NULL DEFAULT 'medium'
            CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
        confidence TEXT NOT NULL DEFAULT 'medium'
            CHECK (confidence IN ('low', 'medium', 'high')),
        status TEXT NOT NULL DEFAULT 'hypothesis'
            CHECK (status IN ('hypothesis', 'verified', 'retest', 'resolved', 'false_positive')),
        domain TEXT NOT NULL DEFAULT 'other',
        source_tool TEXT NOT NULL DEFAULT '',
        deduplication_key TEXT NOT NULL UNIQUE,
        remediation TEXT NOT NULL DEFAULT '',
        risk_score REAL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        verified_at TEXT,
        resolved_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS sec_evidence (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        finding_id TEXT NOT NULL REFERENCES sec_findings(id) ON DELETE CASCADE,
        command TEXT NOT NULL DEFAULT '',
        reproducible_command TEXT NOT NULL DEFAULT '',
        tool_name TEXT NOT NULL DEFAULT '',
        tool_version TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL DEFAULT '',
        exit_code INTEGER,
        output_excerpt TEXT NOT NULL DEFAULT '',
        output_sha256 TEXT NOT NULL,
        stderr_excerpt TEXT NOT NULL DEFAULT '',
        observed_at TEXT NOT NULL DEFAULT (datetime('now')),
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS exploration_nodes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        parent_id INTEGER REFERENCES exploration_nodes(id) ON DELETE SET NULL,
        node_type TEXT NOT NULL
            CHECK (node_type IN ('asset', 'intent', 'fact', 'finding', 'hint', 'artifact')),
        key TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Power Pack: Code security analysis (schema v15)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS code_scans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        project_id INTEGER REFERENCES local_projects(id) ON DELETE SET NULL,
        target_path TEXT NOT NULL,
        tools TEXT NOT NULL DEFAULT '[]',
        allow_network INTEGER NOT NULL DEFAULT 0 CHECK (allow_network IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'awaiting_approval', 'running', 'completed', 'failed', 'cancelled')),
        approval_id INTEGER,
        summary TEXT NOT NULL DEFAULT '{}',
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS code_scan_findings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scan_id TEXT NOT NULL REFERENCES code_scans(id) ON DELETE CASCADE,
        fingerprint TEXT NOT NULL,
        tool TEXT NOT NULL,
        rule_id TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'sast',
        severity TEXT NOT NULL DEFAULT 'medium'
            CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        file_path TEXT NOT NULL DEFAULT '',
        line_start INTEGER,
        line_end INTEGER,
        package_name TEXT NOT NULL DEFAULT '',
        package_version TEXT NOT NULL DEFAULT '',
        fixed_version TEXT NOT NULL DEFAULT '',
        cwe TEXT NOT NULL DEFAULT '',
        cve TEXT NOT NULL DEFAULT '',
        remediation TEXT NOT NULL DEFAULT '',
        raw TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'false_positive', 'resolved', 'accepted')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (scan_id, fingerprint)
    )
    """,
    # -------------------------------------------------------------------------
    # Power Pack: Knowledge ingestion + chunk embeddings (schema v16)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS knowledge_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id INTEGER NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        token_estimate INTEGER NOT NULL DEFAULT 0,
        embedding BLOB,
        embedding_model TEXT NOT NULL DEFAULT '',
        embedding_status TEXT NOT NULL DEFAULT 'pending'
            CHECK (embedding_status IN ('pending', 'embedded', 'unavailable', 'error', 'skipped')),
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (document_id, chunk_index)
    )
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunks_fts USING fts5(
        content,
        content='knowledge_chunks',
        content_rowid='id'
    )
    """,
    """
    CREATE TRIGGER IF NOT EXISTS knowledge_chunks_ai AFTER INSERT ON knowledge_chunks BEGIN
        INSERT INTO knowledge_chunks_fts(rowid, content) VALUES (new.id, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS knowledge_chunks_ad AFTER DELETE ON knowledge_chunks BEGIN
        INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS knowledge_chunks_au AFTER UPDATE ON knowledge_chunks BEGIN
        INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
        INSERT INTO knowledge_chunks_fts(rowid, content) VALUES (new.id, new.content);
    END
    """,
    """
    CREATE TABLE IF NOT EXISTS knowledge_ingest_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id INTEGER REFERENCES knowledge_documents(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'running', 'completed', 'partial', 'failed', 'cancelled')),
        source_name TEXT NOT NULL DEFAULT '',
        chunks_total INTEGER NOT NULL DEFAULT 0,
        chunks_done INTEGER NOT NULL DEFAULT 0,
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT
    )
    """,
    # -------------------------------------------------------------------------
    # Power Pack: Multi-agent orchestration + learning lab (schema v17)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS agent_workflows (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        definition TEXT NOT NULL DEFAULT '{}',
        is_builtin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS agent_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        project_id INTEGER REFERENCES local_projects(id) ON DELETE SET NULL,
        workflow_id INTEGER REFERENCES agent_workflows(id) ON DELETE SET NULL,
        provider_id INTEGER REFERENCES ai_providers(id) ON DELETE SET NULL,
        model TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'queued'
            CHECK (status IN ('queued', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'paused')),
        priority INTEGER NOT NULL DEFAULT 0,
        budget TEXT NOT NULL DEFAULT '{}',
        context TEXT NOT NULL DEFAULT '{}',
        result TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS agent_job_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES agent_jobs(id) ON DELETE CASCADE,
        parent_id INTEGER REFERENCES agent_job_tasks(id) ON DELETE SET NULL,
        agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
        role TEXT NOT NULL DEFAULT 'worker',
        title TEXT NOT NULL,
        instruction TEXT NOT NULL DEFAULT '',
        tool TEXT NOT NULL DEFAULT 'none'
            CHECK (tool IN ('none', 'read_file', 'write_file', 'terminal', 'knowledge_search')),
        tool_input TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'running', 'awaiting_approval', 'completed', 'failed', 'skipped', 'cancelled')),
        order_index INTEGER NOT NULL DEFAULT 0,
        depends_on TEXT NOT NULL DEFAULT '[]',
        output TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        exit_code INTEGER,
        approval_id INTEGER,
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS agent_job_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES agent_jobs(id) ON DELETE CASCADE,
        task_id INTEGER REFERENCES agent_job_tasks(id) ON DELETE SET NULL,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'system',
        summary TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS agent_artifacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES agent_jobs(id) ON DELETE CASCADE,
        task_id INTEGER REFERENCES agent_job_tasks(id) ON DELETE SET NULL,
        kind TEXT NOT NULL DEFAULT 'note'
            CHECK (kind IN ('note', 'report', 'file_patch', 'diff', 'finding')),
        path TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        sha256 TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS eval_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        dataset TEXT NOT NULL DEFAULT '[]',
        models TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
        metrics TEXT NOT NULL DEFAULT '{}',
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS eval_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
        case_index INTEGER NOT NULL,
        case_name TEXT NOT NULL DEFAULT '',
        provider_id INTEGER,
        model TEXT NOT NULL DEFAULT '',
        prompt TEXT NOT NULL,
        output TEXT NOT NULL DEFAULT '',
        latency_ms INTEGER,
        tokens_in INTEGER,
        tokens_out INTEGER,
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Power Pack: MCP servers + playbooks (schema v18)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS mcp_servers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        command TEXT NOT NULL,
        args TEXT NOT NULL DEFAULT '[]',
        env TEXT NOT NULL DEFAULT '{}',
        secret_refs TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        requires_approval INTEGER NOT NULL DEFAULT 1 CHECK (requires_approval IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'disconnected'
            CHECK (status IN ('disconnected', 'connected', 'error')),
        tools TEXT NOT NULL DEFAULT '[]',
        last_error TEXT NOT NULL DEFAULT '',
        last_connected_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS mcp_tool_calls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        server_id INTEGER NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
        tool_name TEXT NOT NULL,
        arguments TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending_approval'
            CHECK (status IN ('pending_approval', 'approved', 'denied', 'completed', 'failed', 'cancelled')),
        result TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        approved_at TEXT,
        executed_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS playbooks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'general',
        inputs TEXT NOT NULL DEFAULT '[]',
        steps TEXT NOT NULL DEFAULT '[]',
        is_builtin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Power Pack: Code editor revisions (schema v19)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS editor_revisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES local_projects(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        previous_content TEXT NOT NULL DEFAULT '',
        previous_sha256 TEXT NOT NULL DEFAULT '',
        new_sha256 TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL DEFAULT 'save',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # OSINT Intelligence Centre (schema v20)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS osint_investigations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        investigation_type TEXT NOT NULL DEFAULT 'passive'
            CHECK (investigation_type IN ('passive', 'authorized_active')),
        target TEXT NOT NULL,
        target_type TEXT NOT NULL
            CHECK (target_type IN ('domain', 'ip', 'asn', 'organization', 'repository', 'url', 'certificate_fingerprint', 'hash_ioc')),
        authorization_status TEXT NOT NULL DEFAULT 'pending'
            CHECK (authorization_status IN ('pending', 'authorized', 'revoked', 'expired')),
        scope_definition TEXT NOT NULL DEFAULT '[]',
        collection_mode TEXT NOT NULL DEFAULT 'passive'
            CHECK (collection_mode IN ('passive', 'authorized_active')),
        status TEXT NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft', 'active', 'paused', 'completed', 'archived', 'cancelled')),
        owner TEXT NOT NULL DEFAULT 'user',
        tags TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        archived_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_collection_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT NOT NULL REFERENCES osint_investigations(id) ON DELETE CASCADE,
        collector_name TEXT NOT NULL,
        collector_version TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL,
        target_type TEXT NOT NULL,
        collection_mode TEXT NOT NULL DEFAULT 'passive',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'authorized', 'running', 'completed', 'failed', 'cancelled', 'skipped')),
        authorization_required INTEGER NOT NULL DEFAULT 1 CHECK (authorization_required IN (0, 1)),
        authorization_granted INTEGER NOT NULL DEFAULT 0 CHECK (authorization_granted IN (0, 1)),
        authorization_id INTEGER,
        error TEXT NOT NULL DEFAULT '',
        result_count INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_entities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT NOT NULL REFERENCES osint_investigations(id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL
            CHECK (entity_type IN ('domain', 'subdomain', 'ip', 'asn', 'organization', 'repository', 'certificate', 'url', 'ioc', 'technology', 'public_source')),
        entity_value TEXT NOT NULL,
        normalized_value TEXT NOT NULL DEFAULT '',
        first_seen TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen TEXT NOT NULL DEFAULT (datetime('now')),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (investigation_id, entity_type, normalized_value)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_relationships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT NOT NULL REFERENCES osint_investigations(id) ON DELETE CASCADE,
        source_entity_id INTEGER NOT NULL REFERENCES osint_entities(id) ON DELETE CASCADE,
        target_entity_id INTEGER NOT NULL REFERENCES osint_entities(id) ON DELETE CASCADE,
        relationship_type TEXT NOT NULL DEFAULT 'associated_with',
        evidence TEXT NOT NULL DEFAULT '{}',
        confidence TEXT NOT NULL DEFAULT 'medium'
            CHECK (confidence IN ('low', 'medium', 'high')),
        source TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (investigation_id, source_entity_id, target_entity_id, relationship_type)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT NOT NULL REFERENCES osint_investigations(id) ON DELETE CASCADE,
        collection_job_id INTEGER REFERENCES osint_collection_jobs(id) ON DELETE SET NULL,
        entity_id INTEGER REFERENCES osint_entities(id) ON DELETE SET NULL,
        observation_type TEXT NOT NULL DEFAULT 'raw',
        raw_observation TEXT NOT NULL DEFAULT '',
        normalized_observation TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        source_url TEXT DEFAULT '',
        collector_name TEXT NOT NULL DEFAULT '',
        collector_version TEXT NOT NULL DEFAULT '',
        confidence TEXT NOT NULL DEFAULT 'medium'
            CHECK (confidence IN ('low', 'medium', 'high')),
        verification_status TEXT NOT NULL DEFAULT 'unverified'
            CHECK (verification_status IN ('unverified', 'verified', 'false_positive', 'conflicting')),
        evidence_hash TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_evidence_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT NOT NULL REFERENCES osint_investigations(id) ON DELETE CASCADE,
        observation_id INTEGER REFERENCES osint_observations(id) ON DELETE SET NULL,
        evidence_type TEXT NOT NULL DEFAULT 'record',
        original_observation TEXT NOT NULL DEFAULT '',
        normalized_observation TEXT NOT NULL DEFAULT '',
        file_path TEXT DEFAULT '',
        content_hash TEXT NOT NULL DEFAULT '',
        source_url TEXT DEFAULT '',
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        collector_name TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]',
        confidence TEXT NOT NULL DEFAULT 'medium'
            CHECK (confidence IN ('low', 'medium', 'high')),
        verification_state TEXT NOT NULL DEFAULT 'unverified'
            CHECK (verification_state IN ('unverified', 'verified', 'false_positive', 'conflicting')),
        related_entities TEXT NOT NULL DEFAULT '[]',
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_monitoring_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT NOT NULL REFERENCES osint_investigations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        target TEXT NOT NULL,
        target_type TEXT NOT NULL,
        schedule_cron TEXT NOT NULL DEFAULT '0 */6 * * *',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        collectors TEXT NOT NULL DEFAULT '[]',
        change_detection INTEGER NOT NULL DEFAULT 1 CHECK (change_detection IN (0, 1)),
        notification_enabled INTEGER NOT NULL DEFAULT 0 CHECK (notification_enabled IN (0, 1)),
        last_run_at TEXT,
        next_run_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_monitoring_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monitoring_rule_id INTEGER NOT NULL REFERENCES osint_monitoring_rules(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL DEFAULT 'change_detected'
            CHECK (event_type IN ('change_detected', 'new_observation', 'collection_error', 'no_change')),
        description TEXT NOT NULL DEFAULT '',
        entity_type TEXT DEFAULT '',
        entity_value TEXT DEFAULT '',
        previous_value TEXT DEFAULT '',
        current_value TEXT DEFAULT '',
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        notification_sent INTEGER NOT NULL DEFAULT 0 CHECK (notification_sent IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_provider_configs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider_name TEXT NOT NULL UNIQUE,
        provider_type TEXT NOT NULL DEFAULT 'passive'
            CHECK (provider_type IN ('passive', 'active', 'threat_intel', 'certificate_transparency')),
        base_url TEXT DEFAULT '',
        api_key_secret_name TEXT DEFAULT '',
        rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
        timeout_seconds INTEGER NOT NULL DEFAULT 30,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        health_status TEXT NOT NULL DEFAULT 'unknown'
            CHECK (health_status IN ('healthy', 'unhealthy', 'unknown', 'rate_limited')),
        last_checked_at TEXT,
        last_error TEXT NOT NULL DEFAULT '',
        usage_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS osint_audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investigation_id TEXT REFERENCES osint_investigations(id) ON DELETE SET NULL,
        actor TEXT NOT NULL DEFAULT 'user',
        action_type TEXT NOT NULL,
        target_type TEXT DEFAULT '',
        target_value TEXT DEFAULT '',
        decision TEXT NOT NULL DEFAULT 'allow'
            CHECK (decision IN ('allow', 'deny', 'require_approval')),
        reasons TEXT NOT NULL DEFAULT '[]',
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Custom VPN (WireGuard-based control plane, schema v21)
    # Private keys NEVER stored here — only in the encrypted Secrets Vault.
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS vpn_peers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        public_key TEXT NOT NULL,
        allowed_ips TEXT NOT NULL DEFAULT '10.8.0.2/32',
        endpoint TEXT NOT NULL DEFAULT '',
        persistent_keepalive INTEGER NOT NULL DEFAULT 25,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        last_handshake_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Universal Capability Registry: tools, skills, executions (schema v22)
    # Detection fields (binary_path/version/health) are refreshed at runtime;
    # a tool is only marked operational when its adapter actually works.
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS capability_tools (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'utility',
        vendor TEXT NOT NULL DEFAULT '',
        license TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        adapter_kind TEXT NOT NULL DEFAULT 'none'
            CHECK (adapter_kind IN ('binary', 'api', 'internal', 'docker_artex', 'none')),
        binary_name TEXT NOT NULL DEFAULT '',
        version_args TEXT NOT NULL DEFAULT '[]',
        install_hint TEXT NOT NULL DEFAULT '',
        requires_network INTEGER NOT NULL DEFAULT 0 CHECK (requires_network IN (0, 1)),
        requires_approval INTEGER NOT NULL DEFAULT 1 CHECK (requires_approval IN (0, 1)),
        risk TEXT NOT NULL DEFAULT 'low'
            CHECK (risk IN ('low', 'medium', 'high', 'critical')),
        timeout_seconds INTEGER NOT NULL DEFAULT 60,
        permissions TEXT NOT NULL DEFAULT '[]',
        input_schema TEXT NOT NULL DEFAULT '{}',
        output_schema TEXT NOT NULL DEFAULT '{}',
        docs TEXT NOT NULL DEFAULT '',
        test_status TEXT NOT NULL DEFAULT 'not_tested'
            CHECK (test_status IN ('passed', 'partial', 'not_tested', 'not_applicable')),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        binary_path TEXT NOT NULL DEFAULT '',
        detected_version TEXT NOT NULL DEFAULT '',
        health_status TEXT NOT NULL DEFAULT 'unknown'
            CHECK (health_status IN ('operational', 'installed_misconfigured', 'not_installed', 'unsupported', 'missing_dependency', 'disabled', 'failed_health_check', 'unknown')),
        last_checked_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS capability_skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'foundation',
        difficulty TEXT NOT NULL DEFAULT 'beginner'
            CHECK (difficulty IN ('beginner', 'intermediate', 'advanced', 'expert')),
        version TEXT NOT NULL DEFAULT '1.0.0',
        description TEXT NOT NULL DEFAULT '',
        instructions TEXT NOT NULL DEFAULT '',
        required_tools TEXT NOT NULL DEFAULT '[]',
        permissions TEXT NOT NULL DEFAULT '[]',
        risk TEXT NOT NULL DEFAULT 'low'
            CHECK (risk IN ('low', 'medium', 'high', 'critical')),
        workflow TEXT NOT NULL DEFAULT '[]',
        input_schema TEXT NOT NULL DEFAULT '{}',
        output_schema TEXT NOT NULL DEFAULT '{}',
        timeout_seconds INTEGER NOT NULL DEFAULT 60,
        docs TEXT NOT NULL DEFAULT '',
        test_status TEXT NOT NULL DEFAULT 'not_tested'
            CHECK (test_status IN ('passed', 'partial', 'not_tested', 'not_applicable')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS capability_executions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK (kind IN ('tool', 'skill')),
        tool_id TEXT NOT NULL DEFAULT '',
        skill_id TEXT NOT NULL DEFAULT '',
        inputs TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'awaiting_approval', 'running', 'completed', 'failed', 'cancelled')),
        output TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        approval_id INTEGER,
        duration_ms INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # ELEVYN Academy persistence (schema v24)
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS academy_progress (
        module_id TEXT NOT NULL,
        lesson_id TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
        time_spent_seconds INTEGER NOT NULL DEFAULT 0 CHECK (time_spent_seconds >= 0),
        completed_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (module_id, lesson_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS academy_bookmarks (
        module_id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS academy_recently_viewed (
        module_id TEXT PRIMARY KEY,
        viewed_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS academy_tours (
        tour_id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'not_started'
            CHECK (status IN ('not_started', 'in_progress', 'completed', 'skipped')),
        current_step INTEGER NOT NULL DEFAULT 0 CHECK (current_step >= 0),
        total_steps INTEGER NOT NULL DEFAULT 0 CHECK (total_steps >= 0),
        started_at TEXT,
        completed_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS academy_onboarding (
        profile_id TEXT PRIMARY KEY,
        dismissed INTEGER NOT NULL DEFAULT 0 CHECK (dismissed IN (0, 1)),
        dismissed_at TEXT,
        dismissed_by TEXT NOT NULL DEFAULT '',
        last_opened_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Platform Power Upgrade (schema v25): cases, reports, audit chain,
    # automation, prompt library, webhooks/plugins, backup records
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS cases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'active', 'on_hold', 'closed')),
        severity TEXT NOT NULL DEFAULT 'medium'
            CHECK (severity IN ('low', 'medium', 'high', 'critical')),
        owner TEXT NOT NULL DEFAULT 'local_user',
        tags TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS case_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL DEFAULT 'note'
            CHECK (item_type IN ('note', 'investigation', 'asset', 'finding', 'evidence', 'scan', 'job', 'observation', 'report', 'link')),
        item_id TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        sha256 TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS case_timeline_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'local_user',
        summary TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'case'
            CHECK (kind IN ('case', 'investigation', 'audit', 'agent', 'platform')),
        case_id INTEGER REFERENCES cases(id) ON DELETE SET NULL,
        format TEXT NOT NULL DEFAULT 'markdown'
            CHECK (format IN ('markdown', 'html', 'json')),
        summary TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        sha256 TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS audit_chain_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'platform',
        actor TEXT NOT NULL DEFAULT 'local_user',
        entity_type TEXT NOT NULL DEFAULT '',
        entity_id TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        prev_hash TEXT NOT NULL DEFAULT '',
        entry_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS automation_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playbook_id INTEGER NOT NULL REFERENCES playbooks(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT '',
        interval_minutes INTEGER NOT NULL DEFAULT 60
            CHECK (interval_minutes >= 5 AND interval_minutes <= 10080),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        next_run_at TEXT,
        last_run_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS automation_triggers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playbook_id INTEGER NOT NULL REFERENCES playbooks(id) ON DELETE CASCADE,
        event_name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS playbook_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playbook_id INTEGER NOT NULL REFERENCES playbooks(id) ON DELETE CASCADE,
        playbook_name TEXT NOT NULL DEFAULT '',
        trigger_type TEXT NOT NULL DEFAULT 'manual'
            CHECK (trigger_type IN ('manual', 'schedule', 'event', 'webhook')),
        status TEXT NOT NULL DEFAULT 'running'
            CHECK (status IN ('queued', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled')),
        inputs TEXT NOT NULL DEFAULT '{}',
        compiled_steps TEXT NOT NULL DEFAULT '[]',
        step_results TEXT NOT NULL DEFAULT '[]',
        result_markdown TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        agent_job_id INTEGER,
        case_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        completed_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS prompt_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        description TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        variables TEXT NOT NULL DEFAULT '[]',
        tags TEXT NOT NULL DEFAULT '[]',
        is_builtin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS webhook_endpoints (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        event_types TEXT NOT NULL DEFAULT '["*"]',
        secret TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        last_status INTEGER,
        last_error TEXT NOT NULL DEFAULT '',
        last_delivery_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        endpoint_id INTEGER NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        status_code INTEGER,
        error TEXT NOT NULL DEFAULT '',
        delivered INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS plugin_registry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        version TEXT NOT NULL DEFAULT '1.0.0',
        description TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'prompt_pack'
            CHECK (kind IN ('prompt_pack', 'playbook_pack', 'webhook', 'mcp_preset')),
        manifest TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        installed_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS backup_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT NOT NULL UNIQUE,
        encrypted INTEGER NOT NULL DEFAULT 1 CHECK (encrypted IN (0, 1)),
        trigger_type TEXT NOT NULL DEFAULT 'manual',
        status TEXT NOT NULL DEFAULT 'completed'
            CHECK (status IN ('completed', 'failed')),
        size_bytes INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    # -------------------------------------------------------------------------
    # Beginner Security Platform (schema v26): safe checks, monitoring
    # -------------------------------------------------------------------------
    """
    CREATE TABLE IF NOT EXISTS safe_check_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL DEFAULT 'domain'
            CHECK (kind IN ('domain', 'secrets')),
        target TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed'
            CHECK (status IN ('completed', 'failed')),
        score INTEGER NOT NULL DEFAULT 100 CHECK (score >= 0 AND score <= 100),
        findings TEXT NOT NULL DEFAULT '[]',
        summary TEXT NOT NULL DEFAULT '{}',
        case_id INTEGER REFERENCES cases(id) ON DELETE SET NULL,
        report_id INTEGER,
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS monitor_watches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'domain'
            CHECK (kind IN ('domain', 'path')),
        target TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        last_checked_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS monitor_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        watch_id INTEGER NOT NULL REFERENCES monitor_watches(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'ok',
        summary TEXT NOT NULL DEFAULT '{}',
        changes TEXT NOT NULL DEFAULT '[]',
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
    "CREATE INDEX IF NOT EXISTS idx_vault_audit_events_secret ON vault_audit_events(secret_name)",
    "CREATE INDEX IF NOT EXISTS idx_vault_audit_events_created_at ON vault_audit_events(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_ai_providers_enabled ON ai_providers(enabled)",
    "CREATE INDEX IF NOT EXISTS idx_guard_policies_scope ON guard_policies(scope)",
    "CREATE INDEX IF NOT EXISTS idx_guard_tasks_status ON guard_tasks(status)",
    "CREATE INDEX IF NOT EXISTS idx_guard_decisions_task_id ON guard_decisions(task_id)",
    "CREATE INDEX IF NOT EXISTS idx_guard_decisions_created_at ON guard_decisions(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_guard_decisions_decision ON guard_decisions(decision)",
    "CREATE INDEX IF NOT EXISTS idx_sec_findings_status ON sec_findings(status)",
    "CREATE INDEX IF NOT EXISTS idx_sec_findings_severity ON sec_findings(severity)",
    "CREATE INDEX IF NOT EXISTS idx_sec_findings_asset_id ON sec_findings(asset_id)",
    "CREATE INDEX IF NOT EXISTS idx_sec_findings_domain ON sec_findings(domain)",
    "CREATE INDEX IF NOT EXISTS idx_sec_evidence_finding_id ON sec_evidence(finding_id)",
    "CREATE INDEX IF NOT EXISTS idx_exploration_nodes_run_id ON exploration_nodes(run_id)",
    "CREATE INDEX IF NOT EXISTS idx_exploration_nodes_parent_id ON exploration_nodes(parent_id)",
    "CREATE INDEX IF NOT EXISTS idx_code_scans_status ON code_scans(status)",
    "CREATE INDEX IF NOT EXISTS idx_code_scans_project_id ON code_scans(project_id)",
    "CREATE INDEX IF NOT EXISTS idx_code_scans_created_at ON code_scans(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_code_scan_findings_scan_id ON code_scan_findings(scan_id)",
    "CREATE INDEX IF NOT EXISTS idx_code_scan_findings_severity ON code_scan_findings(severity)",
    "CREATE INDEX IF NOT EXISTS idx_code_scan_findings_fingerprint ON code_scan_findings(fingerprint)",
    "CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_document_id ON knowledge_chunks(document_id)",
    "CREATE INDEX IF NOT EXISTS idx_knowledge_ingest_jobs_document_id ON knowledge_ingest_jobs(document_id)",
    "CREATE INDEX IF NOT EXISTS idx_knowledge_ingest_jobs_status ON knowledge_ingest_jobs(status)",
    "CREATE INDEX IF NOT EXISTS idx_agent_jobs_status ON agent_jobs(status)",
    "CREATE INDEX IF NOT EXISTS idx_agent_jobs_created_at ON agent_jobs(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_agent_job_tasks_job_id ON agent_job_tasks(job_id)",
    "CREATE INDEX IF NOT EXISTS idx_agent_job_tasks_status ON agent_job_tasks(status)",
    "CREATE INDEX IF NOT EXISTS idx_agent_job_events_job_id ON agent_job_events(job_id)",
    "CREATE INDEX IF NOT EXISTS idx_agent_job_events_created_at ON agent_job_events(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_agent_artifacts_job_id ON agent_artifacts(job_id)",
    "CREATE INDEX IF NOT EXISTS idx_eval_runs_status ON eval_runs(status)",
    "CREATE INDEX IF NOT EXISTS idx_eval_results_run_id ON eval_results(run_id)",
    "CREATE INDEX IF NOT EXISTS idx_mcp_tool_calls_server_id ON mcp_tool_calls(server_id)",
    "CREATE INDEX IF NOT EXISTS idx_mcp_tool_calls_status ON mcp_tool_calls(status)",
    "CREATE INDEX IF NOT EXISTS idx_editor_revisions_project_path ON editor_revisions(project_id, path)",
    # OSINT Intelligence Centre indexes (schema v20)
    "CREATE INDEX IF NOT EXISTS idx_osint_investigations_status ON osint_investigations(status)",
    "CREATE INDEX IF NOT EXISTS idx_osint_investigations_target ON osint_investigations(target)",
    "CREATE INDEX IF NOT EXISTS idx_osint_investigations_target_type ON osint_investigations(target_type)",
    "CREATE INDEX IF NOT EXISTS idx_osint_investigations_created_at ON osint_investigations(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_osint_collection_jobs_investigation_id ON osint_collection_jobs(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_collection_jobs_status ON osint_collection_jobs(status)",
    "CREATE INDEX IF NOT EXISTS idx_osint_entities_investigation_id ON osint_entities(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_entities_type_value ON osint_entities(entity_type, normalized_value)",
    "CREATE INDEX IF NOT EXISTS idx_osint_relationships_investigation_id ON osint_relationships(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_relationships_source_entity ON osint_relationships(source_entity_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_relationships_target_entity ON osint_relationships(target_entity_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_observations_investigation_id ON osint_observations(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_observations_entity_id ON osint_observations(entity_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_observations_source ON osint_observations(source)",
    "CREATE INDEX IF NOT EXISTS idx_osint_evidence_investigation_id ON osint_evidence_items(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_monitoring_rules_investigation_id ON osint_monitoring_rules(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_monitoring_rules_enabled ON osint_monitoring_rules(enabled)",
    "CREATE INDEX IF NOT EXISTS idx_osint_monitoring_events_rule_id ON osint_monitoring_events(monitoring_rule_id)",
    "CREATE INDEX IF NOT EXISTS idx_osint_provider_configs_enabled ON osint_provider_configs(enabled)",
    "CREATE INDEX IF NOT EXISTS idx_osint_audit_events_investigation_id ON osint_audit_events(investigation_id)",
    "CREATE INDEX IF NOT EXISTS idx_vpn_peers_enabled ON vpn_peers(enabled)",
    "CREATE INDEX IF NOT EXISTS idx_capability_tools_category ON capability_tools(category)",
    "CREATE INDEX IF NOT EXISTS idx_capability_tools_health ON capability_tools(health_status)",
    "CREATE INDEX IF NOT EXISTS idx_capability_skills_category ON capability_skills(category)",
    "CREATE INDEX IF NOT EXISTS idx_capability_executions_kind ON capability_executions(kind)",
    "CREATE INDEX IF NOT EXISTS idx_capability_executions_tool_id ON capability_executions(tool_id)",
    "CREATE INDEX IF NOT EXISTS idx_capability_executions_skill_id ON capability_executions(skill_id)",
    "CREATE INDEX IF NOT EXISTS idx_capability_executions_created_at ON capability_executions(created_at DESC)",
    # ELEVYN Academy indexes (schema v24)
    "CREATE INDEX IF NOT EXISTS idx_academy_progress_module ON academy_progress(module_id)",
    "CREATE INDEX IF NOT EXISTS idx_academy_progress_updated_at ON academy_progress(updated_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_academy_bookmarks_created_at ON academy_bookmarks(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_academy_recently_viewed_at ON academy_recently_viewed(viewed_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_academy_tours_updated_at ON academy_tours(updated_at DESC)",
    # Platform Power Upgrade indexes (schema v25)
    "CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status)",
    "CREATE INDEX IF NOT EXISTS idx_cases_updated_at ON cases(updated_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_case_items_case_id ON case_items(case_id)",
    "CREATE INDEX IF NOT EXISTS idx_case_items_type ON case_items(item_type)",
    "CREATE INDEX IF NOT EXISTS idx_case_timeline_case_id ON case_timeline_events(case_id)",
    "CREATE INDEX IF NOT EXISTS idx_case_timeline_created_at ON case_timeline_events(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_reports_case_id ON reports(case_id)",
    "CREATE INDEX IF NOT EXISTS idx_reports_kind ON reports(kind)",
    "CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_audit_chain_event_type ON audit_chain_events(event_type)",
    "CREATE INDEX IF NOT EXISTS idx_audit_chain_category ON audit_chain_events(category)",
    "CREATE INDEX IF NOT EXISTS idx_audit_chain_created_at ON audit_chain_events(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_automation_schedules_playbook_id ON automation_schedules(playbook_id)",
    "CREATE INDEX IF NOT EXISTS idx_automation_schedules_next_run_at ON automation_schedules(next_run_at)",
    "CREATE INDEX IF NOT EXISTS idx_automation_triggers_playbook_id ON automation_triggers(playbook_id)",
    "CREATE INDEX IF NOT EXISTS idx_automation_triggers_event_name ON automation_triggers(event_name)",
    "CREATE INDEX IF NOT EXISTS idx_playbook_runs_playbook_id ON playbook_runs(playbook_id)",
    "CREATE INDEX IF NOT EXISTS idx_playbook_runs_status ON playbook_runs(status)",
    "CREATE INDEX IF NOT EXISTS idx_playbook_runs_created_at ON playbook_runs(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_prompt_templates_category ON prompt_templates(category)",
    "CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_endpoint_id ON webhook_deliveries(endpoint_id)",
    "CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_created_at ON webhook_deliveries(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_backup_records_created_at ON backup_records(created_at DESC)",
    # Beginner Security Platform indexes (schema v26)
    "CREATE INDEX IF NOT EXISTS idx_safe_check_runs_kind ON safe_check_runs(kind)",
    "CREATE INDEX IF NOT EXISTS idx_safe_check_runs_created_at ON safe_check_runs(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_monitor_watches_enabled ON monitor_watches(enabled)",
    "CREATE INDEX IF NOT EXISTS idx_monitor_snapshots_watch_id ON monitor_snapshots(watch_id)",
    "CREATE INDEX IF NOT EXISTS idx_monitor_snapshots_created_at ON monitor_snapshots(created_at DESC)",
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
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('embedding_model', 'nomic-embed-text')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('rag_enabled', 'true')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('rag_top_k', '5')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('vpn_enabled', 'false')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('vpn_interface', 'elevyn')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('vpn_listen_port', '51820')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('vpn_address', '10.8.0.1/24')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('vpn_dns', '1.1.1.1')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('vpn_public_endpoint', '')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('execution_profile', 'workspace')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('model_router_enabled', 'false')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('model_router_simple_model', 'qwen3.5:4b')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('model_router_complex_model', 'qwen3.5:4b')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('model_router_fallback_models', '[]')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('backup_schedule_enabled', 'false')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('backup_interval_hours', '24')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('backup_retention_count', '10')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('backup_last_run_at', '')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('setup_completed', 'false')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('beginner_mode', 'true')",
    "INSERT OR IGNORE INTO application_settings (setting_key, setting_value) VALUES ('monitoring_enabled', 'false')",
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
    (13, "vault_and_ai_providers"),
    (14, "guard_evidence_graph"),
    (15, "code_security_audit"),
    (16, "knowledge_rag"),
    (17, "multi_agent_orchestration"),
    (18, "mcp_and_playbooks"),
    (19, "editor_revisions"),
    (20, "osint_intelligence_centre"),
    (21, "vpn_peers"),
    (22, "capability_registry"),
    (23, "capability_registry_metadata"),
    (24, "academy_state"),
    (25, "platform_power_upgrade"),
    (26, "beginner_security_platform"),
]

# Idempotent additive column migrations for databases created before a version.
# Each entry: (version, table, column, column_definition).
SCHEMA_COLUMN_MIGRATIONS = [
    (23, "capability_tools", "permissions", "TEXT NOT NULL DEFAULT '[]'"),
    (23, "capability_tools", "input_schema", "TEXT NOT NULL DEFAULT '{}'"),
    (23, "capability_tools", "output_schema", "TEXT NOT NULL DEFAULT '{}'"),
    (23, "capability_tools", "docs", "TEXT NOT NULL DEFAULT ''"),
    (
        23,
        "capability_tools",
        "test_status",
        "TEXT NOT NULL DEFAULT 'not_tested' "
        "CHECK (test_status IN ('passed', 'partial', 'not_tested', 'not_applicable'))",
    ),
    (23, "capability_skills", "input_schema", "TEXT NOT NULL DEFAULT '{}'"),
    (23, "capability_skills", "output_schema", "TEXT NOT NULL DEFAULT '{}'"),
    (23, "capability_skills", "timeout_seconds", "INTEGER NOT NULL DEFAULT 60"),
    (23, "capability_skills", "docs", "TEXT NOT NULL DEFAULT ''"),
    (
        23,
        "capability_skills",
        "test_status",
        "TEXT NOT NULL DEFAULT 'not_tested' "
        "CHECK (test_status IN ('passed', 'partial', 'not_tested', 'not_applicable'))",
    ),
]

INSERT_SCHEMA_VERSION = [
    f"INSERT OR IGNORE INTO schema_migrations (version, name) VALUES ({version}, '{name}')"
    for version, name in SCHEMA_MIGRATIONS
]
