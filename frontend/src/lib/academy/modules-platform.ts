import type { AcademyModule } from "./types";

export const PLATFORM_MODULES: AcademyModule[] = [
  {
    id: "tools-academy",
    order: 6,
    title: "Tools Academy",
    description:
      "Understand the 90-tool capability registry, real health statuses, adapter kinds, approvals, SSRF guards, and how to diagnose unavailable tools.",
    overview:
      "Tools are the executable edge of elevyn.log. This module teaches you to read the registry honestly, execute tools only when they are operational and approved, and diagnose missing binaries or dependencies without pretending they work.",
    difficulty: "intermediate",
    category: "Build & Automate",
    estimatedMinutes: 22,
    icon: "Wrench",
    accent: "amber",
    apiEndpoints: [
      "/api/capabilities/tools",
      "/api/capabilities/tools/{tool_id}",
      "/api/capabilities/tools/{tool_id}/execute",
      "/api/capabilities/tools/{tool_id}/health",
      "/api/capabilities/tools/refresh",
    ],
    relatedModules: ["skills-academy", "agents-academy", "osint-academy"],
    lessons: [
      {
        id: "tools-overview",
        title: "Tools Registry Overview",
        summary:
          "Learn what a registered tool is, how health states differ, and why the registry never auto-installs software.",
        estimatedMinutes: 7,
        objectives: [
          "List the four health statuses and the exact QA snapshot counts.",
          "Explain adapter kinds: binary, api, internal, docker_artex, and none.",
          "Inspect any tool through GET /api/capabilities/tools/{tool_id}.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The capability registry is the single source of truth for what elevyn.log can run on this machine. Each tool entry records its category, adapter kind, risk, permissions, approval requirement, network requirement, input/output schema, install hint, and last detected health status. The registry reports what is present; it never downloads or installs binaries by itself.",
          },
          {
            type: "facts",
            items: [
              { label: "Verified total", value: "90 tools (QA backend inventory, 2026-12-30)" },
              { label: "Operational", value: "27 tools detected and runnable" },
              { label: "Not installed", value: "46 binaries/apps absent on this host" },
              { label: "Unsupported", value: "16 integrations with no local adapter (managed elsewhere or unavailable)" },
              { label: "Missing dependency", value: "1 tool: dnsx (docker_artex adapter, binary absent in image)" },
            ],
          },
          {
            type: "table",
            headers: ["Health status", "Meaning", "What you should do"],
            rows: [
              ["operational", "Adapter health check passed and the executable/API is usable now", "Use it; still respect approval and scope requirements"],
              ["not_installed", "Binary or client is not present on the host", "Install manually only if you understand the risk; otherwise choose an operational alternative"],
              ["unsupported", "No local adapter exists (e.g. server platform or provider managed via AI Providers)", "Do not claim it is executable from the tool registry"],
              ["missing_dependency", "Adapter exists but a required runtime dependency or binary is missing", "Read the error/hint; dnsx is the current example inside the ARTEX image"],
            ],
          },
          {
            type: "heading",
            text: "Adapter kinds and categories",
          },
          {
            type: "list",
            items: [
              "internal: built into elevyn.log (embedding, MCP manager, file-info, HTTP headers, DNS lookup, RDAP lookup, CT lookup, VPN status).",
              "api: calls a specific HTTP API or the OS resolver (dns-lookup, crtsh, ct-lookup, rdap-lookup, http-headers, vpn-status).",
              "binary: spawns a local executable after detection (git, node, npm, python, docker, kubectl, nmap if installed).",
              "docker_artex: executed inside or provided by the ARTEX image adapter (httpx-pd, dnsx).",
              "none: catalogued integration with no executable adapter (unsupported entries such as server platforms or provider-managed AI services).",
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "List tools and inspect one entry",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/capabilities/tools | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/capabilities/tools/git | ConvertTo-Json -Depth 8",
          },
          {
            type: "live",
            widget: "tools",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Unavailable is not operational",
            text: "A tool listed with not_installed, unsupported, or missing_dependency must never be described as ready. The live panel above renders the status returned by the backend right now, not a marketing claim.",
          },
        ],
        knowledgeCheck: {
          question: "In the verified 90-tool inventory, which status describes a tool whose binary is absent from the host?",
          options: ["operational", "not_installed", "unsupported", "missing_dependency"],
          correctIndex: 1,
          explanation:
            "not_installed means the host does not have the executable. missing_dependency specifically means the adapter expects a runtime/binary inside another environment (dnsx in the ARTEX image).",
        },
        exercise: {
          title: "Count the real registry",
          scenario: "A teammate claims all 90 tools are ready. Verify the claim from the live backend.",
          steps: [
            "Call GET /api/capabilities/tools and count entries per health_status.",
            "Open the Tools page and compare the displayed counts with the API.",
            "Record the exact status of dnsx and one unsupported tool.",
          ],
          successCriteria: [
            "Your counts match the live API response.",
            "You describe unsupported and not_installed tools as unavailable without inventing workarounds.",
          ],
        },
        relatedLessons: ["tools-academy/tool-execution-and-approvals", "tools-academy/tool-health-and-troubleshooting"],
        tags: ["tools", "registry", "health-status"],
      },
      {
        id: "tool-execution-and-approvals",
        title: "Tool Execution, Schemas, and Approvals",
        summary:
          "Follow the execution contract from validated inputs to SSRF guards and the human approval gateway.",
        estimatedMinutes: 8,
        objectives: [
          "Describe the request shape for POST /api/capabilities/tools/{tool_id}/execute.",
          "Explain why some executions return 202 awaiting_approval instead of running immediately.",
          "Identify schema validation and SSRF protections applied before execution.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Execution is schema-first and approval-aware. The backend validates tool existence, health, enabled state, input schema, and permission requirements before running anything. Network-capable tools pass through SSRF guards so the backend refuses requests aimed at loopback, link-local, or otherwise unsafe destinations unless the adapter explicitly permits them.",
          },
          {
            type: "table",
            headers: ["Request field", "Purpose"],
            rows: [
              ["inputs", "Object validated against the tool's input_schema (required fields, types, enums, bounds)"],
              ["approval_id", "Optional id returned after an approval-gated request; supplying an approved id continues the execution"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect a tool's schema before executing",
            code: "$tool = Invoke-RestMethod http://127.0.0.1:8000/api/capabilities/tools/dns-lookup\n$tool.input_schema | ConvertTo-Json -Depth 8",
          },
          {
            type: "example",
            title: "Calling an operational read-only tool",
            input: 'POST /api/capabilities/tools/dns-lookup/execute\n{"inputs": {"hostname": "example.com"}}',
            output: "200 with a capability_executions record containing output, duration_ms, and timestamps; or 202 awaiting_approval when the tool requires approval.",
            note: "Read the actual response. Do not assume approval is unnecessary because the tool has low risk: check requires_approval on the tool entry.",
          },
          {
            type: "steps",
            items: [
              { title: "Check health", detail: "Confirm health_status is operational. Unsupported or missing tools fail fast instead of pretending to execute." },
              { title: "Validate inputs", detail: "Read input_schema. Unknown or malformed inputs are rejected with a structured validation error." },
              { title: "Approval gate", detail: "If requires_approval is true, the backend creates a pending approval and returns 202 awaiting_approval. Nothing runs until a human approves it." },
              { title: "Review evidence", detail: "Every execution is recorded in capability_executions with status, output or error, and duration. Execution history is inspectable through /api/capabilities/executions." },
            ],
          },
          {
            type: "callout",
            tone: "danger",
            title: "Never bypass approvals",
            text: "Approval IDs are tied to the proposed request. Do not reuse an approval for different inputs or attempt to run approval-gated tools through the raw terminal to dodge the gate.",
          },
        ],
        knowledgeCheck: {
          question: "What does HTTP 202 awaiting_approval mean for a tool execution?",
          options: [
            "The tool already ran and returned fake output",
            "The request passed validation and is waiting for an explicit human approval before running",
            "The tool is permanently unsupported",
            "The backend crashed",
          ],
          correctIndex: 1,
          explanation:
            "Approval-gated tools create a pending approval and return 202. Execution proceeds only after approval.",
        },
        exercise: {
          title: "Read a schema and predict the gate",
          scenario: "You want to use the git tool through the capability API.",
          steps: [
            "Fetch /api/capabilities/tools/git and read input_schema and requires_approval.",
            "Submit a request with a deliberately invalid input and observe the structured error.",
            "Submit a valid input and record whether the result is 202 awaiting_approval or immediate output.",
          ],
          successCriteria: [
            "Invalid input is rejected without execution.",
            "You do not claim execution occurred before approval.",
          ],
        },
        relatedLessons: ["tools-academy/tools-overview", "skills-academy/workflow-skills"],
        tags: ["tools", "execution", "approvals", "validation"],
      },
      {
        id: "tool-health-and-troubleshooting",
        title: "Tool Health and Troubleshooting",
        summary:
          "Use refresh and health endpoints, interpret missing dependencies, and choose operational fallbacks.",
        estimatedMinutes: 7,
        objectives: [
          "Run POST /api/capabilities/tools/{tool_id}/health and POST /api/capabilities/tools/refresh.",
          "Diagnose dnsx missing_dependency without claiming it is operational.",
          "Pick working alternatives for common unavailable tools.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Health is detected, not assumed. Refreshing re-runs detection adapters and updates status, binary_path, detected_version, and last_checked_at in the database. A tool can move between operational and not_installed as your host changes, so always read live state before describing availability.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Refresh detection and re-check one tool",
            code: "Invoke-RestMethod -Method Post http://127.0.0.1:8000/api/capabilities/tools/refresh | ConvertTo-Json -Depth 5\nInvoke-RestMethod -Method Post http://127.0.0.1:8000/api/capabilities/tools/dnsx/health | ConvertTo-Json -Depth 6",
          },
          {
            type: "table",
            headers: ["Unavailable tool", "Typical cause", "Operational alternative on this stack"],
            rows: [
              ["dnsx (missing_dependency)", "docker_artex adapter binary not present in image", "Use dns-lookup (OS resolver) or ct-lookup/crtsh for passive name discovery"],
              ["nmap, netcat, dig", "Not installed on Windows host", "Use ping/tracert/nslookup plus API adapters; ask before installing anything"],
              ["exiftool", "Not installed, so document-metadata-analysis stays blocked", "Use file-info for size/type/hash; do not claim metadata extraction worked"],
              ["openai-compatible, gemini, openrouter", "unsupported adapter in registry; managed via AI Providers", "Configure provider keys on AI Providers rather than treating them as local binaries"],
              ["ollama", "operational tool but requires approval and a running daemon", "Start Ollama from Dashboard Command Controls and confirm runtime status"],
            ],
          },
          {
            type: "callout",
            tone: "info",
            title: "Case-study focus: dnsx",
            text: "dnsx uses the docker_artex adapter and is listed as missing_dependency because the runtime cannot find its binary inside the ARTEX image environment. That is a real dependency gap. It is not operational and must not be used as evidence that DNS resolution succeeded.",
          },
          {
            type: "steps",
            items: [
              { title: "Refresh once", detail: "Run tools/refresh after installing or changing software, not in a tight loop." },
              { title: "Check the individual tool", detail: "The health response shows last_checked_at and any detection error or install hint." },
              { title: "Read install_hint", detail: "Hints describe where the tool normally lives or what package provides it; elevyn.log does not execute installs for you." },
              { title: "Document the limitation", detail: "If an alternative is unavailable too, report the gap honestly rather than fabricating a result." },
            ],
          },
        ],
        knowledgeCheck: {
          question: "What is the correct description of dnsx after a health refresh reports missing_dependency?",
          options: [
            "Fully operational",
            "Unavailable due to a missing runtime binary in the ARTEX adapter environment",
            "Unsupported permanently on every platform",
            "Installed automatically by elevyn.log",
          ],
          correctIndex: 1,
          explanation:
            "missing_dependency means the adapter is registered but its required binary is absent. The tool is not operational until the dependency exists.",
        },
        exercise: {
          title: "Audit three unavailable tools",
          scenario: "Prepare a truthful capability note for a workstation.",
          steps: [
            "Query the live tool registry and pick one not_installed, one unsupported, and the missing_dependency tool.",
            "Record each health status, adapter_kind, and install_hint.",
            "Suggest an operational alternative or state that none is available.",
          ],
          successCriteria: [
            "Every status in your note matches the live API.",
            "No unavailable tool is described as ready or auto-installed.",
          ],
        },
        relatedLessons: ["troubleshooting/first-response-checklist", "skills-academy/pending-skills-and-blockers"],
        tags: ["tools", "health", "dnsx", "troubleshooting"],
      },
    ],
  },
  {
    id: "skills-academy",
    order: 7,
    title: "Skills Academy",
    description:
      "Read the 100-skill catalogue accurately: 9 operational workflows, 10 wired entries (1 blocked), and 90 pending skills that return 409 skill_not_wired.",
    overview:
      "A skill is a higher-level procedure that may orchestrate tools. elevyn.log deliberately distinguishes catalogued knowledge from wired execution. This module trains you to use operational skills safely and to explain pending skills without overstating capability.",
    difficulty: "intermediate",
    category: "Build & Automate",
    estimatedMinutes: 22,
    icon: "Layers",
    accent: "purple",
    apiEndpoints: [
      "/api/capabilities/skills",
      "/api/capabilities/skills/{skill_id}",
      "/api/capabilities/skills/{skill_id}/execute",
      "/api/capabilities/executions",
    ],
    relatedModules: ["tools-academy", "agents-academy", "troubleshooting"],
    lessons: [
      {
        id: "skills-overview",
        title: "Skills Catalogue and Operational States",
        summary:
          "Distinguish the 9 operational skills, 1 wired-but-blocked skill, and 90 pending catalogue entries.",
        estimatedMinutes: 7,
        objectives: [
          "State the verified 100-skill breakdown.",
          "Identify the 9 operational skill ids and the extra wired-but-blocked document-metadata-analysis.",
          "Explain what operational=false means in the API.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The skill registry contains 100 catalogued skills across advanced-ai, foundation, osint, development, code-security, threat-forensics, web-security, and network categories. Each skill has instructions, required tools, permissions, risk, schemas, and a workflow field. Only skills with a real wired workflow and satisfied tool requirements are operational.",
          },
          {
            type: "facts",
            items: [
              { label: "Verified total", value: "100 skills (QA backend inventory, 2026-12-30)" },
              { label: "Operational", value: "9 skills with a wired workflow and all required tools available" },
              { label: "Blocked wired entry", value: "document-metadata-analysis: workflow exists but exiftool is missing" },
              { label: "Pending", value: "90 skills have no wired workflow and return 409 skill_not_wired on execution" },
            ],
          },
          {
            type: "table",
            headers: ["Operational skill id", "What its workflow does", "Required tools (all operational)"],
            rows: [
              ["file-analysis", "Confirms size, type, hash, and text sample inside an approved workspace root", "file-info"],
              ["log-analysis", "Reads log size, line count, sample, and error/timestamp patterns", "file-info"],
              ["certificate-intelligence", "Summarises certificates and subdomains from public CT logs", "ct-lookup"],
              ["dns-intelligence", "Resolves addresses and gathers DNS evidence for a hostname", "dns-lookup"],
              ["domain-intelligence", "Combines RDAP registration data for a domain", "rdap-lookup"],
              ["ip-intelligence", "Combines RDAP network data and DNS reverse/forward context", "rdap-lookup, dns-lookup"],
              ["subdomain-discovery", "Collects subdomains from CT logs plus operational discovery tools", "ct-lookup, subfinder"],
              ["technology-fingerprinting", "Reads HTTP response headers to infer observed technology signals", "http-headers"],
              ["security-header-analysis", "Evaluates security headers on an HTTP response", "http-headers"],
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "document-metadata-analysis is not operational",
            text: "It is one of the 10 entries with a non-empty workflow, but exiftool is not installed. The backend reports operational=false and missing_tools=[exiftool]. Present it as wired-but-blocked, never as one of the working skills.",
          },
          {
            type: "live",
            widget: "skills",
          },
          {
            type: "code",
            language: "powershell",
            label: "List skills and inspect operational flags",
            code: "$skills = (Invoke-RestMethod http://127.0.0.1:8000/api/capabilities/skills).skills\n$skills | Group-Object operational | Select-Object Name, Count\n$skills | Where-Object { $_.workflow } | Select-Object id, operational, missing_tools | Format-Table -AutoSize",
          },
        ],
        knowledgeCheck: {
          question: "How many skills are operational according to the verified inventory, and what happens when a pending skill is executed?",
          options: [
            "All 100 are operational and run normally",
            "9 operational (plus 1 wired but blocked); pending skills return 409 skill_not_wired",
            "90 operational; 10 pending return 404",
            "0 operational; all skills only return documentation",
          ],
          correctIndex: 1,
          explanation:
            "Only 9 skills are operational. document-metadata-analysis is wired but blocked by missing exiftool, and the 90 pending skills return 409 with type skill_not_wired.",
        },
        exercise: {
          title: "Build an honest skill summary",
          scenario: "A stakeholder asks how many skills can run today.",
          steps: [
            "Fetch GET /api/capabilities/skills.",
            "Count operational true/false and inspect workflow presence.",
            "Explain the difference between operational and catalogued.",
          ],
          successCriteria: [
            "You report 9 operational, 1 blocked wired entry, and 90 pending from the live response.",
            "You never present pending skills as executable.",
          ],
        },
        relatedLessons: ["skills-academy/workflow-skills", "skills-academy/pending-skills-and-blockers"],
        tags: ["skills", "catalogue", "operational"],
      },
      {
        id: "workflow-skills",
        title: "Running Wired Skill Workflows",
        summary:
          "Call operational skills with valid inputs, read their structured output, and inspect execution records.",
        estimatedMinutes: 8,
        objectives: [
          "Inspect a skill's input_schema and workflow steps before running it.",
          "Execute an operational skill through POST /api/capabilities/skills/{skill_id}/execute.",
          "Review capability_executions to confirm what actually ran.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Operational skills expose a workflow made of concrete steps wired to real operational tools and input fields. When you execute a skill, the backend validates inputs, resolves those wired tools, runs the steps, and stores the outcome in capability_executions. A skill run is not a simulated answer: it records tool-derived output or a real error.",
          },
          {
            type: "steps",
            items: [
              { title: "Read the skill detail", detail: "GET /api/capabilities/skills/{skill_id} returns instructions, input_schema, workflow, and required_tools." },
              { title: "Prepare validated inputs", detail: "Inputs must match the skill schema. For example dns-intelligence expects a hostname; file-analysis expects a workspace-scoped path." },
              { title: "Execute", detail: "POST /api/capabilities/skills/{skill_id}/execute with {\"inputs\": {...}}. The workflow stops at the first failed step and reports the failure honestly." },
              { title: "Verify the record", detail: "Read the returned execution and GET /api/capabilities/executions to confirm status, output, error, and duration." },
            ],
          },
          {
            type: "example",
            title: "Run dns-intelligence",
            input: 'POST /api/capabilities/skills/dns-intelligence/execute\n{"inputs": {"hostname": "example.com"}}',
            output: "An execution record whose output contains results produced by the operational dns-lookup tool, plus workflow step statuses.",
            note: "Use a hostname you are authorised to resolve. DNS lookup is low risk but still real network activity.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect schemas and recent skill executions",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/capabilities/skills/dns-intelligence | ConvertTo-Json -Depth 8\nInvoke-RestMethod 'http://127.0.0.1:8000/api/capabilities/executions?kind=skill&limit=10' | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "info",
            title: "Workflows inherit tool constraints",
            text: "A wired skill still depends on its required tools being operational and obeying approval rules. If a required tool becomes unavailable, the skill degrades honestly with an error rather than inventing a result.",
          },
        ],
        knowledgeCheck: {
          question: "Where should you verify what an operational skill actually executed?",
          options: [
            "Assume success from the HTTP 200 alone",
            "Inspect the returned execution record and GET /api/capabilities/executions",
            "Check the browser cache",
            "Look at the sidebar badge",
          ],
          correctIndex: 1,
          explanation:
            "Every tool and skill execution is persisted and queryable through /api/capabilities/executions, including output or error details.",
        },
        exercise: {
          title: "Execute one operational skill",
          scenario: "You need passive DNS context for a domain you own.",
          steps: [
            "Inspect the input schema for domain-intelligence or dns-intelligence.",
            "Execute the skill for a domain you are authorised to query.",
            "Open capability executions and confirm the stored output and timing.",
          ],
          successCriteria: [
            "The output matches a real execution record.",
            "You cite the skill id and execution timestamp in your notes.",
          ],
        },
        relatedLessons: ["skills-academy/skills-overview", "tools-academy/tool-execution-and-approvals"],
        tags: ["skills", "workflows", "execution"],
      },
      {
        id: "pending-skills-and-blockers",
        title: "Pending Skills, Blockers, and 409 Handling",
        summary:
          "Recognise 409 skill_not_wired, understand why 90 skills are pending, and communicate blockers accurately.",
        estimatedMinutes: 7,
        objectives: [
          "Explain the 409 skill_not_wired error contract.",
          "Distinguish 'no workflow wired' from 'workflow blocked by missing tool'.",
          "Handle both cases in UI copy and reports without overclaiming.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The registry catalogues 100 skills so the roadmap and agent role mappings are explicit, but cataloguing is not wiring. A pending skill has no executable workflow. Calling its execute endpoint returns HTTP 409 with detail type skill_not_wired. Do not retry it as if it were a transient failure and do not claim the procedure ran.",
          },
          {
            type: "table",
            headers: ["Condition", "workflow present", "operational", "Execute result"],
            rows: [
              ["Operational skill", "Yes", "true", "Runs wired steps and returns output"],
              ["Blocked wired skill (document-metadata-analysis)", "Yes", "false", "Blocked because required tool exiftool is missing"],
              ["Pending catalogue skill", "No", "false", "HTTP 409, type skill_not_wired"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Observe an honest 409 response",
            code: "try {\n  Invoke-RestMethod -Method Post http://127.0.0.1:8000/api/capabilities/skills/code-review/execute -ContentType 'application/json' -Body '{\"inputs\":{}}'\n} catch {\n  $_.Exception.Response.StatusCode.value__\n  $_.ErrorDetails.Message\n}",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Catalogued is not executable",
            text: "In the Academy and in any report, describe the 90 pending skills as catalogued/planned procedures without an executable workflow. Presenting them as available actions is a truthfulness defect.",
          },
          {
            type: "list",
            items: [
              "Use operational skills for real evidence collection.",
              "If a needs-analysis skill is pending, perform the analysis manually and cite the evidence you gathered.",
              "If document-metadata-analysis is needed, report that exiftool is missing and the skill is blocked; do not claim metadata came from ExifTool.",
              "Never wire a workflow silently on the fly during an execution request.",
            ],
          },
        ],
        knowledgeCheck: {
          question: "What response should you expect when calling execute on a pending skill such as code-review?",
          options: [
            "200 with fabricated review text",
            "409 with type skill_not_wired",
            "500 server error",
            "302 redirect to documentation",
          ],
          correctIndex: 1,
          explanation:
            "Pending skills have no wired workflow; the API rejects execution with 409 skill_not_wired.",
        },
        exercise: {
          title: "Distinguish three skill states",
          scenario: "Write a short status note covering one operational, one blocked, and one pending skill.",
          steps: [
            "Pick dns-intelligence (operational), document-metadata-analysis (blocked), and code-review (pending).",
            "Inspect each through GET /api/capabilities/skills/{id}.",
            "Record workflow presence, operational flag, missing tools, and expected execute behavior.",
          ],
          successCriteria: [
            "The note explains all three states accurately.",
            "No pending or blocked skill is described as executable.",
          ],
        },
        relatedLessons: ["skills-academy/skills-overview", "troubleshooting/runtime-and-ai-issues"],
        tags: ["skills", "pending", "409", "truthfulness"],
      },
    ],
  },
  {
    id: "agents-academy",
    order: 8,
    title: "Agents Academy",
    description:
      "Explore all 12 agent roles, their granted tools and skills, permission model, orchestration model, and approval limits.",
    overview:
      "elevyn.log defines 12 specialist agent role mappings backed by database agent records. Each role declares a purpose, operating instructions, granted tools, and granted skills. Understanding the mapping prevents you from assuming an agent has capabilities outside its grant.",
    difficulty: "intermediate",
    category: "Build & Automate",
    estimatedMinutes: 24,
    icon: "Bot",
    accent: "cyan",
    apiEndpoints: [
      "/api/capabilities/agents",
      "/api/agents",
      "/api/agents/{agent_id}",
      "/api/agents/{agent_id}/activity",
      "/api/orchestration",
    ],
    relatedModules: ["tools-academy", "skills-academy", "osint-academy"],
    lessons: [
      {
        id: "agent-roles",
        title: "The 12 Agent Roles",
        summary:
          "Survey every built-in role: responsibility, focus, and the exact tool/skill grant counts.",
        estimatedMinutes: 8,
        objectives: [
          "Name all 12 agent roles and their responsibilities.",
          "Explain what a role mapping grants and what it does not guarantee.",
          "Locate the live role list through GET /api/capabilities/agents.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The agent catalogue exposes 12 roles mapped to 12 seeded database agent records (ids 1-12). A role mapping lists the tools and skills granted to that role. A grant means the role is allowed to reference that capability; it does not mean a pending skill is executable or a missing tool is installed.",
          },
          {
            type: "table",
            headers: ["Role id / name", "Responsibility", "Tools", "Skills"],
            rows: [
              ["osint-analyst / OSINT Analyst", "Passive public-source collection and enrichment with cited sources and timestamps", "15", "16"],
              ["network-investigator / Network Investigator", "Network inventory, DNS and traffic investigation within authorised scope", "12", "8"],
              ["web-security-analyst / Web Security Analyst", "Web configuration, header, and TLS security review; active tests need authorisation", "8", "9"],
              ["code-security-auditor / Code Security Auditor", "Static analysis, secret exposure and dependency auditing with file/line evidence", "15", "10"],
              ["threat-intelligence-analyst / Threat Intelligence Analyst", "IOC enrichment and threat-intelligence correlation with provider/confidence tracking", "21", "12"],
              ["forensics-analyst / Forensics Analyst", "File, log and timeline forensic triage on copies; never execute unknown samples", "10", "10"],
              ["developer / Developer", "Day-to-day coding, debugging and testing inside the workspace", "11", "31"],
              ["devops-engineer / DevOps Engineer", "Cloud, container and infrastructure configuration review and changes with approval", "16", "17"],
              ["qa-engineer / QA Engineer", "Test execution, regression checks and verbatim defect reporting", "7", "15"],
              ["ai-engineer / AI Engineer", "Model/provider configuration and RAG/embedding operations", "6", "18"],
              ["general-assistant / General Assistant", "Foundation tasks: files, git, logs, documents, and lightweight API lookups", "6", "16"],
              ["security-orchestrator / Security Orchestrator", "Cross-domain security investigation planning and independent result verification", "6", "17"],
            ],
          },
          {
            type: "callout",
            tone: "info",
            title: "Counts are grants, not health",
            text: "Tool and skill counts above are the verified grants from the QA agent snapshot (2026-12-30). Many granted tools are not installed and many granted skills are pending. The live panel below shows the current grants; cross-check status in Tools and Skills Academy before relying on any capability.",
          },
          {
            type: "live",
            widget: "agents",
          },
          {
            type: "code",
            language: "powershell",
            label: "Read the role catalogue",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/capabilities/agents | ConvertTo-Json -Depth 8\nInvoke-RestMethod http://127.0.0.1:8000/api/agents | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "What does it mean that the OSINT Analyst role grants document-metadata-analysis?",
          options: [
            "The skill is operational for that agent",
            "The skill is in the role's grant list, but it remains blocked because exiftool is missing",
            "The agent ignores tool health",
            "exiftool is installed automatically for that role",
          ],
          correctIndex: 1,
          explanation:
            "Role grants reference catalogued capabilities. Execution still depends on real tool health and wired workflows, so document-metadata-analysis remains blocked.",
        },
        exercise: {
          title: "Map a role to real capability",
          scenario: "Choose the Developer role and determine what it can actually execute today.",
          steps: [
            "Fetch the Developer mapping from /api/capabilities/agents.",
            "Cross-check its granted tools against /api/capabilities/tools health.",
            "Count how many granted skills are operational versus pending.",
          ],
          successCriteria: [
            "You separate granted, installed, and operational capabilities.",
            "Your note cites the live endpoints used.",
          ],
        },
        relatedLessons: ["agents-academy/permissions-and-capability-grants", "agents-academy/orchestration-workflows"],
        tags: ["agents", "roles", "grants"],
      },
      {
        id: "permissions-and-capability-grants",
        title: "Permissions, Instructions, and Capability Grants",
        summary:
          "Understand permission profiles, tool/skill grants, approval boundaries, and how to edit agents safely.",
        estimatedMinutes: 8,
        objectives: [
          "Explain the relationship between role mapping and editable database agent records.",
          "Identify how permission profiles and approval-gated tools limit agent actions.",
          "Edit an agent's instructions or model without breaking safety rules.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Each seeded agent record stores a name, description, instructions, model, system prompt, allowed tools, enabled/active flags, and a permission profile. The role mapping in /api/capabilities/agents joins the role metadata with granted tool and skill ids. Permissions are enforced by the backend at execution time; UI toggles are not a security boundary on their own.",
          },
          {
            type: "facts",
            items: [
              { label: "Seeded roles", value: "12 role mappings with linked agent_db_id 1-12" },
              { label: "Default capability model", value: "qwen3.5:4b (verify installed models in your environment)" },
              { label: "Tool approval", value: "Approval-gated tools still require the terminal approval gateway when executed via tools" },
              { label: "Pending skills", value: "Granted pending skills still return 409 skill_not_wired" },
            ],
          },
          {
            type: "steps",
            items: [
              { title: "Read before editing", detail: "Open the Agents page and inspect the role's instructions and allowed tools. The seeded instructions encode important boundaries such as scope and approval." },
              { title: "Respect least privilege", detail: "Grant only tools the role genuinely needs. Removing a tool from allowed_tools is safer than adding broad new grants." },
              { title: "Keep instructions truthful", detail: "Instruct agents to cite evidence, label inference, report unknown values, and never claim unavailable tools ran." },
              { title: "Verify with real runs", detail: "Agent activity is recorded per agent at /api/agents/{agent_id}/activity. Check records instead of assuming an agent performed an action." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect one agent and its activity",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/agents/1 | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/agents/1/activity | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Instructions are not enforcement",
            text: "System prompts guide behavior, but real protection comes from backend validation, approval gates, scoped workspace paths, and tool health checks. Never rely on prompt wording alone to prevent a destructive command.",
          },
        ],
        knowledgeCheck: {
          question: "Which statement best describes a permission profile on an agent?",
          options: [
            "It guarantees any granted skill can execute",
            "It shapes and constrains what the agent may do, while backend execution gates still enforce tool health, approval, and scope",
            "It installs missing tools automatically",
            "It replaces the need for agent instructions",
          ],
          correctIndex: 1,
          explanation:
            "Permission profiles work together with instructions and backend enforcement; they never override tool health or approval requirements.",
        },
        exercise: {
          title: "Review a risky grant",
          scenario: "The Web Security Analyst role includes active testing tools such as nikto, nuclei, and zap.",
          steps: [
            "Inspect their health statuses and approval requirements in the tool registry.",
            "Read the role instructions about authorisation.",
            "Write a short rule explaining when the role may run active testing.",
          ],
          successCriteria: [
            "Your rule requires authorisation and approval for active tests.",
            "Unavailable tools are not implied to be runnable.",
          ],
        },
        relatedLessons: ["agents-academy/agent-roles", "terminal-academy/approvals-execution-cancellation"],
        tags: ["agents", "permissions", "instructions", "safety"],
      },
      {
        id: "orchestration-workflows",
        title: "Orchestration and Multi-Agent Workflows",
        summary:
          "Plan multi-agent work with verifiable subtasks, approval points, and honest reporting of partial results.",
        estimatedMinutes: 8,
        objectives: [
          "Describe how role specialisation supports investigation planning.",
          "Explain how orchestration runs relate to database agents and capability executions.",
          "Apply the security-orchestrator pattern: decompose, verify independently, report gaps.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Orchestration is the coordination layer that turns a goal into subtasks, assigns roles, and tracks runs. elevyn.log exposes agent CRUD and activity plus orchestration APIs and a Runs page. A multi-agent plan is not a guarantee of execution; each step still depends on operational tools, wired skills, approvals, and available model inference.",
          },
          {
            type: "list",
            ordered: true,
            items: [
              "Define the objective and scope, including what is out of scope and what evidence would count as success.",
              "Decompose into small subtasks with one verb, clear inputs, a named role, and a checkable completion condition.",
              "Identify approval points before any active scan, state change, or network action that requires a human decision.",
              "Prefer operational tools over unavailable ones; record when a planned step is blocked.",
              "Verify outputs independently against source records or a second check rather than trusting a summary.",
              "Report partial results and gaps explicitly, separating observation, inference, and unknown.",
            ],
          },
          {
            type: "table",
            headers: ["Pattern", "Lead role", "Supporting roles", "Key safeguard"],
            rows: [
              ["Passive domain investigation", "OSINT Analyst", "Threat Intelligence Analyst, Forensics Analyst", "Cite public sources and timestamps; no active scanning"],
              ["Authorised web assessment", "Web Security Analyst", "Network Investigator, Code Security Auditor", "Written authorisation plus approval for active tools"],
              ["Codebase security review", "Code Security Auditor", "Developer, QA Engineer", "Report only tool-produced file/line evidence; never print secrets"],
              ["Incident triage", "Security Orchestrator", "Forensics Analyst, Network Investigator, Threat Intelligence Analyst", "Work on copies, hash originals, label uncertainty"],
            ],
          },
          {
            type: "callout",
            tone: "danger",
            title: "Do not orchestrate around blockers",
            text: "If a planned step needs a pending skill or unavailable tool, stop and report the gap. Routing the same task through another agent does not make the underlying capability available and can hide missing evidence.",
          },
          {
            type: "code",
            language: "powershell",
            label: "List agents and inspect orchestration-related records",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/agents | ConvertTo-Json -Depth 5\nInvoke-RestMethod 'http://127.0.0.1:8000/api/capabilities/executions?limit=20' | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "During a multi-agent plan, a required skill is pending (no workflow). What is the correct action?",
          options: [
            "Ask another agent to execute it anyway and report success",
            "Record the blocked step, continue only with available independent steps, and report the gap honestly",
            "Invent the missing output",
            "Change the skill registry during execution",
          ],
          correctIndex: 1,
          explanation:
            "Pending skills cannot execute regardless of which agent is assigned. Honest partial results plus a clear gap statement preserve evidence integrity.",
        },
        exercise: {
          title: "Draft a scoped multi-agent plan",
          scenario: "Plan a passive investigation of a domain you own.",
          steps: [
            "Write 4-6 subtasks with owner roles from the 12-role catalogue.",
            "Mark which steps can run with operational tools/skills and which are blocked.",
            "Add explicit approval/authorisation notes for any active step.",
          ],
          successCriteria: [
            "Every step has a checkable completion condition.",
            "No blocked capability is scheduled as if it will succeed.",
          ],
        },
        relatedLessons: ["agents-academy/agent-roles", "osint-academy/investigation-evidence-and-reporting"],
        tags: ["agents", "orchestration", "workflow", "verification"],
      },
    ],
  },
  {
    id: "osint-academy",
    order: 9,
    title: "OSINT Academy",
    description:
      "Learn evidence-led OSINT investigations across domains, DNS, IPs, subdomains, certificates, attack surface, repositories, metadata, threat intelligence, and reporting.",
    overview:
      "OSINT in elevyn.log is organised around investigations, entities, relationships, observations, evidence, providers, collection jobs, and audit records. This module teaches the workflows and the boundary between passive collection and authorised active collection.",
    difficulty: "advanced",
    category: "Security",
    estimatedMinutes: 26,
    icon: "Globe",
    accent: "green",
    apiEndpoints: [
      "/api/osint/investigations",
      "/api/osint/entities",
      "/api/osint/relationships",
      "/api/osint/observations",
      "/api/osint/evidence",
      "/api/osint/providers",
      "/api/osint/collection-jobs",
      "/api/osint/audit",
    ],
    relatedModules: ["tools-academy", "agents-academy", "artex-academy"],
    lessons: [
      {
        id: "osint-foundations",
        title: "OSINT Foundations and Investigations",
        summary:
          "Model an investigation: scope, questions, entities, relationships, observations, and evidence provenance.",
        estimatedMinutes: 8,
        objectives: [
          "Explain the role of investigations, entities, relationships, observations, and evidence.",
          "Distinguish observation, inference, and unknown in case notes.",
          "Use the OSINT APIs to create and inspect investigation records.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "An OSINT investigation is a scoped container for a question. Inside it you record entities (domains, IPs, people, organisations, repositories), typed relationships between them, observations derived from tools or sources, and evidence items with provenance and integrity metadata. Audit records track actions taken against the workspace.",
          },
          {
            type: "diagram",
            title: "Evidence flow in elevyn.log OSINT",
            nodes: [
              "Scope and authorisation recorded",
              "Collection via operational tools or manual public-source review",
              "Observation saved with source and timestamp",
              "Entity/relationship graph updated",
              "Evidence item linked for verification",
              "Report separates confirmed facts, inferences, and gaps",
            ],
            note: "Every step is persisted in SQLite; creations and edits are auditable.",
          },
          {
            type: "table",
            headers: ["Record", "Purpose", "Integrity practice"],
            rows: [
              ["Investigation", "Defines objective, scope, status, and ownership", "State scope and allowed targets before collection"],
              ["Entity", "A thing under investigation (domain, IP, org, person, repo, cert)", "Use canonical identifiers and record aliases as attributes"],
              ["Relationship", "Typed link between two entities", "Only assert a relationship supported by an observation/evidence"],
              ["Observation", "Statement or data returned from a source/tool at a time", "Include source name, query, and timestamp"],
              ["Evidence", "Preserved artefact or reference supporting observations", "Preserve hash/origin where available; never alter raw captures"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect OSINT endpoints and existing records",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/osint/investigations | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/osint/providers | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/osint/audit | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "info",
            title: "Observations are not conclusions",
            text: "Store what a source actually returned as an observation. Put your interpretation in analysis fields or reports and label it as inference. Unknowns are valuable findings; record what could not be verified and why.",
          },
        ],
        knowledgeCheck: {
          question: "Which record type should hold the raw statement returned by a public source at a specific time?",
          options: ["Relationship", "Observation", "Entity alias", "Collection job name"],
          correctIndex: 1,
          explanation:
            "Observations capture source-derived statements/data with provenance; relationships connect entities and evidence preserves supporting artefacts.",
        },
        exercise: {
          title: "Create a scoped investigation",
          scenario: "You are authorised to perform passive research on a domain you own.",
          steps: [
            "Create an investigation in the OSINT page with clear scope and objective.",
            "Add the domain as an entity.",
            "Record one observation from an operational passive lookup and one explicitly labelled unknown.",
          ],
          successCriteria: [
            "The investigation lists its scope and records persist on reload.",
            "Observation and inference are clearly separated.",
          ],
        },
        relatedLessons: ["osint-academy/passive-active-and-authorization", "osint-academy/investigation-evidence-and-reporting"],
        tags: ["osint", "investigation", "evidence", "entities"],
      },
      {
        id: "passive-active-and-authorization",
        title: "Workflows: Domains, DNS, IPs, Subdomains, Certificates, and Metadata",
        summary:
          "Map core OSINT workflows to operational tools and distinguish passive public-source collection from authorised active collection.",
        estimatedMinutes: 9,
        objectives: [
          "Describe passive versus active collection and the authorisation boundary.",
          "Match domain, DNS, IP, subdomain, certificate, attack-surface, repository, metadata, and threat-intelligence workflows to available capabilities.",
          "Identify which workflows are blocked on this host and why.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Passive collection uses public records and third-party datasets without directly interacting with the target's systems beyond ordinary public lookups. Active collection sends probes to target infrastructure (port scans, HTTP fuzzing, authenticated testing, credential checks) and requires explicit authorisation and, in elevyn.log, approvals for gated tools. The boundary is about authorization and impact, not just whether a tool is labelled OSINT.",
          },
          {
            type: "table",
            headers: ["Workflow", "Passive or active", "Operational capability on this stack", "Status and notes"],
            rows: [
              ["Domain registration / RDAP", "Passive public registry query", "domain-intelligence / rdap-lookup", "Operational"],
              ["DNS resolution", "Passive/ordinary lookup", "dns-intelligence / dns-lookup", "Operational; queries configured resolver"],
              ["IP registration context", "Passive public registry query", "ip-intelligence / rdap-lookup + dns-lookup", "Operational"],
              ["Certificate transparency", "Passive public log query", "certificate-intelligence / ct-lookup, crtsh", "Operational"],
              ["Subdomain discovery", "Mostly passive (CT) plus active DNS brute force if enabled", "subdomain-discovery workflow with ct-lookup + subfinder", "Operational workflow; subfinder availability depends on health"],
              ["Attack-surface mapping", "Mixed", "amass (not_installed), httpx-pd (docker_artex operational), dnsx (missing_dependency)", "Partial: map only with operational pieces and label gaps"],
              ["Technology fingerprinting / security headers", "Active HTTP request to target", "technology-fingerprinting, security-header-analysis, http-headers", "Operational; only against authorised targets"],
              ["Repository intelligence", "Passive/public or authorised local review", "Git/editor plus manual review; repository-intelligence skill pending", "Manual workflow only; do not claim the pending skill ran"],
              ["Document metadata", "Local file analysis", "document-metadata-analysis wired but blocked (exiftool missing)", "Blocked; file-info gives type/size/hash only"],
              ["Threat intelligence enrichment", "Passive provider APIs", "Provider tools such as virustotal/otx/abuseipdb/misp catalogued; check health", "Many require API keys/install; report missing providers honestly"],
            ],
          },
          {
            type: "callout",
            tone: "danger",
            title: "Authorisation before active collection",
            text: "Only run active probes against systems you own or have explicit written permission to test. Approval gates exist to enforce human review, not to create authorisation. Never scan third-party or public target infrastructure.",
          },
          {
            type: "list",
            items: [
              "Prefer operational built-in/api adapters first: dns-lookup, rdap-lookup, ct-lookup, crtsh, http-headers.",
              "Record exact query inputs and timestamps for every observation.",
              "When a tool is not installed or a skill is pending, record the workflow as partial/blocked instead of substituting invented data.",
              "ARTEX is a separate service with its own approval and scope mechanisms; sync plans do not grant authorisation by themselves.",
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Operational passive checks for an authorised domain",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/capabilities/tools/crtsh | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/capabilities/tools/rdap-lookup | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/capabilities/tools/dns-lookup | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "Which activity requires explicit authorisation before running?",
          options: [
            "Querying public RDAP registration data for a domain",
            "Sending HTTP header probes or scan traffic to target infrastructure",
            "Reading a local README in an approved project",
            "Listing your own saved observations",
          ],
          correctIndex: 1,
          explanation:
            "Direct interaction with target systems is active collection and requires authorisation; public registry queries are passive.",
        },
        exercise: {
          title: "Classify a workflow",
          scenario: "You want subdomains and technology fingerprints for a domain you are authorised to assess.",
          steps: [
            "Check live health for ct-lookup, subfinder, http-headers, dnsx, and amass.",
            "Run only operational passive lookups first and save observations.",
            "For any active HTTP fingerprinting, confirm authorisation and record approval if gated.",
          ],
          successCriteria: [
            "Unavailable tools (dnsx/amass) are not claimed as used.",
            "Each observation has a source and timestamp.",
          ],
        },
        relatedLessons: ["osint-academy/investigation-evidence-and-reporting", "tools-academy/tool-health-and-troubleshooting"],
        tags: ["osint", "passive", "active", "authorization", "workflows"],
      },
      {
        id: "investigation-evidence-and-reporting",
        title: "Evidence Handling, Attack Surface, and Reporting",
        summary:
          "Preserve evidence integrity, connect findings across sources, and write reports that separate verified facts from gaps.",
        estimatedMinutes: 9,
        objectives: [
          "Describe evidence provenance and integrity practices in elevyn.log.",
          "Explain how repository and metadata checks fit an investigation.",
          "Produce a report with findings, evidence references, limitations, and remediation.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Evidence handling turns observations into defensible findings. Preserve raw responses or references, record acquisition timestamps and source, and hash artefacts when stored locally. In elevyn.log, evidence items link to observations and can be reviewed alongside the broader Security Center evidence vault. Do not edit captured content to make a story fit.",
          },
          {
            type: "steps",
            items: [
              { title: "Capture", detail: "Store raw source output or the exact API response fields that support the observation. Note provider and query." },
              { title: "Corroborate", detail: "Where possible, confirm from an independent source such as CT logs plus HTTP headers. Report agreement and contradiction separately." },
              { title: "Repository checks", detail: "Authorised repositories can be inspected with Git/editor. Since repository-intelligence is pending, perform manual review and cite file paths/commits; never claim the skill executed." },
              { title: "Metadata checks", detail: "With exiftool missing, document-metadata-analysis is blocked. file-info still returns size, type, hash, and text sample. State metadata restrictions plainly." },
              { title: "Report", detail: "Write summary, scope/authorisation, method, observations, findings with confidence and evidence ids, limitations/gaps, and recommended remediation. Avoid inventing threat attribution from weak indicators." },
            ],
          },
          {
            type: "table",
            headers: ["Report section", "Must contain", "Common failure to avoid"],
            rows: [
              ["Scope and authorisation", "Targets, time window, permitted activity, explicit exclusions", "Implying approval equals ownership/authorisation"],
              ["Method", "Tools used with ids/status, manual steps, sources queried", "Listing unavailable tools as if they ran"],
              ["Findings", "Observation, evidence reference, confidence, impact rationale", "Presenting inference as confirmed fact"],
              ["Limitations", "Blocked tools, missing providers, unverified areas", "Hiding gaps to look complete"],
              ["Remediation", "Prioritised, actionable steps with verification", "Generic advice disconnected from evidence"],
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "Threat intelligence needs provider evidence",
            text: "IOC enrichment tools in the catalogue (for example virustotal, otx, abuseipdb, misp, opencti) may be unavailable or require API keys. A threat-intelligence claim must name the provider, verdict, timestamp, and confidence. Without a real provider response, report the IOC as unenriched.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Review observations, evidence, and audit trail",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/osint/observations | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/osint/evidence | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/osint/audit | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "exiftool is not installed. What is the honest way to handle the document metadata portion of an investigation?",
          options: [
            "Run document-metadata-analysis and present guessed metadata",
            "Report metadata analysis as blocked (missing exiftool), use file-info for verifiable type/size/hash, and note the limitation",
            "Mark the skill operational in the database",
            "Skip mentioning the gap in the report",
          ],
          correctIndex: 1,
          explanation:
            "The wired skill is blocked by the missing exiftool dependency. Use only real available checks and disclose the gap.",
        },
        exercise: {
          title: "Write an evidence-led mini report",
          scenario: "Your passive checks confirmed DNS and certificate records for an authorised domain; active scanning and exiftool-based metadata checks were not available.",
          steps: [
            "Link each claim to an observation or evidence record id.",
            "Separate verified facts, inferences, and unknowns.",
            "List blocked capabilities and concrete next steps that do not require bypassing controls.",
          ],
          successCriteria: [
            "Every factual claim cites a source/timestamp or evidence id.",
            "Limitations are explicit and no unavailable tool is claimed.",
          ],
        },
        relatedLessons: ["osint-academy/osint-foundations", "artex-academy/artex-capabilities-and-troubleshooting"],
        tags: ["osint", "evidence", "reporting", "attack-surface"],
      },
    ],
  },
  {
    id: "artex-academy",
    order: 10,
    title: "ARTEX Academy",
    description:
      "Understand ARTEX architecture, vendored AGPL-3.0 source, proxy integration, capability classifications, setup, and verified limitations.",
    overview:
      "ARTEX is a separate autonomous security-exploration stack vendored under third_party/artex and integrated through a status/capabilities API and same-origin proxy. This module explains how the pieces connect and what is actually verified in this environment.",
    difficulty: "advanced",
    category: "Security",
    estimatedMinutes: 26,
    icon: "Rocket",
    accent: "orange",
    apiEndpoints: [
      "/api/artex/status",
      "/api/artex/capabilities",
      "/api/artex/sync-plan",
      "/artex-app/{path}",
    ],
    relatedModules: ["osint-academy", "security-integrations", "troubleshooting"],
    lessons: [
      {
        id: "artex-architecture",
        title: "ARTEX Architecture and Licensing",
        summary:
          "See how the vendored ARTEX service, runner, PostgreSQL, and ELEVYN integration layer fit together.",
        estimatedMinutes: 8,
        objectives: [
          "Identify ARTEX components and the verified source commit/licence.",
          "Explain the separation between ELEVYN backend and ARTEX services.",
          "Locate status diagnostics for enabled, reachable, health, ready, and vendored source.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "ARTEX is preserved as vendored source under third_party/artex at commit 556506c7381546f18a51de9c790569127285cb08 and licensed AGPL-3.0 (see third_party/artex/LICENSE). The integration does not reimplement ARTEX inside ELEVYN. Instead, ELEVYN reports status, classifies capabilities, offers a sync plan, and proxies the ARTEX web UI through the backend so the browser can display it.",
          },
          {
            type: "facts",
            items: [
              { label: "License", value: "AGPL-3.0 (notices preserved in third_party/artex/LICENSE)" },
              { label: "Verified source commit", value: "556506c7381546f18a51de9c790569127285cb08" },
              { label: "Backend integration", value: "Python adapter: status, capabilities, sync-plan, same-origin proxy" },
              { label: "Service base URL", value: "http://127.0.0.1:8787 (configured/loopback)" },
              { label: "QA status snapshot", value: "enabled true, service reachable true, health {ok:true}, ready {ready:true}, vendored source present" },
            ],
          },
          {
            type: "diagram",
            title: "Request and trust boundaries",
            nodes: [
              "Browser (localhost:3000 /artex page)",
              "ELEVYN FastAPI /api/artex/* and proxy /artex-app/*",
              "ARTEX web/API service on 127.0.0.1:8787",
              "ARTEX runner worker service",
              "ARTEX PostgreSQL storage",
            ],
            note: "ARTEX processes and its PostgreSQL store remain separate. The Docker stack observed in QA included the artex app, artex-runner, and postgres containers. Browser traffic to the embedded UI goes through ELEVYN's proxy origin.",
          },
          {
            type: "callout",
            tone: "info",
            title: "AGPL-3.0 obligations remain",
            text: "Because ARTEX source is AGPL-3.0, keep its licence and notices intact when distributing or modifying the combined work. Document modifications rather than stripping attribution.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect ARTEX status",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/artex/status | ConvertTo-Json -Depth 8",
          },
        ],
        knowledgeCheck: {
          question: "How is ARTEX integrated into ELEVYN?",
          options: [
            "Its code is copied into the ELEVYN frontend and reimplemented",
            "It remains a separate vendored stack, with ELEVYN exposing status/capabilities/sync-plan and a proxy for its UI",
            "ELEVYN auto-installs ARTEX on every launch",
            "ARTEX replaces the ELEVYN backend",
          ],
          correctIndex: 1,
          explanation:
            "ARTEX runs as separate services; ELEVYN integrates via Python API endpoints and a same-origin proxy, without duplicating its implementation.",
        },
        exercise: {
          title: "Read the real status contract",
          scenario: "A colleague asks whether ARTEX is reachable and ready.",
          steps: [
            "Call GET /api/artex/status and record enabled, reachable, health, ready, base_url, and vendored presence.",
            "State clearly which fields come from live probes versus local configuration.",
            "Check the licence file exists in third_party/artex.",
          ],
          successCriteria: [
            "Your status statement matches the JSON exactly.",
            "You mention that reachability does not equal authenticated UI verification.",
          ],
        },
        relatedLessons: ["artex-academy/artex-integration-and-proxy", "artex-academy/artex-capabilities-and-troubleshooting"],
        tags: ["artex", "architecture", "agpl", "status"],
      },
      {
        id: "artex-integration-and-proxy",
        title: "Integration, Proxy, and Embedded UI",
        summary:
          "Follow the ELEVYN-to-ARTEX proxy path, framing header handling, redirects, and what remains unverified.",
        estimatedMinutes: 9,
        objectives: [
          "Explain why the browser uses /artex-app/* through the ELEVYN backend instead of calling 8787 directly.",
          "Describe how framing headers and root redirects are handled.",
          "Distinguish integrated, verified, partial, and unavailable features.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The /artex page embeds the ARTEX UI in an iframe pointed at the backend proxy origin (for example http://127.0.0.1:8000/artex-app/login), not at the raw service or through Next.js. The proxy forwards requests to the configured ARTEX base URL, strips headers that would block framing, and handles the service's root redirect to its login page. Next.js must not proxy ARTEX's /_next assets; keeping asset requests on the backend proxy origin avoids broken chunks inside the iframe.",
          },
          {
            type: "steps",
            items: [
              { title: "Same-origin path", detail: "The iframe loads /artex-app/login from the ELEVYN backend proxy. Requests beneath that path are forwarded to ARTEX with its expected paths." },
              { title: "Framing headers", detail: "The proxy strips X-Frame-Options and relaxes/removes Content-Security-Policy frame-ancestors restrictions on proxied responses so the ELEVYN page can embed the UI." },
              { title: "Root redirect", detail: "/artex-app root responds with a 307 redirect to /artex-app/login. The proxy preserves that redirect path rather than leaking the raw 8787 origin." },
              { title: "Gluing metadata", detail: "The ELEVYN /artex page shows status, vendored source metadata, and the capability matrix above/around the embedded workspace." },
            ],
          },
          {
            type: "table",
            headers: ["Layer", "Verified behavior", "Limits / not verified"],
            rows: [
              ["Service status API", "Reachable health/ready booleans from loopback probe", "Depends on the ARTEX containers actually running"],
              ["Proxy iframe origin", "Uses backend proxy origin /artex-app/login with framing headers handled", "Authenticated ARTEX UI flows were not browser-verified in QA"],
              ["Capability classification", "30 capabilities classified from compatibility.py", "Classification is integration guidance, not proof each feature is enabled"],
              ["Sync plan", "POST /api/artex/sync-plan produces an idempotent plan from local/remote metadata", "Creating a plan does not mutate ARTEX or grant scope authorisation"],
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "Verified vs partial vs unavailable",
            text: "Use precise labels: verified (probed and observed), partial (some components work, others limited), unavailable (service down or dependency absent), unverified (not exercised, such as authenticated ARTEX workflows here). Do not collapse unverified into working.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Test proxy redirect behavior with curl.exe (no redirects followed)",
            code: "curl.exe -s -o NUL -w \"%{http_code} %{redirect_url}`n\" http://127.0.0.1:8000/artex-app\nInvoke-RestMethod http://127.0.0.1:8000/api/artex/capabilities | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "Which URL should the ELEVYN ARTEX iframe load?",
          options: [
            "http://localhost:3000/artex-app/login proxied by Next.js",
            "The ELEVYN backend proxy origin path /artex-app/login",
            "The raw ARTEX URL bypassing all proxies",
            "about:blank",
          ],
          correctIndex: 1,
          explanation:
            "The iframe uses the backend proxy origin's /artex-app path; Next.js should not proxy ARTEX /_next assets.",
        },
        exercise: {
          title: "Trace the proxy contract",
          scenario: "You need to confirm the embedded workspace path is wired correctly.",
          steps: [
            "Request GET /artex-app without following redirects and note the 307 location handling through the proxy.",
            "Inspect the /artex page iframe src and confirm it uses the backend proxy origin.",
            "Record clearly that authenticated interaction inside ARTEX is unverified unless you actually complete it.",
          ],
          successCriteria: [
            "You distinguish reachability from authenticated UI verification.",
            "No Next.js rewrite for ARTEX assets is claimed.",
          ],
        },
        relatedLessons: ["artex-academy/artex-architecture", "security-integrations/integrations-mcp-vpn"],
        tags: ["artex", "proxy", "iframe", "integration"],
      },
      {
        id: "artex-capabilities-and-troubleshooting",
        title: "ARTEX Capabilities, Setup, and Troubleshooting",
        summary:
          "Interpret the 30 classified capabilities, setup modes, and failure handling without overstating integration.",
        estimatedMinutes: 9,
        objectives: [
          "Read classification counts (A-G) and the verified 30-capability breakdown.",
          "Distinguish reusable, adaptable, separate-service, duplicate, incompatible, and extra-infrastructure items.",
          "Troubleshoot disabled, unreachable, or not-ready ARTEX states honestly.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The /api/artex/capabilities endpoint returns 30 capabilities with classifications A through G. In the verified QA snapshot the counts were C:7, B:12, D:6, E:1, F:3, G:1 (no A entries). This matrix tells you how a capability should relate to ELEVYN: reuse, adapt, keep separate, avoid duplicating, mark incompatible, or require extra infrastructure.",
          },
          {
            type: "live",
            widget: "artex",
          },
          {
            type: "table",
            headers: ["Class", "Meaning", "Verified count in QA snapshot", "Examples"],
            rows: [
              ["A", "Directly reusable as-is", "0", "None classified A in the current matrix"],
              ["B", "Adaptable via adapter/integration layer", "12", "Asset graph, exploration graph, evidence mapping, tool invocation, sync, reports"],
              ["C", "Requires/remains a separate service", "7", "Autonomous task planning, planner/worker agents, intent dispatch, sandbox runner, traffic proxy"],
              ["D", "Already exists in ELEVYN; do not duplicate", "6", "Evidence-backed findings, approval gates, execution budgets, agent memory/RAG, MCP, local projects"],
              ["E", "Incompatible / manual-only integration", "1", "Browser extension requires manual user install; not auto-enabled"],
              ["F", "Needs additional infrastructure", "3", "Ghidra service, Android surface, optional JEPA sidecar"],
              ["G", "Requires security redesign before enablement", "1", "Web search integration (provider keys and egress/SSRF review)"],
            ],
          },
          {
            type: "heading",
            text: "Setup and operations reality",
          },
          {
            type: "list",
            items: [
              "ARTEX setup is Docker-based (app, runner, PostgreSQL). The observed QA state had the stack running with health ok and ready true.",
              "Native Go tests inside vendored ARTEX could not be run in this environment because a Go toolchain is absent; report that limitation rather than claiming they passed.",
              "Ghidra, Android tooling, and JEPA are optional compose profiles/infrastructure not enabled by default.",
              "The web search integration (class G) is not enabled without provider keys and an egress/SSRF security review.",
              "Browser extension use is a manual user action and is not verified or auto-installed.",
            ],
          },
          {
            type: "steps",
            items: [
              { title: "ARTEX disabled", detail: "Check ELEVYN configuration for the integration flag. The status endpoint reports enabled=false; do not claim the service is down when it is simply disabled." },
              { title: "Enabled but unreachable", detail: "Verify the configured base URL and whether the ARTEX containers are running and listening on loopback 8787. Check error field in /api/artex/status." },
              { title: "Reachable but not ready", detail: "Health may pass while readiness is false (startup/migrations/dependencies). Wait and re-probe; read health/ready payloads instead of assuming." },
              { title: "Iframe loads but cannot log in", detail: "ARTEX authentication is separate from ELEVYN. Credentials/setup are handled by its own service. Do not weaken auth or expose it beyond loopback; record the flow as unverified if you cannot test it." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Read status and capability classification counts",
            code: "$status = Invoke-RestMethod http://127.0.0.1:8000/api/artex/status\n$caps = Invoke-RestMethod http://127.0.0.1:8000/api/artex/capabilities\n$status | ConvertTo-Json -Depth 6\n$caps.classification_counts | ConvertTo-Json -Depth 4",
          },
          {
            type: "callout",
            tone: "danger",
            title: "No auto-enablement of risky or missing pieces",
            text: "Do not silently enable class G web search, start Ghidra, auto-install the browser extension, or claim ARTEX's sandbox equals host isolation. Keep limitations visible in reports.",
          },
        ],
        knowledgeCheck: {
          question: "What does a class D classification mean in the ARTEX capability matrix?",
          options: [
            "The capability is directly reusable as-is",
            "The capability already exists in ELEVYN and should not be duplicated",
            "The capability is incompatible",
            "The capability needs extra infrastructure",
          ],
          correctIndex: 1,
          explanation:
            "Class D marks capabilities ELEVYN already provides (for example evidence findings, approvals, memory/RAG, MCP, local projects), so integration should reuse them rather than duplicate.",
        },
        exercise: {
          title: "Write a truthful ARTEX status note",
          scenario: "ARTEX status is enabled and reachable with health ok and ready true, but authenticated UI interaction was not tested and Go tests could not run.",
          steps: [
            "Fetch status and capabilities from the API.",
            "Write a note separating verified, partial, unavailable, and unverified items.",
            "Include the AGPL-3.0 notice and source commit.",
          ],
          successCriteria: [
            "All four truthfulness labels are used correctly.",
            "No unverified item is presented as verified.",
          ],
        },
        relatedLessons: ["artex-academy/artex-integration-and-proxy", "osint-academy/investigation-evidence-and-reporting"],
        tags: ["artex", "capabilities", "setup", "troubleshooting", "truthfulness"],
      },
    ],
  },
];
