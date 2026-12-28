# ELEVYN.LOG - Master Tool Registry

**Date:** 2026-12-28  
**Status:** Active Development

## Tool Registry Schema

| Field | Type | Description |
|-------|------|-------------|
| tool_id | string | Unique identifier |
| name | string | Human-readable name |
| category | string | Tool category |
| description | string | Description |
| version | string | Tool version |
| installation_status | string | installed/not_installed/unknown/unavailable |
| availability_status | string | available/unavailable/unknown |
| os_compatibility | list | Compatible OS versions |
| required_permissions | list | Required permissions |
| input_schema | object | JSON schema for input |
| output_schema | object | JSON schema for output |
| risk_classification | string | low/medium/high/critical |
| network_requirements | list | Required network access |
| execution_method | string | powershell/cmd/docker/windows_sandbox/vm/python/binary |
| documentation | string | Documentation URL or text |
| test_status | string | untested/tested/failed |

## Tool Categories

| Category | Description |
|----------|-------------|
| reconnaissance | Domain/IP discovery, network scanning |
| web_app_security | Web app scanning, API testing |
| vulnerability_assessment | Vulnerability scanning, CVE lookup |
| network_security | Packet analysis, firewall review |
| source_code_security | SAST, SCA, secret scanning |
| cloud_infrastructure | Cloud config, container scanning |
| osint_threat_intel | OSINT, threat intel |
| digital_forensics | Log analysis, evidence collection |
| malware_analysis | Static analysis, YARA scanning |
| security_automation | Scheduled scans, reporting |
| utility | General utilities |

## Detection Status

Tools are detected on the local system via:
- shutil.which() for PATH lookup
- Known install paths
- Version command execution

**NOT** auto-installed. User must explicitly install tools.

## Tool Execution

All tool execution goes through:
1. Policy classifier (risk assessment)
2. Approval gateway (human approval for medium+ risk)
3. Execution adapter (PowerShell/Docker/Direct)
4. Output capture and redaction
5. Audit logging
