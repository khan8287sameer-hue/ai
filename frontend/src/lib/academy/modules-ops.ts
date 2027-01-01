import type { AcademyModule } from "./types";

export const OPS_MODULES: AcademyModule[] = [
  {
    id: "terminal-academy",
    order: 11,
    title: "Terminal Academy",
    description:
      "Use PowerShell and CMD sessions over WebSocket with workspace scoping, AI command proposals, the approval gateway, cancellation, and redacted audit logs.",
    overview:
      "The terminal is a real PTY integration, not a fake console. This module explains session lifecycle, working directories, streaming over WebSocket, how AI proposes commands without executing them, and why terminal execution is not OS-level sandboxed.",
    difficulty: "intermediate",
    category: "Security",
    estimatedMinutes: 24,
    icon: "Terminal",
    accent: "green",
    apiEndpoints: [
      "/api/terminal/info",
      "/api/terminal/sessions",
      "/api/terminal/sessions/{session_id}/stream",
      "/api/terminal/assist",
      "/api/terminal/approvals",
      "/api/terminal/audit",
    ],
    relatedModules: ["agents-academy", "security-integrations", "troubleshooting"],
    lessons: [
      {
        id: "terminal-sessions-and-shells",
        title: "Sessions, Shells, and Working Directories",
        summary:
          "Create PowerShell or CMD PTY sessions, understand the approved workspace root, and stream output over WebSocket.",
        estimatedMinutes: 8,
        objectives: [
          "Describe the session lifecycle from creation to close.",
          "Explain how working directories are constrained.",
          "Identify the WebSocket stream endpoint and output ring behavior.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "A terminal session is a real pseudo-terminal process started by the backend. GET /api/terminal/info returns shell availability, limits, and policy. POST /api/terminal/sessions creates a session with a shell (PowerShell or CMD on Windows, or another available shell), a working directory inside the approved workspace, and an in-memory output ring. Sessions are listed with GET /api/terminal/sessions and closed with DELETE /api/terminal/sessions/{session_id}, which terminates the session process tree.",
          },
          {
            type: "facts",
            items: [
              { label: "Session create", value: "POST /api/terminal/sessions (201, returns session_id, shell, cwd, output ring size)" },
              { label: "Input", value: "POST /api/terminal/sessions/{session_id}/input" },
              { label: "Output", value: "GET .../output for the ring buffer, or WebSocket .../stream for live bidirectional streaming" },
              { label: "Resize", value: "POST .../resize with rows and cols" },
              { label: "Close", value: "DELETE /api/terminal/sessions/{session_id} closes the process tree" },
            ],
          },
          {
            type: "heading",
            text: "Working directories",
          },
          {
            type: "paragraph",
            text: "Every session starts inside the elevyn.log approved workspace root, and the workspace API at GET /api/terminal/workspace lists directories inside it. Relative paths resolve from the session cwd. Paths that try to escape the approved workspace root are rejected by backend policy. Changing directories inside the approved root is normal; leaving the root is not permitted by the workspace wrapper.",
          },
          {
            type: "table",
            headers: ["Shell", "Typical availability", "Notes"],
            rows: [
              ["powershell", "Windows PowerShell / PowerShell 7 via pty", "Primary Windows shell; supports cmdlets and native executables"],
              ["cmd", "Windows Command Prompt", "Available where configured; use for legacy batch syntax"],
              ["Other detected shells", "Reported by /api/terminal/info", "Never assume a shell exists; read terminal info first"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect terminal policy and workspace",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/terminal/info | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/terminal/workspace | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "info",
            title: "Real WebSocket endpoint",
            text: "Live terminal streaming uses /api/terminal/sessions/{session_id}/stream. Older notes may mention a generic /api/terminal/ws path; verify against the running route list and the frontend client before wiring integrations.",
          },
        ],
        knowledgeCheck: {
          question: "Which endpoint streams live terminal input/output for an existing session?",
          options: [
            "GET /api/terminal/info",
            "WebSocket /api/terminal/sessions/{session_id}/stream",
            "POST /api/terminal/audit",
            "GET /api/terminal/workspace",
          ],
          correctIndex: 1,
          explanation:
            "The session-scoped WebSocket at /api/terminal/sessions/{session_id}/stream carries live terminal traffic; /output returns the in-memory ring.",
        },
        exercise: {
          title: "Create, inspect, and close a session",
          scenario: "Start a terminal session and verify its workspace bounds without running risky commands.",
          steps: [
            "Call GET /api/terminal/info and note available shells and policy.",
            "Create a session with POST /api/terminal/sessions and record its session_id and cwd.",
            "Read session metadata, then close it with DELETE and confirm it disappears from the active list.",
          ],
          successCriteria: [
            "The reported cwd is inside the approved workspace root.",
            "Session cleanup is confirmed.",
          ],
        },
        relatedLessons: ["terminal-academy/approvals-execution-cancellation", "terminal-academy/sandboxing-limits-and-audit"],
        tags: ["terminal", "websocket", "sessions", "powershell"],
      },
      {
        id: "approvals-execution-cancellation",
        title: "AI Proposals, Approvals, Cancellation, and Logs",
        summary:
          "Use /api/terminal/assist safely, approve or reject proposed commands, cancel execution, and read redacted audit records.",
        estimatedMinutes: 8,
        objectives: [
          "Explain that /api/terminal/assist only proposes commands and never executes them.",
          "Walk through the approval gateway states: pending, approved, executed, rejected, cancelled.",
          "Use cancellation and explain what audit logs retain or redact.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The terminal has an AI helper at POST /api/terminal/assist. It asks the configured local model to propose command text for the current context, but it has no execution capability. Proposed commands follow the same human approval path as anything else: POST /api/terminal/approvals creates a pending approval for a session and command; a human approves, rejects, executes, or cancels it. Approving with the default run behavior executes once in the target session.",
          },
          {
            type: "steps",
            items: [
              { title: "Propose", detail: "POST /api/terminal/assist with context returns proposed command text. Treat it as untrusted until a human reviews it." },
              { title: "Request approval", detail: "POST /api/terminal/approvals with session_id, command, and optional description returns an approval id with status pending." },
              { title: "Human decision", detail: "POST /api/terminal/approvals/{id}/approve runs the command once (or records approval according to the request body); /reject refuses it; /cancel cancels a pending request or aborts in-flight work." },
              { title: "Cancel running command", detail: "POST /api/terminal/sessions/{session_id}/cancel sends Ctrl+C to interrupt input or the foreground command." },
              { title: "Diagnose after the fact", detail: "POST /api/terminal/approvals/{id}/diagnose asks local Ollama to analyse an executed or failed approval. If Ollama is offline or slow, the diagnosis fails honestly." },
              { title: "Review logs", detail: "GET /api/terminal/audit returns the redacted audit log of terminal activity; GET /api/terminal/approvals lists approval requests." },
            ],
          },
          {
            type: "table",
            headers: ["Endpoint", "Effect", "Safety note"],
            rows: [
              ["POST /api/terminal/assist", "Returns AI-proposed command(s)", "Never executes; model output can be wrong or dangerous"],
              ["POST /api/terminal/approvals", "Creates pending approval", "Nothing runs until approved"],
              ["POST /approvals/{id}/approve", "Approves and runs once by default", "Read the exact command and cwd before approving"],
              ["POST /approvals/{id}/reject", "Rejects pending request", "Records human decision"],
              ["POST /approvals/{id}/cancel", "Cancels pending or in-flight execution", "Use for work that has not finished"],
              ["POST /sessions/{id}/cancel", "Sends Ctrl+C to the PTY", "Interrupts foreground command in that session"],
              ["POST /approvals/{id}/diagnose", "Requests AI diagnosis", "Requires reachable model runtime"],
            ],
          },
          {
            type: "example",
            title: "Approval request shape",
            input: 'POST /api/terminal/approvals\n{"session_id": "sess_...", "command": "Get-ChildItem", "description": "List workspace files"}',
            output: '201 with an approval record including an id and status "pending".',
          },
          {
            type: "callout",
            tone: "warning",
            title: "AI proposals are not approvals",
            text: "A proposed command from /api/terminal/assist is only text. Never auto-approve model-proposed commands, especially anything that deletes files, changes security settings, installs software, contacts remote hosts, or prints credentials.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect approvals and redacted audit log",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/terminal/approvals | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/terminal/audit | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "What does POST /api/terminal/assist do?",
          options: [
            "Runs the command immediately in the active PTY",
            "Returns AI-proposed command text without executing it; execution still requires approval",
            "Disables the audit log",
            "Installs missing terminal tools",
          ],
          correctIndex: 1,
          explanation:
            "The assist endpoint only proposes commands. Human approval through the approval gateway is still required before execution.",
        },
        exercise: {
          title: "Trace an approval without running anything destructive",
          scenario: "Use a read-only command such as Get-Location.",
          steps: [
            "Create a session and request approval for 'Get-Location'.",
            "Review the pending approval, approve it, and observe output in the session.",
            "Reject a second harmless approval request and confirm its status changes.",
            "Check /api/terminal/audit and note which fields are visible or redacted.",
          ],
          successCriteria: [
            "Approval states match the actions you took.",
            "Audit output contains no exposed secrets.",
          ],
        },
        relatedLessons: ["terminal-academy/terminal-sessions-and-shells", "terminal-academy/sandboxing-limits-and-audit"],
        tags: ["terminal", "approvals", "cancellation", "audit", "ai-assist"],
      },
      {
        id: "sandboxing-limits-and-audit",
        title: "Sandboxing Limits and Safe Terminal Practice",
        summary:
          "Understand exactly what workspace bounds, approvals, and audit redaction protect, and what they do not.",
        estimatedMinutes: 8,
        objectives: [
          "State clearly that terminal execution is not OS-level sandboxed.",
          "Explain workspace bounds, process context, and why approval is not a sandbox.",
          "Adopt a safe operating pattern for terminal work.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Critical: terminal execution in elevyn.log is NOT OS-level sandboxed. There is no container, VM, seccomp profile, or separate low-privilege OS user isolating terminal commands by default. Commands run as the same host user with the same filesystem and network access the elevated context has. The backend enforces workspace path policy and the human approval gateway, and it redacts audit logs, but those are application-level controls, not kernel-enforced process isolation.",
          },
          {
            type: "table",
            headers: ["Control", "What it does", "What it does NOT do"],
            rows: [
              ["Workspace-bounded wrapper", "Resolves relative paths from session cwd and rejects paths escaping the approved workspace root", "Does not virtualise the OS; native binaries or scripts you approve may still access other resources, so review commands carefully"],
              ["Human approval gateway", "Requires explicit approval before execution of gated commands", "Does not make an unsafe command safe; approval is a human judgment point"],
              ["Redacted audit logging", "Records terminal activity and strips sensitive values such as passwords/keys from logs", "Does not prevent a command from printing a secret to your screen or writing it to a file"],
              ["Session cancel / close", "Sends Ctrl+C or terminates the session process tree", "Does not roll back filesystem or network side effects already performed"],
              ["Multiple sessions", "Independent PTY sessions in the approved workspace", "No OS process isolation between sessions; they share the same host user context"],
            ],
          },
          {
            type: "callout",
            tone: "danger",
            title: "Never treat the terminal as a sandbox",
            text: "Do not run unknown samples, untrusted installers, destructive commands, or tests against third-party targets. If you need isolation for risky work, use a separate disposable VM or container that you control, and do not claim elevyn.log provides OS-level sandboxing.",
          },
          {
            type: "list",
            ordered: true,
            items: [
              "Read the exact command, arguments, working directory, and shell before approving.",
              "Prefer read-only commands (Get-Location, Get-ChildItem, git status) for initial checks.",
              "Make one bounded change at a time and verify the result with a follow-up check.",
              "Use the session-scoped output ring and audit log for evidence; do not paste secrets into commands.",
              "Close sessions when finished so the process tree is terminated.",
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Read-only session commands to understand scope",
            code: "Get-Location\nGet-ChildItem -Force | Select-Object Name, Mode, Length\nGet-Command python, node, git -ErrorAction SilentlyContinue | Select-Object Name, Source",
          },
        ],
        knowledgeCheck: {
          question: "Which statement about terminal isolation is accurate?",
          options: [
            "Every terminal command runs inside a kernel sandbox",
            "Terminal commands are workspace-bounded and approval-gated but not OS-level sandboxed; they run in the host user context",
            "Approval replaces the need for workspace bounds",
            "Multiple sessions run as different OS users for isolation",
          ],
          correctIndex: 1,
          explanation:
            "The backend applies workspace path policy, approvals, and audit redaction, but there is no OS-level sandbox or separate user isolation. Treat approvals as a human control, not a containment boundary.",
        },
        exercise: {
          title: "Write a safe-operations checklist",
          scenario: "A teammate wants to run a downloaded script through the terminal.",
          steps: [
            "List the risks given that execution is not OS-level sandboxed.",
            "State what should be reviewed before approval and what isolation alternative you would require for truly untrusted code.",
            "Note which audit controls exist and what they do not prevent.",
          ],
          successCriteria: [
            "You explicitly mention the lack of OS-level sandboxing.",
            "You do not claim approvals or workspace bounds make untrusted code safe.",
          ],
        },
        relatedLessons: ["terminal-academy/approvals-execution-cancellation", "security-integrations/security-centre"],
        tags: ["terminal", "sandbox", "safety", "audit"],
      },
    ],
  },
  {
    id: "security-integrations",
    order: 12,
    title: "Security and Integrations",
    description:
      "Use the Security Center evidence workflow, Cybersecurity workspace, Code Audit, MCP integrations, playbooks, and VPN truthfully.",
    overview:
      "elevyn.log separates evidence-backed findings from assessment tooling and external integrations. This module shows how guard policies, Security Center evidence, Cybersecurity records, Code Audit scans, MCP calls, playbooks, and VPN status connect without overstating protection.",
    difficulty: "intermediate",
    category: "Security",
    estimatedMinutes: 24,
    icon: "ShieldCheck",
    accent: "red",
    apiEndpoints: [
      "/api/evidence/findings",
      "/api/guard/policies",
      "/api/cybersecurity/assessments",
      "/api/code-audit/scans",
      "/api/mcp/servers",
      "/api/playbooks",
      "/api/vpn/status",
    ],
    relatedModules: ["osint-academy", "artex-academy", "terminal-academy"],
    lessons: [
      {
        id: "security-centre",
        title: "Security Center, Evidence, and Guard Policies",
        summary:
          "Record assets, evidence-backed findings, verification decisions, reports, and guard policy evaluations.",
        estimatedMinutes: 8,
        objectives: [
          "Name the Security Center API groups for assets, findings, evidence, and guard.",
          "Explain why a finding needs evidence before verification.",
          "Use guard policies and budgeted tasks as application-level controls.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Security Center is the evidence vault and decision layer. Assets (/api/evidence/assets) represent things you assess. Findings (/api/evidence/findings) are deduplicated by key and can have evidence attached. Verification requires actual attached evidence, and finding status changes are recorded. Reports can be exported per finding or across the workspace. Guard policies (/api/guard/policies) and budgeted guard tasks (/api/guard/tasks) provide application-level evaluation, decisions, and token/turn/runtime budgets for agent work.",
          },
          {
            type: "table",
            headers: ["API", "Purpose", "Truthfulness rule"],
            rows: [
              ["/api/evidence/assets", "Create and manage assessed assets", "Only list real scoped assets; no invented inventory"],
              ["/api/evidence/findings", "Store findings with severity, status, and dedup key", "Do not create a finding without a factual basis"],
              ["/api/evidence/findings/{id}/evidence", "Attach evidence items to a finding", "Preserve origin and integrity details"],
              ["/api/evidence/findings/{id}/verify", "Verify a finding; requires evidence", "Verification fails without evidence rather than faking success"],
              ["/api/evidence/report", "Export evidence report", "Report reflects stored records and their current state"],
              ["/api/guard/evaluate", "Evaluate an action against policy", "Decision is advisory/enforcement output, not a sandbox"],
              ["/api/guard/tasks", "Budgeted tasks with usage tracking", "Budgets are application-level, not kernel limits"],
            ],
          },
          {
            type: "steps",
            items: [
              { title: "Create or select an asset", detail: "Register the target under assessment with accurate identifiers." },
              { title: "Capture a finding", detail: "State title, severity, description, and a stable dedup key. Keep inference clearly worded as inference." },
              { title: "Attach evidence", detail: "Link the actual observation, artefact hash, or report excerpt that supports the finding." },
              { title: "Verify and report", detail: "Verify only when evidence exists; export the report and review it for unsupported claims." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect evidence-backed findings and guard policies",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/evidence/findings | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/guard/policies | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/guard/decisions | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "info",
            title: "Guard is a policy layer, not a sandbox",
            text: "Guard policies and task budgets constrain agent workflows at the application layer. They do not replace OS isolation, network controls, or the terminal approval gateway.",
          },
        ],
        knowledgeCheck: {
          question: "What happens when you try to verify a finding that has no attached evidence?",
          options: [
            "The backend marks it verified anyway",
            "Verification is refused because evidence is required",
            "The finding is deleted automatically",
            "ARTEX verifies it remotely",
          ],
          correctIndex: 1,
          explanation:
            "Verification requires evidence. This prevents unsubstantiated findings from being marked verified.",
        },
        exercise: {
          title: "Create an evidence-backed finding",
          scenario: "Record a real, low-risk configuration observation from your own local project.",
          steps: [
            "Create an asset representing your project or local target.",
            "Create a finding with a factual description and dedup key.",
            "Attach evidence and verify the finding; export the report.",
          ],
          successCriteria: [
            "Finding verification succeeds only after evidence is attached.",
            "The report contains no invented claims.",
          ],
        },
        relatedLessons: ["security-integrations/cybersecurity-and-code-audit", "osint-academy/investigation-evidence-and-reporting"],
        tags: ["security", "evidence", "guard", "findings"],
      },
      {
        id: "cybersecurity-and-code-audit",
        title: "Cybersecurity Workspace and Code Audit",
        summary:
          "Organise assessments, scopes, assets, scans, tool executions, and static code audit scans with truthful results.",
        estimatedMinutes: 8,
        objectives: [
          "Describe the Cybersecurity assessment/scope/asset/finding/scan APIs.",
          "Explain how Code Audit handles findings, cancellation, and reports.",
          "Respect authorisation and scope boundaries for security work.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Cybersecurity workspace (/api/cybersecurity/*) organises assessments, scopes, assets, findings, scans, catalogued tools/skills, and tool/skill execution records. Scope records define what is authorised. The Code Audit workspace (/api/code-audit/*) lists local analysis tools and runs scans over authorised code, storing findings that can be reviewed, updated, cancelled, and exported as a report.",
          },
          {
            type: "table",
            headers: ["Workspace", "Main endpoints", "What it records"],
            rows: [
              ["Cybersecurity", "/api/cybersecurity/assessments, /scopes, /assets, /findings, /scans", "Assessment structure, authorised scope, assets, findings, and scan history"],
              ["Cybersecurity tools/skills", "/api/cybersecurity/tools, /skills, /tool-executions, /skill-executions", "Workspace-specific tool/skill configuration and execution records"],
              ["Threat intel", "/api/cybersecurity/threat-intel", "Stored threat-intelligence entries with provenance"],
              ["Code Audit", "/api/code-audit/tools, /scans, /scans/{id}/findings, /report, /cancel", "Static analysis tool status, scan lifecycle, findings, and exports"],
            ],
          },
          {
            type: "steps",
            items: [
              { title: "Define assessment and scope", detail: "Create an assessment and explicit scope entries before adding targets or running scans." },
              { title: "Register assets", detail: "Add real assets covered by the scope. Do not add third-party targets you are not authorised to assess." },
              { title: "Run allowed checks", detail: "Use operational tools and wired skills. Many catalogued security tools are not installed; unavailable tools must be reported, not faked." },
              { title: "Review findings", detail: "Findings are stored with severity and status. Code Audit reports show real scanner output; secrets are redacted in descriptions/titles when required." },
              { title: "Close the loop", detail: "Move verified issues into evidence-backed findings or remediation tracking, and keep the audit trail intact." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect cybersecurity and code audit resourcelists",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/cybersecurity/assessments | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/code-audit/tools | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/code-audit/scans | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Authorisation is not optional",
            text: "Scope records and approval gates do not confer legal authorisation. Only assess systems you own or are explicitly permitted to test. Code Audit should run only on code you are allowed to analyse.",
          },
        ],
        knowledgeCheck: {
          question: "Which is the correct order for a scoped security assessment?",
          options: [
            "Run scans first, define scope later if something is found",
            "Define assessment and authorised scope, register in-scope assets, then run permitted checks and review findings",
            "Skip findings and only export raw scan logs",
            "Enable every catalogued tool regardless of install status",
          ],
          correctIndex: 1,
          explanation:
            "Scope and authorisation come before collection. Findings should be reviewed and backed by real tool output.",
        },
        exercise: {
          title: "Plan a safe local code audit",
          scenario: "You want to audit a small local project you own.",
          steps: [
            "Inspect /api/code-audit/tools to see which scanners are actually available.",
            "Run a Code Audit scan on an authorised local project only if a real tool is available; otherwise document the missing scanner.",
            "Review the scan report and note any cancelled or failed steps honestly.",
          ],
          successCriteria: [
            "You do not claim a scanner ran if its tool is unavailable.",
            "Findings are tied to actual scan output.",
          ],
        },
        relatedLessons: ["security-integrations/security-centre", "tools-academy/tool-health-and-troubleshooting"],
        tags: ["security", "cybersecurity", "code-audit", "authorization"],
      },
      {
        id: "integrations-mcp-vpn",
        title: "Integrations, MCP, Playbooks, and VPN",
        summary:
          "Manage MCP servers and approval-gated tool calls, render playbooks, and report VPN status honestly.",
        estimatedMinutes: 8,
        objectives: [
          "Explain the MCP server/call lifecycle and approval decisions.",
          "Describe playbooks and markdown rendering.",
          "Interpret VPN status truthfully, including when WireGuard is unavailable.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Integrations hosts MCP servers and playbooks. MCP servers are registered with a command/connection configuration, can be connected, and expose discovered tools. Calling an MCP tool creates a call record that may require approval; pending calls can be approved, denied, or cancelled and every call has an audit record. Playbooks are reusable runbooks that can be listed, created, edited, and rendered to markdown for use during an investigation.",
          },
          {
            type: "table",
            headers: ["Integration", "Endpoints", "Lifecycle"],
            rows: [
              ["MCP servers", "GET/POST /api/mcp/servers, PATCH/DELETE /api/mcp/servers/{id}", "Register, connect, inspect tools, enable/disable"],
              ["MCP tool calls", "POST /api/mcp/servers/{id}/call, GET /api/mcp/calls, POST /api/mcp/calls/{id}/approve|deny|cancel", "Call, review if approval-gated, decide, audit"],
              ["Playbooks", "GET/POST /api/playbooks, PATCH/DELETE /api/playbooks/{id}, POST /api/playbooks/{id}/render", "Browse built-ins or author custom runbooks, render markdown"],
              ["VPN", "GET /api/vpn/status, POST /api/vpn/toggle, CRUD /api/vpn/peers, GET /api/vpn/server-config", "Report real tunnel status; WireGuard must be installed for toggling"],
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "VPN OFF when WireGuard is absent",
            text: "On hosts where WireGuard is not installed, the VPN state is truthfully reported as unavailable/OFF and toggling cannot bring a tunnel up. Do not display a fake connected state. If you need VPN functionality, install WireGuard yourself and configure peers deliberately.",
          },
          {
            type: "steps",
            items: [
              { title: "Register MCP server", detail: "Add a local MCP server definition. Use only trusted commands and avoid embedding secrets directly in command lines." },
              { title: "Connect and inspect", detail: "Call /connect and list discovered tools. Connection failure should surface the real error." },
              { title: "Review tool calls", detail: "Calling a tool creates a recorded call. Approval-gated calls wait for approve/deny; cancel stops pending work." },
              { title: "Use playbooks", detail: "Render a playbook to markdown to guide a repeatable process, and adapt steps only to capabilities that exist." },
              { title: "Check VPN status", detail: "Read /api/vpn/status before claiming tunnel state. Toggle operates the real local WireGuard interface." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect MCP servers, playbooks, and VPN status",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/mcp/servers | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/playbooks | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/vpn/status | ConvertTo-Json -Depth 5",
          },
        ],
        knowledgeCheck: {
          question: "What should the UI show when WireGuard is not installed?",
          options: [
            "Connected, because the page loaded",
            "VPN OFF / unavailable, because toggling cannot create a real tunnel without WireGuard",
            "A fake public IP address",
            "An enabled tunnel indicator with hidden errors",
          ],
          correctIndex: 1,
          explanation:
            "VPN status must reflect the real host. Without WireGuard the tunnel cannot come up, so the honest state is OFF/unavailable.",
        },
        exercise: {
          title: "Inspect integrations without changing state",
          scenario: "Prepare an integration inventory for a handover.",
          steps: [
            "List MCP servers and playbooks from the live API.",
            "Read VPN status and record whether WireGuard is available.",
            "Note any approval-gated MCP calls currently pending without approving them.",
          ],
          successCriteria: [
            "Every item reflects a live API response.",
            "VPN state is stated truthfully even when off/unavailable.",
          ],
        },
        relatedLessons: ["artex-academy/artex-integration-and-proxy", "troubleshooting/services-and-ui-issues"],
        tags: ["integrations", "mcp", "playbooks", "vpn"],
      },
    ],
  },
  {
    id: "settings-academy",
    order: 13,
    title: "Settings Academy",
    description:
      "Configure settings safely with atomic validation, manage AI providers and the local vault, and understand backup and restore.",
    overview:
      "Settings control model behavior, retrieval flags, and terminal preferences while providers store credentials separately in a vault-backed record. This module explains validation rules, provider testing, and backup/restore behavior without revealing or losing secrets.",
    difficulty: "beginner",
    category: "Operations",
    estimatedMinutes: 20,
    icon: "Settings",
    accent: "cyan",
    apiEndpoints: [
      "/api/settings",
      "/api/settings/reset",
      "/api/providers",
      "/api/providers/{provider_id}/test",
      "/api/backup",
      "/api/backup/restore",
    ],
    relatedModules: ["getting-started", "chat-ai-workspace", "troubleshooting"],
    lessons: [
      {
        id: "settings-and-validation",
        title: "Application Settings and Validation",
        summary:
          "Update known settings atomically, understand 422 validation errors, and reset defaults deliberately.",
        estimatedMinutes: 7,
        objectives: [
          "Explain the PATCH /api/settings contract and atomic validation.",
          "List representative settings and their valid ranges.",
          "Use reset only with intent and verify the resulting values.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Settings are stored as string key/value pairs in SQLite and exposed through GET /api/settings. PATCH /api/settings accepts a settings object. Every key must be known and every value must pass its validator; if any entry is invalid, the whole request is rejected with HTTP 422 and no partial changes are applied. POST /api/settings/reset restores defaults.",
          },
          {
            type: "table",
            headers: ["Setting key", "Validation / expected values", "Effect"],
            rows: [
              ["default_model", "Model name string (must be valid format)", "Default model selection"],
              ["temperature", "Number 0.0 to 2.0", "Sampling randomness"],
              ["context_length", "Integer 128 to 131072", "Context window budget"],
              ["max_tokens", "Integer 1 to 131072", "Response token limit"],
              ["top_p", "Number 0.0 to 1.0", "Nucleus sampling"],
              ["top_k", "Integer 1 to 200", "Top-k sampling"],
              ["repeat_penalty", "Number 0.5 to 2.0", "Repetition penalty"],
              ["streaming_enabled", "Boolean string (true/false)", "Stream chat responses"],
              ["memory_retrieval_enabled", "Boolean string", "Include saved memory in chat context when applicable"],
              ["thinking_enabled", "Boolean string", "Toggle model thinking mode where supported"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Read settings and submit a validated update",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/settings | ConvertTo-Json -Depth 5\nInvoke-RestMethod -Method Patch http://127.0.0.1:8000/api/settings -ContentType 'application/json' -Body '{\"settings\":{\"temperature\":\"0.5\"}}' | ConvertTo-Json -Depth 5",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Invalid batches are rejected atomically",
            text: "Sending one valid change and one unknown key or out-of-range value returns 422 and applies nothing. Read the error detail and correct all entries before retrying.",
          },
          {
            type: "steps",
            items: [
              { title: "Fetch current values", detail: "Always read settings before editing; the UI and API return the stored values." },
              { title: "Change one concern at a time", detail: "Keep updates small so you know which change caused any behavior difference." },
              { title: "Confirm after write", detail: "The response returns the persisted settings. Verify the new values." },
              { title: "Reset deliberately", detail: "POST /api/settings/reset overwrites customized settings with defaults; confirm before calling." },
            ],
          },
        ],
        knowledgeCheck: {
          question: "What happens if a PATCH /api/settings request includes one valid key and one unknown key?",
          options: [
            "The valid key is saved and the unknown key is ignored",
            "The entire request returns 422 and no settings are changed",
            "The server crashes",
            "The unknown key is created automatically",
          ],
          correctIndex: 1,
          explanation:
            "Settings updates are validated atomically. Any unknown key or invalid value rejects the entire batch with 422.",
        },
        exercise: {
          title: "Validate, apply, and revert one setting",
          scenario: "Change a safe setting such as temperature to 0.5, then revert it.",
          steps: [
            "Read current settings and note temperature.",
            "PATCH temperature to 0.5, confirm the response, then restore the original value.",
            "Try an out-of-range value such as temperature 9 and confirm 422 with no change.",
          ],
          successCriteria: [
            "Valid update persists and is reverted.",
            "Invalid update leaves stored settings untouched.",
          ],
        },
        relatedLessons: ["settings-academy/providers-and-vault", "settings-academy/backup-and-restore"],
        tags: ["settings", "validation", "422"],
      },
      {
        id: "providers-and-vault",
        title: "AI Providers and Secret Hygiene",
        summary:
          "Configure external AI providers, test connectivity, and keep API keys out of chat, logs, and reports.",
        estimatedMinutes: 7,
        objectives: [
          "Describe provider CRUD and the test endpoint.",
          "Explain the difference between local Ollama and external providers.",
          "Apply secret-handling rules when configuring or troubleshooting providers.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Local inference runs through Ollama, reported by /api/runtime/status and /api/models. External providers (OpenAI-compatible endpoints, Google Gemini, OpenRouter, and others) are managed through /api/providers and the AI Providers page. Provider records store configuration and a vault-backed credential reference. The provider test endpoint (/api/providers/{provider_id}/test) performs a real connectivity check and reports the real result.",
          },
          {
            type: "table",
            headers: ["Action", "Endpoint", "Notes"],
            rows: [
              ["List providers", "GET /api/providers", "Shows configured providers; secrets should not be exposed in plain text"],
              ["Create provider", "POST /api/providers", "Configure name/type/base URL/credential reference"],
              ["Update provider", "PATCH /api/providers/{provider_id}", "Rotate keys or change endpoint settings"],
              ["Delete provider", "DELETE /api/providers/{provider_id}", "Removes configuration; confirm intent"],
              ["Test provider", "POST /api/providers/{provider_id}/test", "Real connectivity check; failures are real errors"],
              ["List chat models", "GET /api/providers/chat-models", "Aggregated selectable models from configured providers"],
            ],
          },
          {
            type: "list",
            items: [
              "Never paste an API key into chat, a terminal command, a report, or a Git commit.",
              "Never claim a provider is connected until the test endpoint succeeds and a real model call works.",
              "If a provider key is missing or rejected, say so plainly and recommend re-entering it via the provider configuration UI.",
              "Do not log raw provider responses that might echo credentials; use the test status and sanitized error.",
              "Registry entries like gemini/openrouter/openai-compatible are marked unsupported as local tool binaries because they are managed through Providers, not executed from PATH.",
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect providers and runtime status",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/providers | ConvertTo-Json -Depth 4\nInvoke-RestMethod http://127.0.0.1:8000/api/runtime/status | ConvertTo-Json -Depth 4\nInvoke-RestMethod http://127.0.0.1:8000/api/models | ConvertTo-Json -Depth 4",
          },
          {
            type: "callout",
            tone: "danger",
            title: "Secrets stay out of evidence",
            text: "If a screenshot, log, or response contains a credential, redact it before attaching it as evidence or sharing a report. Vault storage protects configured credentials, not accidental pastes elsewhere.",
          },
        ],
        knowledgeCheck: {
          question: "How should you verify that a newly configured external AI provider works?",
          options: [
            "Assume it works because the record saved",
            "Call POST /api/providers/{provider_id}/test and confirm a real model call succeeds, reporting failures honestly",
            "Paste the API key into chat to ask the model",
            "Look at the sidebar color",
          ],
          correctIndex: 1,
          explanation:
            "Saving configuration does not prove connectivity. The provider test endpoint performs a real check, and a real model call confirms end-to-end function.",
        },
        exercise: {
          title: "Audit provider readiness",
          scenario: "You need to know which model sources are actually usable.",
          steps: [
            "Read /api/runtime/status and /api/models for Ollama.",
            "Read /api/providers and identify configured external providers without printing keys.",
            "Test one configured provider and record the real pass/fail message.",
          ],
          successCriteria: [
            "No secrets appear in your notes.",
            "Readiness claims match actual test/model responses.",
          ],
        },
        relatedLessons: ["settings-academy/settings-and-validation", "troubleshooting/runtime-and-ai-issues"],
        tags: ["providers", "vault", "secrets", "models"],
      },
      {
        id: "backup-and-restore",
        title: "Backup, Restore, and Data Safety",
        summary:
          "Create backups, understand what they contain, and restore only with a clear recovery plan.",
        estimatedMinutes: 6,
        objectives: [
          "List backups and create a new backup through /api/backup.",
          "Explain what data belongs in the SQLite database and backups.",
          "Describe risks of restore and how to verify afterwards.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "GET /api/backup lists existing database backups with filename, size, checksum, and timestamp. POST /api/backup creates a new backup. POST /api/backup/restore restores from a selected backup and is a destructive, state-changing operation: records created after that backup are lost. The Settings Backups tab also lets you download a backup and inspect metadata.",
          },
          {
            type: "facts",
            items: [
              { label: "Database", value: "SQLite at the configured DATABASE_PATH (default under backend/data)" },
              { label: "Includes", value: "Conversations, projects, memory, knowledge, capabilities, agents, OSINT, terminal approvals, settings, Academy progress/bookmarks/tours" },
              { label: "Backup API", value: "GET /api/backup, POST /api/backup, POST /api/backup/restore" },
              { label: "Integrity", value: "Each backup entry includes a checksum and size for verification" },
            ],
          },
          {
            type: "steps",
            items: [
              { title: "Back up before risky changes", detail: "Create a backup before migrations, bulk deletions, or restore operations." },
              { title: "Download and store safely", detail: "Backups may contain conversation data, settings, and provider metadata. Store them in an access-controlled location." },
              { title: "Plan restore", detail: "Restore overwrites current state. Confirm the target backup timestamp and accept that newer records will be lost." },
              { title: "Verify after restore", detail: "Check health, settings, and key records, and confirm Academy persistence still works after the backend reconnects." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "List backups and create one",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/backup | ConvertTo-Json -Depth 5\nInvoke-RestMethod -Method Post http://127.0.0.1:8000/api/backup | ConvertTo-Json -Depth 5",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Backups are not encryption",
            text: "A backup protects against data loss, not unauthorized access. Protect backup files like any other sensitive workspace data, and never attach them to public reports.",
          },
        ],
        knowledgeCheck: {
          question: "What is the main risk of POST /api/backup/restore?",
          options: [
            "It only reads data and changes nothing",
            "It overwrites current database state with the backup, losing records created after that backup",
            "It installs missing tools",
            "It resets Academy progress to 100% complete",
          ],
          correctIndex: 1,
          explanation:
            "Restore replaces state with the selected backup; newer records are lost. Always confirm the backup timestamp and plan recovery.",
        },
        exercise: {
          title: "Create and verify a backup entry",
          scenario: "Prepare a restore point before experimenting.",
          steps: [
            "Create a backup through the API or Settings UI.",
            "Confirm the new entry appears in GET /api/backup with size and checksum.",
            "Record the filename and timestamp in your notes without restoring.",
          ],
          successCriteria: [
            "Backup appears in the list with non-zero size and checksum.",
            "No restore is performed without explicit need.",
          ],
        },
        relatedLessons: ["settings-academy/settings-and-validation", "troubleshooting/first-response-checklist"],
        tags: ["backup", "restore", "database", "safety"],
      },
    ],
  },
  {
    id: "troubleshooting",
    order: 14,
    title: "Troubleshooting Centre",
    description:
      "Diagnose backend connectivity, Ollama/runtime failures, unavailable tools, proxy issues, and UI defects with evidence-first steps.",
    overview:
      "Troubleshooting is a disciplined loop: reproduce, observe, isolate, fix the smallest cause, and verify. This centre covers the common failure classes in elevyn.log and routes you to real diagnostics and Academy lessons.",
    difficulty: "beginner",
    category: "Operations",
    estimatedMinutes: 22,
    icon: "Stethoscope",
    accent: "amber",
    apiEndpoints: [
      "/api/health",
      "/api/diagnostics",
      "/api/runtime/status",
      "/api/system/pulse",
      "/api/capabilities/tools/refresh",
      "/api/artex/status",
      "/api/vpn/status",
    ],
    relatedModules: ["getting-started", "chat-ai-workspace", "tools-academy"],
    lessons: [
      {
        id: "first-response-checklist",
        title: "First-Response Checklist",
        summary:
          "Follow a deterministic triage order: UI shell, backend health, database, runtime, then feature-specific checks.",
        estimatedMinutes: 7,
        objectives: [
          "Apply a layered triage order instead of guessing.",
          "Use real diagnostics endpoints and record evidence.",
          "Avoid destructive fixes such as database deletion as a first step.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Most apparent failures are one of four layers: the browser/frontend process, the FastAPI backend, the SQLite database, or an external dependency (Ollama, ARTEX, a provider, a missing binary). Triage from the inside out and record what each layer reports before changing anything.",
          },
          {
            type: "steps",
            items: [
              { title: "1. Check the browser and frontend", detail: "Is the Next.js page loaded on localhost:3000? Check the browser console and network tab for real errors. A blank page with unstyled HTML usually means a frontend build/render failure, not a backend outage." },
              { title: "2. Check backend health", detail: "GET http://127.0.0.1:8000/api/health should return status ok. If the port is not listening, start the backend with the project virtual environment." },
              { title: "3. Check diagnostics", detail: "GET /api/diagnostics reports environment checks and runtime facts. Use it instead of assuming versions, ports, or DB state." },
              { title: "4. Check runtime and models", detail: "GET /api/runtime/status shows whether Ollama is reachable and which model is active." },
              { title: "5. Check the specific feature", detail: "Capabilities, OSINT, ARTEX, VPN, and terminal each have status or error endpoints. Read them before touching settings." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Baseline health checks",
            code: "$base = 'http://127.0.0.1:8000'\nInvoke-RestMethod \"$base/api/health\" | ConvertTo-Json -Depth 4\nInvoke-RestMethod \"$base/api/runtime/status\" | ConvertTo-Json -Depth 4\nInvoke-RestMethod \"$base/api/diagnostics\" | ConvertTo-Json -Depth 5\ncurl.exe -s -o NUL -w \"%{http_code}`n\" \"$base/docs\"",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Do not delete the database to 'fix' a UI bug",
            text: "Deleting data is irreversible and rarely the right first response. Inspect logs/API responses and reproduce with a minimal case. Use backup/restore only with a clear plan.",
          },
          {
            type: "list",
            items: [
              "Capture exact error text and timestamps.",
              "Note which requests failed and their status codes.",
              "Check whether the issue is reproducible after a reload.",
              "Separate observed facts from hypotheses in your notes.",
            ],
          },
        ],
        knowledgeCheck: {
          question: "The /academy page shows plain unstyled heading text only, while /api/health returns ok. What is the most likely layer to investigate first?",
          options: [
            "Delete the SQLite database",
            "Frontend rendering/build for the Academy page rather than the backend health",
            "Reinstall Windows",
            "Disable approvals",
          ],
          correctIndex: 1,
          explanation:
            "Backend health can be fine while a specific frontend route renders a placeholder or hits a component/build error. Check the frontend code, console, and network first.",
        },
        exercise: {
          title: "Run a baseline triage",
          scenario: "Verify the local stack without modifying state.",
          steps: [
            "Call /api/health, /api/runtime/status, and /api/diagnostics.",
            "Open the Diagnostics page and compare displayed checks with the API.",
            "Write a three-line status summary separating frontend, backend, and runtime.",
          ],
          successCriteria: [
            "Every statement maps to a real endpoint or observed UI state.",
          ],
        },
        relatedLessons: ["troubleshooting/runtime-and-ai-issues", "troubleshooting/services-and-ui-issues"],
        tags: ["troubleshooting", "diagnostics", "triage"],
      },
      {
        id: "runtime-and-ai-issues",
        title: "Runtime, Ollama, and AI Failures",
        summary:
          "Diagnose disconnected runtime badges, missing models, slow inference, 503s, and provider failures honestly.",
        estimatedMinutes: 8,
        objectives: [
          "Explain the difference between backend health and Ollama connectivity.",
          "Choose safe remedies for offline Ollama, missing models, and slow inference.",
          "Report AI failures without fabricating model output.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The header Runtime badge reflects /api/runtime/status ollama_connected. A red Disconnected badge means the backend is running but cannot reach Ollama; the Academy and local records still work. The Dashboard Command Controls can start/stop a local Ollama process managed by elevyn.log, or you can check that Ollama is running and reachable at its configured URL.",
          },
          {
            type: "table",
            headers: ["Symptom", "Check", "Truthful fix / response"],
            rows: [
              ["Runtime badge Disconnected", "GET /api/runtime/status; confirm Ollama process and URL", "Start Ollama via Command Controls or manually; verify status becomes connected"],
              ["Model not found", "GET /api/models and GET /api/settings", "Pull or select an installed model; do not assume a model name exists"],
              ["Chat slow or returns 503/timeout", "Runtime status, telemetry, model size, Ollama logs", "Wait, choose a smaller installed model, or stop generation. Report the timeout accurately"],
              ["Active model null / no models", "GET /api/models; Settings default_model", "Pull/select an installed model; configure a provider if using external models"],
              ["Provider test fails", "POST /api/providers/{id}/test", "Read the real error, re-enter credential via provider settings; never paste keys in chat"],
              ["Diagnosis via Ollama fails", "Runtime status", "Terminal diagnose/assist needs a reachable model; otherwise it returns an honest failure"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Check runtime, models, and active model",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/runtime/status | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/models | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/settings | ConvertTo-Json -Depth 5",
          },
          {
            type: "callout",
            tone: "danger",
            title: "No fabricated fallback answers",
            text: "When inference fails, do not invent a model response or claim a hidden fallback succeeded. A clear error with next steps is the correct outcome.",
          },
          {
            type: "steps",
            items: [
              { title: "Start or verify Ollama", detail: "Use Dashboard Command Controls or your own process manager. Confirm via /api/runtime/status." },
              { title: "Confirm a model is installed", detail: "List models and set default_model to one that exists." },
              { title: "Retry with a short prompt", detail: "Long prompts on CPU-only hosts can take a long time. Use a small prompt to distinguish slow inference from a hard failure." },
              { title: "Stop or cancel cleanly", detail: "Use chat stop or terminal cancel to abort. Persisted partial output is marked honestly." },
            ],
          },
        ],
        knowledgeCheck: {
          question: "The backend health endpoint is ok but the Runtime badge says Disconnected. What does this mean?",
          options: [
            "The backend is down",
            "The backend is up but cannot reach Ollama at its configured URL",
            "The database is deleted",
            "Academy progress was lost",
          ],
          correctIndex: 1,
          explanation:
            "Runtime status specifically tracks Ollama connectivity. Backend health can be fine while the local model runtime is offline.",
        },
        exercise: {
          title: "Write a runtime incident note",
          scenario: "Ollama is reachable, a model is installed, but a chat request times out.",
          steps: [
            "Capture /api/runtime/status and /api/models output.",
            "Reproduce with a short prompt and note the exact error/timeout.",
            "Write confirmed facts, likely causes, and a safe next step.",
          ],
          successCriteria: [
            "You do not claim a model reply occurred if it timed out.",
            "Next step matches observed runtime state.",
          ],
        },
        relatedLessons: ["chat-ai-workspace/safe-ai-troubleshooting", "settings-academy/providers-and-vault"],
        tags: ["troubleshooting", "ollama", "runtime", "503"],
      },
      {
        id: "services-and-ui-issues",
        title: "Services, Integrations, and UI Issues",
        summary:
          "Troubleshoot ARTEX, VPN, missing tools, proxy/iframe problems, and frontend regressions with targeted checks.",
        estimatedMinutes: 7,
        objectives: [
          "Diagnose ARTEX disabled/unreachable/not-ready states.",
          "Report missing tool dependencies and unsupported registry entries accurately.",
          "Isolate frontend route/component errors using console, network, and build output.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Service-specific failures have specific evidence. Check the owning status endpoint first, then the UI layer that renders it. For the frontend, a route that renders a placeholder, throws a client exception, or fails to hydrate will show console errors or failed requests in the network panel; inspect those before changing backend code.",
          },
          {
            type: "table",
            headers: ["Problem", "Evidence to check", "Resolution path"],
            rows: [
              ["Academy page blank/plain", "frontend route source, browser console, network /api/academy/state", "Implement/repair route component and verify APIs; clear frontend build errors"],
              ["ARTEX iframe blank", "GET /api/artex/status, curl /artex-app redirect, iframe src origin", "Ensure service is reachable and proxy strips framing headers; do not proxy /_next via Next.js"],
              ["VPN stays OFF", "GET /api/vpn/status, WireGuard installation", "Install/configure WireGuard deliberately; otherwise report unavailable"],
              ["Tool reported not_installed", "POST /api/capabilities/tools/{id}/health", "Use operational alternative or install manually; never fake output"],
              ["Skill returns 409 skill_not_wired", "GET /api/capabilities/skills/{id}", "Pending skill; perform manual analysis or wait for wiring, do not retry as transient"],
              ["Settings save fails 422", "Response detail list", "Fix unknown keys or out-of-range values; batch is atomic"],
              ["OSINT create fails", "Request JSON, required fields, response detail", "Provide valid JSON fields; observations/evidence must be structured per API schema"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Check auxiliary services and proxy",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/artex/status | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/vpn/status | ConvertTo-Json -Depth 5\ncurl.exe -s -o NUL -w \"artex-app: %{http_code} -> %{redirect_url}`n\" http://127.0.0.1:8000/artex-app",
          },
          {
            type: "callout",
            tone: "info",
            title: "Fix the smallest responsible layer",
            text: "A proxy bug belongs in the proxy, a placeholder route belongs in the frontend route, and a missing binary belongs in the environment or documented limitation. Avoid broad rewrites when a targeted fix restores the contract.",
          },
          {
            type: "list",
            items: [
              "Reproduce the failure with exact steps and record console/network evidence.",
              "Check if the issue is data-specific, permission-related, or environmental.",
              "After fixing, re-run the relevant backend tests and browser checks for the affected route.",
              "Document remaining limitations instead of hiding them.",
            ],
          },
        ],
        knowledgeCheck: {
          question: "ARTEX status says reachable true and ready true, but the embedded iframe is blank. What should you check next?",
          options: [
            "Delete the ARTEX database immediately",
            "The proxy path/header handling and iframe src origin, plus browser network errors",
            "Turn off approvals",
            "Reinstall the entire OS",
          ],
          correctIndex: 1,
          explanation:
            "When the service itself is healthy, the next layer is the ELEVYN proxy/iframe integration: framing headers, redirects, asset origin, and console/network errors.",
        },
        exercise: {
          title: "Build a troubleshooting matrix",
          scenario: "Choose three symptoms: missing tool, pending skill 409, and ARTEX unreachable.",
          steps: [
            "For each, name the endpoint that provides evidence.",
            "Write the truthful user-facing message and the safe next step.",
            "State what you must not claim (for example, that the tool ran or ARTEX is ready).",
          ],
          successCriteria: [
            "Each symptom maps to a real endpoint and safe action.",
            "No fabricated status appears in the messages.",
          ],
        },
        relatedLessons: ["artex-academy/artex-capabilities-and-troubleshooting", "skills-academy/pending-skills-and-blockers"],
        tags: ["troubleshooting", "artex", "vpn", "frontend"],
      },
    ],
  },
  {
    id: "command-reference",
    order: 15,
    title: "Command Reference",
    description:
      "Copy-paste local API, capability, Academy, terminal, backup, and diagnostic commands with safe PowerShell syntax.",
    overview:
      "This module is the practical quick reference for operating elevyn.log from PowerShell on loopback. All commands target 127.0.0.1 only; adjust the base URL if your backend uses a different port such as the isolated QA port 8010.",
    difficulty: "beginner",
    category: "Operations",
    estimatedMinutes: 18,
    icon: "Terminal",
    accent: "amber",
    apiEndpoints: [
      "/api/health",
      "/api/capabilities/*",
      "/api/academy/*",
      "/api/terminal/*",
      "/api/backup",
    ],
    relatedModules: ["getting-started", "terminal-academy", "troubleshooting"],
    lessons: [
      {
        id: "platform-api-commands",
        title: "Platform Health, Settings, and Backup Commands",
        summary:
          "Run read-only platform checks, inspect settings, and create backups with PowerShell.",
        estimatedMinutes: 6,
        objectives: [
          "Use Invoke-RestMethod with loopback endpoints.",
          "Inspect health, runtime, diagnostics, settings, capabilities summary, and backups.",
          "Avoid leaking secrets in command output you paste elsewhere.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "These commands use PowerShell's Invoke-RestMethod. Set $base once to the loopback backend URL. Read-only GET requests are safe starting points; POST/PATCH calls change state and should be deliberate.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Set the loopback base URL and check health",
            code: "$base = 'http://127.0.0.1:8000'\nInvoke-RestMethod \"$base/api/health\" | ConvertTo-Json -Depth 4\nInvoke-RestMethod \"$base/api/runtime/status\" | ConvertTo-Json -Depth 5\nInvoke-RestMethod \"$base/api/diagnostics\" | ConvertTo-Json -Depth 6",
          },
          {
            type: "code",
            language: "powershell",
            label: "Read settings and capability summary",
            code: "Invoke-RestMethod \"$base/api/settings\" | ConvertTo-Json -Depth 5\nInvoke-RestMethod \"$base/api/capabilities/summary\" | ConvertTo-Json -Depth 8",
          },
          {
            type: "code",
            language: "powershell",
            label: "Create and list database backups",
            code: "Invoke-RestMethod -Method Post \"$base/api/backup\" | ConvertTo-Json -Depth 5\nInvoke-RestMethod \"$base/api/backup\" | ConvertTo-Json -Depth 5",
          },
          {
            type: "callout",
            tone: "warning",
            title: "State-changing requests",
            text: "PATCH /api/settings, POST /api/backup/restore, POST /api/vpn/toggle, and terminal approvals change state. Review payloads before running them and do not paste secret-bearing outputs into reports.",
          },
        ],
        knowledgeCheck: {
          question: "Which command safely checks that the backend is responding without changing state?",
          options: [
            "POST /api/backup/restore",
            "GET /api/health",
            "DELETE /api/terminal/sessions/{id}",
            "PATCH /api/settings",
          ],
          correctIndex: 1,
          explanation:
            "GET /api/health is a read-only health check and does not mutate state.",
        },
        exercise: {
          title: "Run a read-only platform check",
          scenario: "Collect baseline status for a handover note.",
          steps: [
            "Run the health, runtime, and diagnostics commands.",
            "Run capability summary and note tool/skill counts.",
            "Record only non-sensitive summary fields.",
          ],
          successCriteria: [
            "All commands target 127.0.0.1.",
            "Your notes match actual responses.",
          ],
        },
        relatedLessons: ["command-reference/capability-academy-commands", "command-reference/workflow-diagnostics-commands"],
        tags: ["commands", "powershell", "health", "backup"],
      },
      {
        id: "capability-academy-commands",
        title: "Capability and Academy Commands",
        summary:
          "Query tools, skills, agents, ARTEX, and Academy state; update progress, bookmarks, and tours from the API.",
        estimatedMinutes: 6,
        objectives: [
          "Query capability endpoints and inspect statuses.",
          "Manage Academy lesson progress and bookmarks through /api/academy.",
          "Verify persistence through /api/academy/state.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Academy stores all learner state in SQLite through /api/academy. You can inspect or update it with the same endpoints the UI uses. Progress updates require a module id, lesson id, and completion flag. Bookmarks and recently viewed modules are idempotent PUT requests.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Tools, skills, and agents",
            code: "$tools = (Invoke-RestMethod \"$base/api/capabilities/tools\").tools\n$tools | Group-Object health_status | Select-Object Name, Count\n$skills = (Invoke-RestMethod \"$base/api/capabilities/skills\").skills\n$skills | Where-Object { $_.operational } | Select-Object id, name\nInvoke-RestMethod \"$base/api/capabilities/agents\" | ConvertTo-Json -Depth 6",
          },
          {
            type: "code",
            language: "powershell",
            label: "Academy state, progress, bookmark, and tour",
            code: "Invoke-RestMethod \"$base/api/academy/state\" | ConvertTo-Json -Depth 8\n\n$body = @{ lesson_id = 'tools-overview'; completed = $true; time_spent_seconds = 60 } | ConvertTo-Json\nInvoke-RestMethod -Method Put \"$base/api/academy/progress/tools-academy\" -ContentType 'application/json' -Body $body | ConvertTo-Json -Depth 6\n\nInvoke-RestMethod -Method Put \"$base/api/academy/bookmarks/tools-academy\" | ConvertTo-Json -Depth 4\nInvoke-RestMethod -Method Put \"$base/api/academy/recently-viewed/tools-academy\" | ConvertTo-Json -Depth 4\n\nInvoke-RestMethod -Method Post \"$base/api/academy/tours/dashboard-onboarding/start\" -ContentType 'application/json' -Body '{\"total_steps\":4}' | ConvertTo-Json -Depth 5",
          },
          {
            type: "code",
            language: "powershell",
            label: "ARTEX status and capabilities",
            code: "Invoke-RestMethod \"$base/api/artex/status\" | ConvertTo-Json -Depth 6\n(Invoke-RestMethod \"$base/api/artex/capabilities\").classification_counts | ConvertTo-Json -Depth 4",
          },
          {
            type: "callout",
            tone: "info",
            title: "Academy API validation",
            text: "Unknown module ids return 404 academy_module_not_found; malformed lesson ids return 422 invalid_lesson_id; invalid tour steps return 422 invalid_tour_step. Use lowercase kebab-case ids.",
          },
        ],
        knowledgeCheck: {
          question: "Which request marks the lesson tools-overview in module tools-academy as completed?",
          options: [
            "GET /api/academy/progress/tools-academy",
            "PUT /api/academy/progress/tools-academy with JSON {lesson_id: 'tools-overview', completed: true}",
            "POST /api/academy/bookmarks/tools-academy",
            "DELETE /api/academy/tours/dashboard-onboarding",
          ],
          correctIndex: 1,
          explanation:
            "Progress is updated with PUT /api/academy/progress/{module_id} and a body containing lesson_id, completed, and optional time_spent_seconds.",
        },
        exercise: {
          title: "Persist and verify a bookmark",
          scenario: "Use the API to verify Academy persistence end-to-end.",
          steps: [
            "PUT a bookmark for tools-academy.",
            "GET /api/academy/state and confirm tools-academy appears in bookmarks.",
            "DELETE the bookmark and confirm it is removed from state.",
          ],
          successCriteria: [
            "State reflects each change immediately.",
            "You clean up test state you created.",
          ],
        },
        relatedLessons: ["command-reference/platform-api-commands", "command-reference/workflow-diagnostics-commands"],
        tags: ["commands", "academy", "capabilities", "artex"],
      },
      {
        id: "workflow-diagnostics-commands",
        title: "Terminal, OSINT, and Diagnostic Commands",
        summary:
          "Use terminal info/audit, OSINT list endpoints, and proxy checks to diagnose workflows from PowerShell.",
        estimatedMinutes: 6,
        objectives: [
          "Inspect terminal capabilities, workspace, approvals, and audit logs.",
          "Check OSINT investigation/observation/evidence endpoints.",
          "Verify ARTEX proxy redirects and docs redirects with curl.exe.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Use curl.exe for HTTP status/redirect checks when you need raw headers or redirect behavior, and Invoke-RestMethod for JSON bodies. Never claim a service is broken from a single status code without reading the response body.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Terminal and approval diagnostics",
            code: "Invoke-RestMethod \"$base/api/terminal/info\" | ConvertTo-Json -Depth 6\nInvoke-RestMethod \"$base/api/terminal/workspace\" | ConvertTo-Json -Depth 5\nInvoke-RestMethod \"$base/api/terminal/approvals\" | ConvertTo-Json -Depth 6\nInvoke-RestMethod \"$base/api/terminal/audit\" | ConvertTo-Json -Depth 5",
          },
          {
            type: "code",
            language: "powershell",
            label: "OSINT and model inventories",
            code: "Invoke-RestMethod \"$base/api/osint/investigations\" | ConvertTo-Json -Depth 6\nInvoke-RestMethod \"$base/api/osint/observations\" | ConvertTo-Json -Depth 5\nInvoke-RestMethod \"$base/api/osint/evidence\" | ConvertTo-Json -Depth 5\nInvoke-RestMethod \"$base/api/models\" | ConvertTo-Json -Depth 5",
          },
          {
            type: "code",
            language: "powershell",
            label: "Docs and ARTEX proxy redirects",
            code: "curl.exe -s -o NUL -w \"docs: %{http_code} -> %{redirect_url}`n\" \"$base/docs\"\ncurl.exe -s -o NUL -w \"openapi: %{http_code} -> %{redirect_url}`n\" \"$base/openapi.json\"\ncurl.exe -s -o NUL -w \"artex-app: %{http_code} -> %{redirect_url}`n\" \"$base/artex-app\"",
          },
          {
            type: "callout",
            tone: "danger",
            title: "Terminal commands still need approval",
            text: "These reference commands inspect API metadata. They do not bypass the terminal approval gateway. To execute actual terminal commands in a session, create an approval request and have a human approve it.",
          },
        ],
        knowledgeCheck: {
          question: "Which tool is best for checking the raw HTTP redirect status of /artex-app from PowerShell?",
          options: [
            "Get-Process",
            "curl.exe with -s -o NUL -w to print status and redirect_url",
            "Remove-Item",
            "Invoke-RestMethod alone without inspecting response",
          ],
          correctIndex: 1,
          explanation:
            "curl.exe exposes status codes and redirect URLs cleanly without following redirects unless -L is supplied.",
        },
        exercise: {
          title: "Verify redirects and service metadata",
          scenario: "Confirm docs and ARTEX proxy redirects on your loopback backend.",
          steps: [
            "Run the curl.exe checks for /docs, /openapi.json, and /artex-app.",
            "Record exact codes and redirect targets.",
            "Inspect terminal info without creating a session.",
          ],
          successCriteria: [
            "You record actual observed codes.",
            "No state-changing requests are made.",
          ],
        },
        relatedLessons: ["terminal-academy/terminal-sessions-and-shells", "troubleshooting/services-and-ui-issues"],
        tags: ["commands", "terminal", "osint", "redirects"],
      },
    ],
  },
];
