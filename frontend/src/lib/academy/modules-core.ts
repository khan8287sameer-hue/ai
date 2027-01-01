import type { AcademyModule } from "./types";

export const CORE_MODULES: AcademyModule[] = [
  {
    id: "getting-started",
    order: 1,
    title: "Getting Started",
    description:
      "Orientation for elevyn.log: verify the local runtime, understand the workspace shell, and complete your first safe workflow.",
    overview:
      "Start here if you are new to elevyn.log. These lessons explain the local-first architecture, how the shared sidebar and header work, and a safe first workflow that relies only on real local endpoints.",
    difficulty: "beginner",
    category: "Foundations",
    estimatedMinutes: 18,
    icon: "Rocket",
    accent: "green",
    apiEndpoints: ["/api/health", "/api/runtime/status", "/api/diagnostics"],
    relatedModules: ["dashboard-guide", "chat-ai-workspace", "settings-academy"],
    lessons: [
      {
        id: "welcome-to-elevyn",
        title: "Welcome to elevyn.log",
        summary:
          "Learn what elevyn.log is, where data lives, and the principles that keep every workspace honest.",
        estimatedMinutes: 6,
        objectives: [
          "Explain the local-first architecture in one sentence.",
          "Identify the frontend, backend, and SQLite database roles.",
          "Recognise the no-fabrication and approval-first principles.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "elevyn.log is a local-first AI command centre. The Next.js frontend on http://localhost:3000 talks to a FastAPI backend on loopback http://127.0.0.1:8000, which stores state in a local SQLite database (data/elevyn.db by default). Nothing in this Academy requires a cloud account.",
          },
          {
            type: "facts",
            items: [
              { label: "Frontend", value: "Next.js app shell on localhost:3000" },
              { label: "Backend", value: "FastAPI on 127.0.0.1:8000, loopback only" },
              { label: "Database", value: "SQLite with versioned schema migrations" },
              { label: "Runtime", value: "Local Ollama plus optional configured providers" },
              { label: "Academy state", value: "Persisted in SQLite via /api/academy/*" },
            ],
          },
          {
            type: "heading",
            text: "Three principles you will see everywhere",
          },
          {
            type: "list",
            items: [
              "Truthful status: a tool that is not installed stays not_installed; a pending skill is never shown as executable; missing telemetry is shown as unavailable.",
              "Local evidence first: findings, observations, and audit records are stored with provenance you can inspect.",
              "Human approval for risky actions: approval-gated tools, AI terminal proposals, and active security actions wait for an explicit decision.",
            ],
          },
          {
            type: "diagram",
            title: "Request path",
            nodes: ["Browser UI (localhost:3000)", "FastAPI (/api/* on 127.0.0.1:8000)", "SQLite database", "Response rendered in the shell"],
            note: "The browser never runs shell commands directly. Terminal sessions and tool execution are mediated by the backend.",
          },
          {
            type: "callout",
            tone: "info",
            title: "Academy progress is real backend state",
            text: "Your lesson completion, bookmarks, recently viewed modules, welcome dismissal, and guided tour position are saved through /api/academy and survive a page reload or backend restart.",
          },
        ],
        knowledgeCheck: {
          question: "Where does elevyn.log persist Academy progress by default?",
          options: [
            "Only in browser localStorage",
            "In the local SQLite database through backend /api/academy endpoints",
            "In a hosted cloud database",
            "Inside the Ollama model files",
          ],
          correctIndex: 1,
          explanation:
            "Academy state is stored in SQLite tables created by schema migration v24 and accessed through the backend Academy API.",
        },
        exercise: {
          title: "Confirm your local environment",
          scenario: "You have just opened elevyn.log and want to confirm the core services before exploring.",
          steps: [
            "Open the Diagnostics page from the System group in the sidebar.",
            "Run the real checks and note the backend and database status.",
            "Open the Academy page and confirm the Getting Started module is visible.",
          ],
          successCriteria: [
            "Diagnostics shows the backend as running with no fabricated checks.",
            "The Academy dashboard renders inside the standard app shell.",
          ],
        },
        relatedLessons: ["getting-started/workspace-navigation", "dashboard-guide/dashboard-overview"],
        tags: ["orientation", "local-first", "architecture"],
      },
      {
        id: "workspace-navigation",
        title: "Navigating the Workspace",
        summary:
          "Understand the shared sidebar, header, grouped navigation, and how Academy routes fit into the shell.",
        estimatedMinutes: 6,
        objectives: [
          "Locate major workspaces by sidebar group.",
          "Explain the difference between the header runtime badge and page content.",
          "Navigate between the Academy dashboard, module overview, and lesson pages.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The application shell has three persistent regions: the left sidebar for navigation, the top header for section context and runtime connection status, and the scrollable main area. Academy pages use the same shell, so moving between a lesson and the Tools page never loses orientation.",
          },
          {
            type: "table",
            headers: ["Sidebar group", "Workspaces"],
            rows: [
              ["Workspace", "Dashboard, Intelligence, AI Workspace, Projects, Code Editor, Terminal, Git"],
              ["AI & Automation", "Agents, Agent Runs, Learning Lab, Models, AI Providers, Knowledge Base, Memory, Tools, Skills"],
              ["Security", "Cybersecurity, Security Center, Code Audit, OSINT, ARTEX, Integrations"],
              ["System", "Activity Logs, VPN, Diagnostics, Settings, Academy"],
            ],
          },
          {
            type: "heading",
            text: "Academy navigation model",
          },
          {
            type: "steps",
            items: [
              {
                title: "1. Academy dashboard",
                detail: "The /academy route shows search, learning paths, progress, bookmarks, recently viewed modules, and the module grid.",
              },
              {
                title: "2. Module overview",
                detail: "The /academy/[moduleId] route shows the module description, difficulty, estimated time, lesson list, and your progress in that module.",
              },
              {
                title: "3. Lesson page",
                detail: "The /academy/[moduleId]/[lessonId] route renders objectives, structured explanations, code blocks, checks, exercises, related lessons, and previous/next navigation.",
              },
            ],
          },
          {
            type: "callout",
            tone: "info",
            title: "Header connection badge",
            text: "The Runtime badge reflects the Ollama connection reported by /api/runtime/status. It is not an Academy progress indicator. A red badge means Ollama is not reachable, while local Academy content and SQLite-backed study state can still work.",
          },
        ],
        knowledgeCheck: {
          question: "Which route shows the lesson list and progress for one Academy module?",
          options: [
            "/academy",
            "/academy/[moduleId]",
            "/academy/[moduleId]/[lessonId]",
            "/diagnostics",
          ],
          correctIndex: 1,
          explanation:
            "The module overview route lists lessons and displays module-level progress. Individual lessons live one segment deeper.",
        },
        exercise: {
          title: "Traverse three Academy levels",
          scenario: "Practise moving through the Academy hierarchy without using the browser back button.",
          steps: [
            "Open Academy from the System group in the sidebar.",
            "Select Getting Started, then open the lesson Navigating the Workspace.",
            "Use the breadcrumb or Back to module link to return to the module overview, then return to the Academy dashboard.",
          ],
          successCriteria: [
            "The sidebar keeps Academy highlighted on all Academy routes.",
            "Each level clearly identifies where you are.",
          ],
        },
        relatedLessons: ["getting-started/welcome-to-elevyn", "dashboard-guide/dashboard-overview"],
        tags: ["navigation", "sidebar", "shell"],
      },
      {
        id: "first-safe-workflow",
        title: "Your First Safe Workflow",
        summary:
          "Verify services, open a chat, inspect the capability registry, and use approval-aware actions without side effects.",
        estimatedMinutes: 6,
        objectives: [
          "Run read-only verification calls against local endpoints.",
          "Open a chat safely without assuming a model is available.",
          "Explain how approval gating protects risky operations.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "A reliable first session starts with read-only checks. Use the health, runtime, and capabilities endpoints to see what this machine can actually do before triggering anything that writes data or runs a command.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Verify backend health (PowerShell)",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/health | ConvertTo-Json -Depth 5",
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect runtime connection and capability summary",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/runtime/status | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/capabilities/summary | ConvertTo-Json -Depth 8",
          },
          {
            type: "example",
            title: "Example health response shape",
            input: "GET http://127.0.0.1:8000/api/health",
            output: '{\n  "status": "ok",\n  "version": "0.1.0",\n  "environment": "development"\n}',
            note: "Exact fields come from the running backend; read them from the response rather than assuming.",
          },
          {
            type: "steps",
            items: [
              {
                title: "Open AI Workspace",
                detail: "If /api/runtime/status reports Ollama offline, start Ollama from the Dashboard Command Controls or configure a provider on AI Providers. Do not expect a model reply while the runtime is offline.",
              },
              {
                title: "Check Tools and Skills",
                detail: "Visit Tools and Skills to see live registry health. Many security tools are intentionally not installed on a default workstation.",
              },
              {
                title: "Use approvals for risky work",
                detail: "When a tool requires approval, the backend returns a pending approval outcome instead of silently running it. Review the command in the approval queue first.",
              },
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "No automatic installation",
            text: "elevyn.log reports missing binaries and dependencies honestly and never auto-installs external tools. Install software yourself only if you understand the licence and security impact.",
          },
        ],
        knowledgeCheck: {
          question: "What should you do when /api/runtime/status reports Ollama offline but /api/health is ok?",
          options: [
            "Assume chat will still work with an invented model output",
            "Start Ollama from Command Controls or check local model/provider configuration",
            "Delete the database",
            "Ignore the runtime badge because it is decorative",
          ],
          correctIndex: 1,
          explanation:
            "The backend can be healthy while the Ollama runtime is offline. Start Ollama or configure a reachable provider before expecting chat inference.",
        },
        exercise: {
          title: "Read-only local check",
          scenario: "Prepare a machine for a demo without changing any stored data.",
          steps: [
            "Call /api/health and /api/runtime/status.",
            "Call /api/capabilities/summary and record the tool totals.",
            "Open Tools and compare the displayed counts with the API summary.",
          ],
          successCriteria: [
            "All calls target 127.0.0.1 only.",
            "The UI counts match the live capability registry summary.",
          ],
        },
        relatedLessons: ["tools-academy/tools-overview", "chat-ai-workspace/chat-basics"],
        tags: ["health", "runtime", "approval", "safe-start"],
      },
    ],
  },
  {
    id: "dashboard-guide",
    order: 2,
    title: "Dashboard Guide",
    description:
      "Read the Command Centre accurately: hero telemetry, pulse history, command palette, approvals, and guided onboarding.",
    overview:
      "The Dashboard is the operational home page, not a marketing screen. Every panel maps to a local endpoint or explicitly labels data as preview or unavailable. This guide helps you read those signals without overclaiming.",
    difficulty: "beginner",
    category: "Foundations",
    estimatedMinutes: 18,
    icon: "LayoutDashboard",
    accent: "cyan",
    apiEndpoints: [
      "/api/system/pulse",
      "/api/system/telemetry",
      "/api/visualizations/overview",
      "/api/runtime/status",
    ],
    relatedModules: ["getting-started", "intelligence-centre", "troubleshooting"],
    lessons: [
      {
        id: "dashboard-overview",
        title: "Dashboard Overview",
        summary:
          "Map each Dashboard region to the local data source behind it and learn what each status means.",
        estimatedMinutes: 6,
        objectives: [
          "Identify the hero, globe, pulse, activity, agent, metrics, control, VPN, and terminal panels.",
          "Distinguish live local telemetry from unavailable or preview data.",
          "Read the hero KPI deck without treating it as a fabricated analytics feed.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Dashboard opens on the Command Centre. The hero summarises live system status, active model, uptime, and database counts. Below it, panels surface telemetry history, workspace activity, agent configuration, model/provider state, approvals, and workspace shortcuts.",
          },
          {
            type: "table",
            headers: ["Region", "What it shows", "Source"],
            rows: [
              ["Command hero", "Host status, runtime connection, active model, persisted record counts", "/api/system/pulse, /api/visualizations/overview, /api/runtime/status"],
              ["Globe panel", "Workspace network topology visual", "/api/visualizations/topology (live or labelled preview)"],
              ["System pulse", "CPU, memory, disk, GPU history since backend start", "/api/system/pulse"],
              ["Activity panel", "Recent workspace events and conversations", "/api/visualizations/overview"],
              ["Agent network", "Configured agents and tool execution activity", "/api/agents, /api/tools, /api/tools/executions"],
              ["Metrics deck", "Windowed activity summaries", "/api/visualizations/overview"],
              ["Command controls", "Refresh, pause polling, notifications, approval queue", "/api/terminal/approvals, /api/system/ollama/*"],
            ],
          },
          {
            type: "callout",
            tone: "info",
            title: "Preview is labelled",
            text: "When a visualization has no live data it must show an explicit preview or unavailable state. If you see a dashed value or an unavailable note, do not treat it as a measurement.",
          },
          {
            type: "facts",
            items: [
              { label: "Pause", value: "Stops Dashboard polling while paused" },
              { label: "Refresh", value: "Re-fetches telemetry, workspace overview, and approvals" },
              { label: "Ctrl+K", value: "Opens the command palette for navigation and actions" },
              { label: "Approvals", value: "Pending AI terminal proposals awaiting a human decision" },
            ],
          },
        ],
        knowledgeCheck: {
          question: "Which endpoint supplies host CPU, memory, disk and GPU telemetry?",
          options: ["/api/agents", "/api/system/pulse", "/api/artex/status", "/api/settings"],
          correctIndex: 1,
          explanation:
            "The System Pulse panel polls /api/system/pulse, which returns history since the backend started along with the latest telemetry snapshot.",
        },
        exercise: {
          title: "Read the Command Centre",
          scenario: "A teammate asks whether the machine is healthy and Ollama is connected.",
          steps: [
            "Open the Dashboard and inspect the hero status strip.",
            "Read the Runtime badge and the provider/model chip.",
            "Open System Pulse and check CPU, memory, and disk values.",
          ],
          successCriteria: [
            "You can state backend health and Ollama connection separately.",
            "You can name the endpoint behind each signal.",
          ],
        },
        relatedLessons: ["dashboard-guide/telemetry-and-pulse", "getting-started/first-safe-workflow"],
        tags: ["dashboard", "telemetry", "overview"],
      },
      {
        id: "telemetry-and-pulse",
        title: "Telemetry, Pulse, and Polling",
        summary:
          "Understand windowed pulse history, live refresh behavior, pause semantics, and truthful unavailable states.",
        estimatedMinutes: 6,
        objectives: [
          "Explain what /api/system/pulse returns and its window parameter.",
          "Describe how pause and visibility changes affect polling.",
          "Interpret unavailable GPU or database warnings honestly.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Dashboard polls bounded endpoints on a schedule while the tab is visible. System pulse stores samples collected since the backend process started, so the history length resets on restart. That is a real property of the data source, not an error.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Read a 720-second pulse window",
            code: "Invoke-RestMethod 'http://127.0.0.1:8000/api/system/pulse?window_seconds=720' | ConvertTo-Json -Depth 6",
          },
          {
            type: "steps",
            items: [
              {
                title: "Pause polling",
                detail: "Pause stops periodic polling and animation loops. Manual refresh remains available when you need a fresh snapshot.",
              },
              {
                title: "Hidden tab",
                detail: "When the document is hidden, scheduled refresh is skipped. Returning to the tab triggers a catch-up refresh if the last workspace fetch is stale.",
              },
              {
                title: "Warnings are actionable",
                detail: "Notifications surface telemetry failures, database missing warnings, Ollama offline, missing active model, unsupported GPU counters, and pending approvals.",
              },
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "Unsupported GPU counters",
            text: "On hosts without PDH GPU Engine counters, GPU utilization is reported as unsupported/N/A rather than guessed. This is expected truthfulness.",
          },
        ],
        knowledgeCheck: {
          question: "Why does System Pulse history reset after a backend restart?",
          options: [
            "The database deletes all telemetry deliberately",
            "Pulse samples are kept in memory since the backend process started",
            "The frontend clears localStorage",
            "Ollama resets the clock",
          ],
          correctIndex: 1,
          explanation:
            "The pulse endpoint returns live resource history collected since backend startup, while persisted records continue to live in SQLite.",
        },
        exercise: {
          title: "Pause and refresh",
          scenario: "You need a stable screenshot of system metrics for a report.",
          steps: [
            "Open the Dashboard and wait for telemetry to load.",
            "Press Pause and confirm the status strip indicates paused behavior.",
            "Press Refresh manually and verify the timestamp updates.",
          ],
          successCriteria: [
            "No fabricated values appear when a read fails.",
            "Manual refresh still works while polling is paused.",
          ],
        },
        relatedLessons: ["dashboard-guide/command-controls-and-tours", "troubleshooting/ollama-slow-503"],
        tags: ["telemetry", "pulse", "polling"],
      },
      {
        id: "command-controls-and-tours",
        title: "Command Controls, Onboarding, and Tours",
        summary:
          "Use the palette, approval queue, welcome popup, and guided tours that highlight real interface elements.",
        estimatedMinutes: 6,
        objectives: [
          "Open the command palette and navigate the workspace by keyboard.",
          "Explain the first-launch welcome popup and how dismissal is persisted.",
          "Start, restart, or skip a guided tour and understand missing-target handling.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Dashboard exposes a small set of global controls: Ctrl+K opens the command palette, the bell opens notifications, the shield opens approvals, and the welcome popup introduces Academy on first launch. An always-available tour trigger lets returning users reopen the tour.",
          },
          {
            type: "steps",
            items: [
              {
                title: "WELCOME TO ELEVYN.LOG popup",
                detail: "On a fresh database the Dashboard shows the welcome dialog with Start Guided Tour, Explore Academy, and Maybe Later. Choosing any option records dismissal through /api/academy/onboarding/dismiss so returning users are not interrupted again.",
              },
              {
                title: "Start Guided Tour",
                detail: "Closes the popup and starts a dashboard tour that highlights actual elements such as the command hero, search trigger, terminal shortcut, and Academy sidebar entry.",
              },
              {
                title: "Explore Academy",
                detail: "Records dismissal with reason explore_academy and navigates to /academy.",
              },
              {
                title: "Reopen later",
                detail: "Use the Welcome & tour control on the Dashboard or Start Academy Tour on the Academy dashboard. Reopening never requires clearing backend state.",
              },
            ],
          },
          {
            type: "callout",
            tone: "info",
            title: "Tours only highlight elements that exist",
            text: "Each tour step names a real data-testid target. If a target is missing on the current screen, the tour safely skips it instead of drawing a fake highlight. Next, previous, skip, and restart persist tour state.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Inspect persisted onboarding and tour state",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/academy/onboarding | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/academy/tours | ConvertTo-Json -Depth 5",
          },
        ],
        knowledgeCheck: {
          question: "What happens after you click Maybe Later on the welcome popup?",
          options: [
            "The popup dismissal is persisted in the backend and it does not auto-open on later visits",
            "The database is reset",
            "Academy is permanently deleted",
            "The popup appears on every page load",
          ],
          correctIndex: 0,
          explanation:
            "Dismissal is persisted via POST /api/academy/onboarding/dismiss. Returning users can still reopen the welcome popup or tour manually.",
        },
        exercise: {
          title: "Persist and reopen onboarding",
          scenario: "Confirm the welcome popup respects returning users.",
          steps: [
            "On a fresh QA database, open the Dashboard and confirm WELCOME TO ELEVYN.LOG appears.",
            "Click Maybe Later and reload the page; confirm the popup stays closed.",
            "Use the Welcome & tour trigger to reopen it, then choose Start Guided Tour and step through one highlight.",
          ],
          successCriteria: [
            "Dismissal persists across reload.",
            "Tour highlights align with visible DOM elements.",
          ],
        },
        relatedLessons: ["getting-started/workspace-navigation", "settings-academy/settings-and-validation"],
        tags: ["onboarding", "guided-tour", "command-palette", "approvals"],
      },
    ],
  },
  {
    id: "intelligence-centre",
    order: 3,
    title: "Intelligence Centre",
    description:
      "Read the visualization workspace honestly: neural matrix, topology, threat globe, analytics, and security posture.",
    overview:
      "The Intelligence Centre combines live local data with clearly marked preview states. Learn which panels are backed by real endpoints and how unavailable feeds are represented.",
    difficulty: "intermediate",
    category: "Foundations",
    estimatedMinutes: 18,
    icon: "Radar",
    accent: "cyan",
    apiEndpoints: [
      "/api/visualizations/overview",
      "/api/visualizations/topology",
      "/api/visualizations/threats",
      "/api/visualizations/ai-graph",
    ],
    relatedModules: ["dashboard-guide", "osint-academy", "security-integrations"],
    lessons: [
      {
        id: "intelligence-overview",
        title: "Intelligence Overview",
        summary:
          "Understand the Intelligence Centre layout and the contract between live data, previews, and unavailable sources.",
        estimatedMinutes: 6,
        objectives: [
          "List the five main Intelligence Centre sections.",
          "Explain how the UI labels preview and unavailable data.",
          "Identify the overview endpoint and its window parameter.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Intelligence page orchestrates visualization panels on top of read-only summaries of real local state. It does not invent threat feeds or network nodes. When a source is not connected, the response marks it unavailable and the corresponding panel presents a labelled preview or empty state.",
          },
          {
            type: "list",
            ordered: true,
            items: [
              "AI Neural Orchestration Matrix - local agent and runtime relationships.",
              "Workspace Network Topology - live workspace view or labelled synthetic preview.",
              "Global Threat Globe - live threat records when verified feeds exist, otherwise preview.",
              "Spectral Analytics Suite - windowed local analytics.",
              "Security Posture and Integrity - local security checks and database state.",
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Read the visualization overview",
            code: "Invoke-RestMethod 'http://127.0.0.1:8000/api/visualizations/overview?window=24h' | ConvertTo-Json -Depth 8",
          },
          {
            type: "callout",
            tone: "info",
            title: "not_available is meaningful",
            text: "The overview payload includes a not_available list and preview/truthful flags. Use them to explain what is missing instead of assuming an empty visualization is a live zero.",
          },
        ],
        knowledgeCheck: {
          question: "What should you check before treating an Intelligence visual as live data?",
          options: [
            "The color of the sidebar",
            "The response flags and not_available markers from the visualization API",
            "The browser zoom level",
            "The number of CSS animations",
          ],
          correctIndex: 1,
          explanation:
            "The visualization endpoints include preview and availability flags so the UI can distinguish live measurements from previews.",
        },
        exercise: {
          title: "Audit one visualization source",
          scenario: "You are asked whether the threat globe is showing real data.",
          steps: [
            "Call /api/visualizations/threats and inspect the response.",
            "Open the Intelligence Centre and compare panel labels with the payload.",
            "Record which sources are live, preview, or unavailable.",
          ],
          successCriteria: [
            "Your explanation cites the API response, not assumptions.",
            "Preview or unavailable panels are not described as live.",
          ],
        },
        relatedLessons: ["intelligence-centre/topology-and-neural-matrix"],
        tags: ["visualization", "truthfulness", "overview"],
      },
      {
        id: "topology-and-neural-matrix",
        title: "Topology and Neural Matrix",
        summary:
          "Explore workspace topology, agent relationships, and why preview mode never changes the neural matrix.",
        estimatedMinutes: 6,
        objectives: [
          "Distinguish workspace topology from the AI neural matrix.",
          "Explain how live and preview topology modes are selected.",
          "Read agent/model graph data without implying execution.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The topology panel maps local workspace relationships such as projects, conversations, and runtime state. The neural matrix shows agent and model orchestration links from configured records. Neither panel executes an agent just by rendering it.",
          },
          {
            type: "table",
            headers: ["Panel", "Endpoint", "Data meaning"],
            rows: [
              ["Workspace topology", "/api/visualizations/topology", "Local topology summary; labelled synthetic preview when live topology is insufficient"],
              ["AI neural matrix", "/api/visualizations/ai-graph", "Agent, model, and workflow graph derived from local records"],
              ["Overview runtime block", "/api/visualizations/overview", "Ollama connection, active model, installed models"],
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "Configuration is not execution",
            text: "An agent node appearing in the matrix means an agent record exists. It does not mean the agent ran a task. Check Agent Runs and execution records for actual activity.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Fetch topology and AI graph",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/visualizations/topology | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/visualizations/ai-graph | ConvertTo-Json -Depth 6",
          },
        ],
        knowledgeCheck: {
          question: "Does an agent node in the neural matrix prove the agent executed a task?",
          options: [
            "Yes, rendering the node executes the agent",
            "No, it reflects configured local records; check runs and activity for execution evidence",
            "Only if the node is green",
            "Only when the threat globe is live",
          ],
          correctIndex: 1,
          explanation:
            "Visualizations summarise local records. Actual execution evidence lives in execution, job, and activity records.",
        },
        exercise: {
          title: "Compare configuration and activity",
          scenario: "A stakeholder asks which agents are actively working.",
          steps: [
            "Inspect the AI graph endpoint and count agent nodes.",
            "Open Agent Runs and Activity Logs to check real executions.",
            "Explain the difference between configured agents and executed jobs.",
          ],
          successCriteria: [
            "You do not claim agents are running without execution records.",
          ],
        },
        relatedLessons: ["agents-academy/agent-roles", "agents-academy/orchestration-workflows"],
        tags: ["topology", "neural-matrix", "agents"],
      },
      {
        id: "threats-analytics-and-posture",
        title: "Threats, Analytics, and Security Posture",
        summary:
          "Interpret threat feeds, analytics windows, and security posture without overstating coverage.",
        estimatedMinutes: 6,
        objectives: [
          "Query threat, analytics, and security posture data with explicit windows.",
          "Explain what an unconnected intelligence source means.",
          "Connect findings from OSINT and Security Center to the overview.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The threat globe only becomes a live feed when verified threat records exist in the local database or connected sources. Otherwise it stays in a truthful preview state. Spectral analytics are computed from local persisted state over the selected window. Security posture reflects local database, runtime, and security checks.",
          },
          {
            type: "code",
            language: "powershell",
            label: "Query threat and overview windows",
            code: "Invoke-RestMethod 'http://127.0.0.1:8000/api/visualizations/threats?window=7d' | ConvertTo-Json -Depth 6\nInvoke-RestMethod 'http://127.0.0.1:8000/api/visualizations/overview?window=7d' | ConvertTo-Json -Depth 6",
          },
          {
            type: "list",
            items: [
              "Window selectors change the query range for analytics and event counts.",
              "Unconnected sources appear in overview.not_available and notifications, not as fake threat dots.",
              "Security findings created in Cybersecurity, OSINT, or Code Audit can contribute real local records to posture views.",
            ],
          },
          {
            type: "callout",
            tone: "danger",
            title: "Never present preview as incident data",
            text: "In reports and handovers, always state whether a visualization is live or preview. Fabricating an incident from decorative preview data breaks trust and evidence integrity.",
          },
        ],
        knowledgeCheck: {
          question: "When is the Global Threat Globe considered live?",
          options: [
            "Whenever the page loads",
            "Only when verified local or connected threat records are available",
            "When the browser clock reaches midnight",
            "Whenever ARTEX is enabled",
          ],
          correctIndex: 1,
          explanation:
            "The globe renders live threat records when available; otherwise it remains an explicitly labelled preview or empty state.",
        },
        exercise: {
          title: "Explain a preview state",
          scenario: "The threat globe says preview mode. Write a one-paragraph status note.",
          steps: [
            "Fetch /api/visualizations/overview and inspect not_available.",
            "Open the Intelligence Centre and note the panel label.",
            "Write a status note that distinguishes observed local facts from unavailable sources.",
          ],
          successCriteria: [
            "The note includes the endpoint evidence and avoids invented threat claims.",
          ],
        },
        relatedLessons: ["osint-academy/osint-foundations", "security-integrations/security-centre"],
        tags: ["threats", "analytics", "posture", "preview"],
      },
    ],
  },
  {
    id: "chat-ai-workspace",
    order: 4,
    title: "Chat and AI Workspace",
    description:
      "Work with local conversations, streaming responses, project context, memory, RAG, and safe model selection.",
    overview:
      "The AI Workspace is where local models answer questions and produce drafts. Learn how conversations are persisted, how project context is attached, and how to handle runtime failures honestly.",
    difficulty: "beginner",
    category: "Foundations",
    estimatedMinutes: 18,
    icon: "MessageCircle",
    accent: "green",
    apiEndpoints: [
      "/api/conversations",
      "/api/conversations/{id}/messages/stream",
      "/api/chat",
      "/api/chat/stop",
      "/api/rag/search",
    ],
    relatedModules: ["projects-git", "settings-academy", "troubleshooting"],
    lessons: [
      {
        id: "chat-basics",
        title: "Chat Basics and Streaming",
        summary:
          "Create conversations, choose an installed model, stream responses, and stop generation safely.",
        estimatedMinutes: 6,
        objectives: [
          "Explain how conversations and messages are persisted.",
          "Identify the endpoints used for streaming and stopping a response.",
          "Handle offline or slow inference without inventing output.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Every chat belongs to a conversation stored in SQLite. Sending a message opens a streaming request to the backend, which streams chunks from the selected model. A stop request marks the message as stopped and keeps the conversation history intact.",
          },
          {
            type: "table",
            headers: ["Action", "Endpoint", "Notes"],
            rows: [
              ["List conversations", "GET /api/conversations", "Supports archiving filters and pagination"],
              ["Create conversation", "POST /api/conversations", "Title, model, optional project"],
              ["List messages", "GET /api/conversations/{id}/messages", "Persisted message history"],
              ["Send message", "POST /api/conversations/{id}/messages", "Non-streaming or legacy path"],
              ["Stream response", "POST /api/conversations/{id}/messages/stream", "Server-sent events"],
              ["Stop active stream", "POST /api/conversations/{id}/messages/stop", "Marks interrupted output honestly"],
            ],
          },
          {
            type: "example",
            title: "Create a conversation",
            input: 'POST /api/conversations\n{"title": "Academy notes", "model": "qwen3.5:4b"}',
            output: '{"id": 1, "title": "Academy notes", "model": "qwen3.5:4b", ...}',
            note: "Use an installed model from /api/models or /api/runtime/status. The default existing model in this workspace is qwen3.5:4b, but verify what is installed.",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Slow local inference is normal",
            text: "On CPU-only machines inference can take a long time or return a timeout/503 from Ollama. Wait, choose a smaller installed model, or stop the request. Never fabricate a model answer in a ticket or report.",
          },
        ],
        knowledgeCheck: {
          question: "Which endpoint streams a chat response for an existing conversation?",
          options: [
            "GET /api/health",
            "POST /api/conversations/{conversation_id}/messages/stream",
            "POST /api/artex/sync-plan",
            "GET /api/academy/state",
          ],
          correctIndex: 1,
          explanation:
            "The streaming endpoint accepts a message payload and streams generation events for that conversation.",
        },
        exercise: {
          title: "Create, send, and stop",
          scenario: "Test chat persistence on your local backend.",
          steps: [
            "Open AI Workspace and create a new conversation.",
            "Select an installed model and ask a short question.",
            "Stop generation while streaming, then reload and confirm the conversation remains.",
          ],
          successCriteria: [
            "Conversation and partial/stopped message remain persisted.",
            "No fake completion is shown after stopping.",
          ],
        },
        relatedLessons: ["chat-ai-workspace/grounded-context", "troubleshooting/ollama-slow-503"],
        tags: ["chat", "streaming", "conversations"],
      },
      {
        id: "grounded-context",
        title: "Projects, Memory, and RAG Context",
        summary:
          "Attach project context, use memory retrieval, and ground answers in locally ingested knowledge.",
        estimatedMinutes: 6,
        objectives: [
          "Explain project-scoped conversations and instructions.",
          "Describe how memory retrieval and RAG search are controlled.",
          "Avoid claiming a source was used when retrieval returned nothing.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Context in elevyn.log is explicit. A conversation can belong to a project, which supplies project instructions and files. Memory entries and knowledge documents are local persisted records. Retrieval settings (memory_retrieval_enabled, rag_enabled, rag_top_k) determine whether those sources are available to chat.",
          },
          {
            type: "steps",
            items: [
              {
                title: "Project instructions",
                detail: "Projects store instructions and default model settings. Create a project conversation from Projects or select the project in AI Workspace.",
              },
              {
                title: "Memory entries",
                detail: "Save facts with category, source, and importance. The Memory page exposes CRUD and search endpoints.",
              },
              {
                title: "Knowledge and RAG",
                detail: "Ingest text or files under Knowledge, wait for chunking jobs, then search chunks or enable RAG in Settings. The backend runs embeddings through its local pipeline.",
              },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Search memory and RAG chunks",
            code: "Invoke-RestMethod 'http://127.0.0.1:8000/api/rag/search?q=academy' | ConvertTo-Json -Depth 6\nInvoke-RestMethod http://127.0.0.1:8000/api/memory | ConvertTo-Json -Depth 5",
          },
          {
            type: "callout",
            tone: "info",
            title: "Grounded does not mean guaranteed",
            text: "Retrieved context can still be incomplete or ambiguous. Cite the local record ids or titles you verified instead of claiming the model used a source you did not check.",
          },
        ],
        knowledgeCheck: {
          question: "What determines whether saved memory can be included in chat context?",
          options: [
            "The sidebar color",
            "The memory_retrieval_enabled setting plus stored memory records and request path",
            "Whether VPN is on",
            "The number of open browser tabs",
          ],
          correctIndex: 1,
          explanation:
            "Memory retrieval is controlled by the memory_retrieval_enabled application setting and only uses stored memory records.",
        },
        exercise: {
          title: "Ground an answer",
          scenario: "Create a small local knowledge note and retrieve it.",
          steps: [
            "Add a knowledge document with a unique phrase via the Knowledge page.",
            "Run RAG search for that phrase and confirm the chunk is returned.",
            "Ask a chat question referencing the phrase after ensuring RAG is enabled.",
          ],
          successCriteria: [
            "The search returns the local document chunk.",
            "The answer cites the note only after retrieval confirms it exists.",
          ],
        },
        relatedLessons: ["projects-git/local-projects", "settings-academy/settings-and-validation"],
        tags: ["memory", "rag", "projects", "context"],
      },
      {
        id: "safe-ai-troubleshooting",
        title: "Safe AI Troubleshooting",
        summary:
          "Diagnose model, provider, and timeout issues with real status checks and clear user communication.",
        estimatedMinutes: 6,
        objectives: [
          "Check Ollama and configured providers before blaming the UI.",
          "Interpret 503/timeout conditions from local inference.",
          "Choose a safe fallback or escalation path.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "Chat failures fall into a few honest categories: backend unreachable, Ollama offline, requested model not installed, provider credentials missing, or inference timeout. Diagnose in that order using real endpoints.",
          },
          {
            type: "table",
            headers: ["Symptom", "Check", "Truthful remedy"],
            rows: [
              ["Chat page cannot load", "GET /api/health", "Start the backend and verify port 8000"],
              ["Runtime badge disconnected", "GET /api/runtime/status", "Start Ollama from Command Controls or configure a provider"],
              ["Model missing", "GET /api/models", "Pull/select an installed model; do not assume a name exists"],
              ["503 or slow response", "Runtime status and backend log", "Wait, reduce model size, or stop; report timeout honestly"],
              ["Provider errors", "Providers page test endpoint", "Re-enter valid key in vault-backed provider; never paste keys into chat"],
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Diagnose runtime and installed models",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/runtime/status | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/models | ConvertTo-Json -Depth 5",
          },
          {
            type: "callout",
            tone: "danger",
            title: "Do not bypass failures with invented answers",
            text: "If a model cannot respond, say so. A degraded local runtime is not a reason to fabricate a response or claim a hidden fallback occurred.",
          },
        ],
        knowledgeCheck: {
          question: "What is the first endpoint to check when the backend itself seems down?",
          options: ["/api/health", "/api/artex/sync-plan", "/api/vpn/toggle", "/api/academy/onboarding/reset"],
          correctIndex: 0,
          explanation:
            "GET /api/health is the lightweight backend health check.",
        },
        exercise: {
          title: "Write an honest incident note",
          scenario: "A chat times out while GPU counters are unsupported and Ollama remains reachable.",
          steps: [
            "Capture /api/runtime/status and /api/models output.",
            "Reproduce the timeout with a short prompt.",
            "Write a short note distinguishing confirmed facts from unconfirmed causes.",
          ],
          successCriteria: [
            "No invented model response or hidden retry claim.",
            "Recommended next step matches the observed runtime state.",
          ],
        },
        relatedLessons: ["troubleshooting/ollama-slow-503", "settings-academy/providers-and-vault"],
        tags: ["troubleshooting", "ollama", "providers"],
      },
    ],
  },
  {
    id: "projects-git",
    order: 5,
    title: "Projects and Git",
    description:
      "Register local project folders, edit files with revisions, and run safe Git workflows.",
    overview:
      "Projects connect elevyn.log to real folders on this machine. The folder is not copied into the database; the backend validates and tracks the path. Git tools manage repositories with explicit status, diff, and approval-aware operations.",
    difficulty: "intermediate",
    category: "Foundations",
    estimatedMinutes: 20,
    icon: "FolderGit2",
    accent: "amber",
    apiEndpoints: [
      "/api/local-projects",
      "/api/projects",
      "/api/editor/projects/{id}",
      "/api/git/repositories",
    ],
    relatedModules: ["chat-ai-workspace", "terminal-academy", "settings-academy"],
    lessons: [
      {
        id: "local-projects",
        title: "Registering Local Projects",
        summary:
          "Use the folder picker, validate paths, handle duplicate registration, and verify moved folders.",
        estimatedMinutes: 7,
        objectives: [
          "Register a local folder with the local-projects API.",
          "Interpret validation, duplicate path 409, and verification responses.",
          "Distinguish local projects from database project workspaces.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "elevyn.log has two related concepts. Local projects (/api/local-projects) register an existing folder on disk for editor and tooling access. Database projects (/api/projects) store instructions, default models, conversations, and uploaded files. A local project can be inspected and edited directly; a database project organises AI context.",
          },
          {
            type: "steps",
            items: [
              { title: "Pick a folder", detail: "In Projects, use the folder picker or enter an absolute path. The backend can also validate a path with POST /api/local-projects/validate-path." },
              { title: "Register", detail: "POST /api/local-projects stores the absolute path and basic metadata. If the same path is already registered the backend returns 409 duplicate_path with existing_project_id." },
              { title: "Verify", detail: "POST /api/local-projects/{id}/verify checks whether the directory still exists and reports unavailable status instead of pretending the project is present." },
            ],
          },
          {
            type: "callout",
            tone: "info",
            title: "Duplicate path guard",
            text: "The 409 duplicate_path response is intentional and was verified in QA. It prevents the same folder being listed twice under different names.",
          },
          {
            type: "example",
            title: "Register a project",
            input: 'POST /api/local-projects\n{"name": "Demo Project", "absolute_path": "C:\\\\work\\\\demo"}',
            output: '201 Created with project id, path, status, timestamps. Duplicate path returns 409.',
          },
        ],
        knowledgeCheck: {
          question: "What does the backend return when registering an already-registered local folder path?",
          options: ["200 with a duplicate copy", "409 with type duplicate_path and existing_project_id", "500 internal error", "204 no content"],
          correctIndex: 1,
          explanation:
            "The duplicate guard returns HTTP 409 with structured detail so the UI can focus the existing project.",
        },
        exercise: {
          title: "Register and verify a folder",
          scenario: "Create a small local test directory and register it.",
          steps: [
            "Create a folder containing a README file.",
            "Register it through Projects and note the project id.",
            "Try registering the same path again and confirm the duplicate error.",
            "Verify the project and confirm status active.",
          ],
          successCriteria: [
            "First registration succeeds; duplicate returns 409.",
            "Verification reports active for an existing directory.",
          ],
        },
        relatedLessons: ["projects-git/editor-and-project-files", "chat-ai-workspace/grounded-context"],
        tags: ["projects", "folders", "validation"],
      },
      {
        id: "editor-and-project-files",
        title: "Code Editor and Project Files",
        summary:
          "Inspect workspace trees, read and edit files safely, and rely on revisions for traceability.",
        estimatedMinutes: 6,
        objectives: [
          "List tree, read, write, rename, and delete editor endpoints.",
          "Explain how revisions are recorded for edits.",
          "Keep file operations inside approved project roots.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Code Editor works against registered local projects, not arbitrary host paths. Requests are scoped by project id; path traversal outside the project root is rejected by the backend.",
          },
          {
            type: "table",
            headers: ["Operation", "Endpoint"],
            rows: [
              ["List projects", "GET /api/editor/projects"],
              ["Read tree", "GET /api/editor/projects/{project_id}/tree"],
              ["Read/write file", "GET or PUT /api/editor/projects/{project_id}/file?path=..."],
              ["Create folder", "POST /api/editor/projects/{project_id}/folder"],
              ["Rename", "POST /api/editor/projects/{project_id}/rename"],
              ["Delete file", "DELETE /api/editor/projects/{project_id}/file?path=..."],
              ["Revisions", "GET /api/editor/projects/{project_id}/revisions"],
              ["Search in project", "GET /api/editor/projects/{project_id}/search?q=..."],
            ],
          },
          {
            type: "steps",
            items: [
              { title: "Read before writing", detail: "Open the file and inspect its current content. The editor records revisions so a saved write can be traced." },
              { title: "Make bounded edits", detail: "Keep changes small and inside the selected project. Do not use editor endpoints to probe other host directories." },
              { title: "Review the diff", detail: "If the folder is a Git repository, use the Git page to review changes before committing." },
            ],
          },
          {
            type: "callout",
            tone: "warning",
            title: "Deleting is real",
            text: "Deleting a file through the editor affects the actual folder on disk. Confirm the path and keep backups or Git history before destructive operations.",
          },
        ],
        knowledgeCheck: {
          question: "How are editor requests scoped to a registered folder?",
          options: [
            "By browser localStorage only",
            "By the sequential project id and backend path validation inside that project root",
            "By the model name",
            "They can access any absolute host path",
          ],
          correctIndex: 1,
          explanation:
            "Editor endpoints are keyed by project id and validate paths against the registered project root.",
        },
        exercise: {
          title: "Edit with revision history",
          scenario: "Create a note file in a registered project.",
          steps: [
            "Open Code Editor and select a registered project.",
            "Create or edit a markdown file and save.",
            "Open revisions and confirm the change is recorded.",
          ],
          successCriteria: [
            "File appears in the tree with updated content.",
            "Revision history reflects the save.",
          ],
        },
        relatedLessons: ["projects-git/git-workflows", "terminal-academy/terminal-sessions"],
        tags: ["editor", "files", "revisions"],
      },
      {
        id: "git-workflows",
        title: "Git Workflows and Safety",
        summary:
          "Inspect repository status, stage and commit, manage branches, review diffs, and avoid accidental pushes.",
        estimatedMinutes: 7,
        objectives: [
          "Describe the Git API surface for repositories, branches, diffs, commits, and sync.",
          "Explain safe staging and commit habits.",
          "Identify operations that contact a remote and require care.",
        ],
        blocks: [
          {
            type: "paragraph",
            text: "The Git workspace manages repositories under the configured Git root and registered local repositories. Status, diff, history, and branches are read operations. Stage, commit, push, pull, merge abort, and discard change repository state and must be deliberate.",
          },
          {
            type: "table",
            headers: ["Task", "Endpoint"],
            rows: [
              ["List / clone / import", "GET /api/git/repositories, POST clone or import"],
              ["Status and diff", "GET /api/git/repositories/{id}/status and /diff"],
              ["Stage / unstage", "POST /api/git/repositories/{id}/stage and /unstage"],
              ["Commit", "POST /api/git/repositories/{id}/commit"],
              ["Branches", "GET/POST /api/git/repositories/{id}/branches, POST /checkout"],
              ["History", "GET /api/git/repositories/{id}/commits"],
              ["Remote sync", "POST /api/git/repositories/{id}/fetch, /pull, /push"],
              ["Git auth", "GET/POST /api/git/auth, POST /api/git/auth/test"],
            ],
          },
          {
            type: "steps",
            items: [
              { title: "Inspect status first", detail: "Review untracked and modified files with the status endpoint before staging anything." },
              { title: "Review the diff", detail: "Check the diff for secrets, unrelated edits, or generated files. Do not commit credentials." },
              { title: "Commit with intent", detail: "Stage explicit files, write a clear message, and commit. Push only when you have a remote and intend to publish." },
            ],
          },
          {
            type: "code",
            language: "powershell",
            label: "Read repository status",
            code: "Invoke-RestMethod http://127.0.0.1:8000/api/git/repositories | ConvertTo-Json -Depth 5\nInvoke-RestMethod http://127.0.0.1:8000/api/git/repositories/1/status | ConvertTo-Json -Depth 6",
          },
          {
            type: "callout",
            tone: "danger",
            title: "Pushes and discards are destructive",
            text: "Push publishes commits to a remote. Discard deletes uncommitted working changes. Review the target branch and diff before using either operation.",
          },
        ],
        knowledgeCheck: {
          question: "Which step should come before committing local changes?",
          options: [
            "Push directly to the remote",
            "Check status and review the diff for unintended or secret content",
            "Delete the repository",
            "Disable Git authentication",
          ],
          correctIndex: 1,
          explanation:
            "Reviewing status and diff prevents accidental commits of secrets or unrelated changes.",
        },
        exercise: {
          title: "Safe local commit",
          scenario: "Make a small documentation change in a test repository and commit locally.",
          steps: [
            "Open a test repository and edit one file.",
            "Inspect status and diff, then stage only that file.",
            "Commit with a clear message. Do not push.",
          ],
          successCriteria: [
            "Status shows the commit and a clean or expected working tree.",
            "No remote push occurred.",
          ],
        },
        relatedLessons: ["projects-git/editor-and-project-files", "command-reference/platform-api-commands"],
        tags: ["git", "commits", "safety"],
      },
    ],
  },
];
