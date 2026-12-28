# ELEVYN.LOG - Master Skills Registry

**Date:** 2026-12-28  
**Status:** Planned

## Skill Categories

| Category | Description |
|----------|-------------|
| reconnaissance | Asset discovery, network scanning |
| web_app_security | Web app security testing |
| vulnerability_assessment | Vulnerability scanning, triage |
| network_security | Network analysis, firewall review |
| source_code_security | SAST, SCA, secret scanning |
| cloud_infrastructure | Cloud config, container security |
| osint_threat_intel | OSINT, threat intel |
| digital_forensics | Log analysis, evidence collection |
| malware_analysis | Static analysis, YARA scanning |
| security_automation | Scheduled scans, reporting |
| reporting | Security report generation |

## Skill Schema

| Field | Type | Description |
|-------|------|-------------|
| skill_id | string | Unique identifier |
| name | string | Skill name |
| category | string | Skill category |
| objective | string | What the skill accomplishes |
| description | string | Detailed description |
| required_tools | list | Tools needed |
| required_permissions | list | Permissions needed |
| input_parameters | list | Input parameters |
| execution_workflow | list | Step-by-step workflow |
| expected_outputs | list | Expected outputs |
| safety_boundaries | list | Safety constraints |
| validation_criteria | list | How to validate results |
| references | list | Reference documents |
| version | string | Skill version |
| is_enabled | boolean | Enabled/disabled |
| created_at | datetime | Creation timestamp |
| updated_at | datetime | Last update |

## Skill Execution Lifecycle

1. User selects skill
2. System checks required tools are available
3. System checks required permissions
4. User approves execution
5. Skill executes via tool gateway
6. Results captured and stored
7. Findings recorded if applicable

## Planned Skills

| Skill ID | Name | Category | Status |
|----------|------|----------|--------|
| skill-001 | Web App Security Assessment | web_app_security | Planned |
| skill-002 | API Security Assessment | web_app_security | Planned |
| skill-003 | External Attack Surface Assessment | reconnaissance | Planned |
| skill-004 | Network Security Audit | network_security | Planned |
| skill-005 | Vulnerability Triage | vulnerability_assessment | Planned |
| skill-006 | CVE Investigation | vulnerability_assessment | Planned |
| skill-007 | OWASP Assessment | web_app_security | Planned |
| skill-008 | Cloud Security Review | cloud_infrastructure | Planned |
| skill-009 | Container Security Review | cloud_infrastructure | Planned |
| skill-010 | Source Code Security Audit | source_code_security | Planned |
| skill-011 | Secret Exposure Investigation | source_code_security | Planned |
| skill-012 | OSINT Investigation | osint_threat_intel | Planned |
| skill-013 | Threat Intelligence Analysis | osint_threat_intel | Planned |
| skill-014 | Incident Response | digital_forensics | Planned |
| skill-015 | Windows Security Audit | source_code_security | Planned |
| skill-016 | Linux Security Audit | source_code_security | Planned |
| skill-017 | Malware Static Analysis | malware_analysis | Planned |
| skill-018 | Digital Evidence Analysis | digital_forensics | Planned |
| skill-019 | Security Report Generation | reporting | Planned |
