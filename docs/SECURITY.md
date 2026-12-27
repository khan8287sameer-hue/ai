# Security foundation — elevyn.log

## Core principle: local-first, local-only

elevyn.log is designed to run entirely on the user's machine. Nothing leaves
the project directory unless the user explicitly configures it to.

## Rules

1. **Bind backend to 127.0.0.1 only.** The FastAPI/Uvicorn backend listens on
   the loopback interface. It is never bound to 0.0.0.0 or a LAN address.
2. **No LAN or public exposure.** No port forwarding, no UPnP, no tunneling
   (ngrok/cloudflare), no public DNS. Backend and frontend talk over localhost.
3. **No arbitrary shell execution.** The backend must never execute shell
   commands on behalf of an AI model or any untrusted input.
4. **No unrestricted OS access for AI models.** Models cannot read/write the
   filesystem, environment, network, or subprocesses outside a strict, explicit
   allowlist.
5. **No external network access by default.** Outbound network calls are denied
   unless explicitly permitted for a configured, user-trusted endpoint
   (e.g. a local Ollama instance).
6. **No secrets in Git.** `.env` is gitignored; only `.env.example` is
   committed, with no real credentials. API keys and tokens never enter the
   repository.
7. **User data stays in the project directory.** Databases, workspace files,
   and logs live under `data/`, `workspace/`, and `logs/` inside the project.
8. **Backend enforces future permissions.** Every future capability (file
   access, tool use, model calls) is gated by an explicit permission check in
   the backend — never assumed from the frontend.
9. **No analytics or tracking.** No telemetry, no usage reporting, no
   phone-home behavior of any kind.
10. **No external CDNs, scripts or fonts.** The frontend loads zero resources
    from external origins. All assets are local.

## Ollama-specific security (Phase 2)

11. **Ollama base URL fixed to localhost:11434.** The backend hardcodes the
    Ollama base URL to `http://127.0.0.1:11434`. Clients cannot supply an
    arbitrary URL, preventing SSRF (Server-Side Request Forgery) and
    arbitrary external endpoint access.
12. **CORS restricted to local frontend.** CORS allows only
    `http://localhost:3000`. No wildcard origins (`*`) are permitted.
13. **No model auto-download.** The backend does not automatically pull or
    download models. Users must explicitly install models via the Ollama CLI.
14. **No model auto-unload.** Models loaded into Ollama remain until the user
    or Ollama unloads them.
15. **No shell execution from model responses.** The backend never executes
    shell commands based on model output.
16. **No stack trace leakage.** All exceptions are caught and returned as
    generic JSON error responses without internal details.
17. **Request validation.** Chat requests validate model name, message
    structure, temperature (0–2), context length (128–131072), and max tokens
    (1–8192).

## Phase 3 security (persistent workspace)

18. **SQLite database local-only.** Database file is `data/elevyn.db`,
    never synchronized outside the machine.
19. **File upload restrictions.** Only specific file extensions allowed
    (.txt, .md, .pdf, .docx, .csv, .json, .py, .js, .ts, .tsx, .html, .css).
    Max file size: 10 MB. No arbitrary filesystem access.
20. **No execution of uploaded files.** Uploaded files are stored as data,
    never executed or interpreted as system instructions.
21. **Path traversal prevention.** Safe internal filenames generated with
    hash-based uniqueness. No user-controlled paths in file operations.
22. **Project isolation.** Database queries enforce project boundaries — one
    project's memory or files cannot leak into another project's context.
23. **Backup safety.** Backups validated before restore. No overwrite without
    confirmation. Backups stored locally only.

## Future execution approval model

When tool execution is introduced (post-Phase 0), it will follow:

- **Deny by default.** No tool runs unless approved.
- **Explicit allowlist.** Each tool name, path pattern, and argument schema is
  pre-registered.
- **User approval.** Every execution requires an explicit, logged user
  confirmation (no silent auto-approval).
- **Audit log.** All approved/denied attempts are written to `logs/`.

## Non-goals of Phase 0

Ollama integration, tool execution, terminal access, agents, RAG, and network
research are explicitly deferred. Nothing here connects to an AI model or
executes code.
