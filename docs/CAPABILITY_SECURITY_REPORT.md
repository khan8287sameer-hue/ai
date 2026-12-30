# Capability Security Report — Universal Registry (schema v23)

**Date:** 2026-12-30 · **Scope:** `capability_tools`, `capability_skills`, `capability_executions` (`backend/app/db/schema.py` v23), their service/adapters (`backend/app/services/capability_service.py`), and the `/api/capabilities/*` routes (`backend/app/api/capabilities.py`). This expansion adds a registry, metadata, validation, and dispatch paths; it does **not** add a sandbox, auto-install binaries, grant authorization for active testing, or route traffic through a VPN.

## Metadata and permissions (schema v23)

- Every tool row now carries `permissions`, `input_schema`, `output_schema`, `docs`, `test_status`, `risk`, `timeout_seconds`, and `requires_approval`. Every skill row carries `permissions`, `risk`, `input_schema`, `output_schema`, `timeout_seconds`, `docs`, and `test_status`.
- `permissions` strings are descriptive capability labels shown in API/UI: tool examples are `process:execute`, `docker:run`, `approval:required`, `network:dns`, `network:outbound`, `read:workspace`, `read:vpn`, `read:mcp`, `read:rag`; skill examples are `read`, `network`, `terminal`. They document what an adapter may do; they are **not** an OS-level sandbox or an enforced RBAC layer by themselves. Actual enforcement comes from health checks, input validation, workspace path checks, `terminal_approvals`, Guard policies, and the loopback-only API boundary.
- Metadata is refreshable and upserted from the catalogue without overwriting runtime detection fields (`binary_path`, `detected_version`, `health_status`, `last_checked_at`) or user controls (`enabled`, `requires_approval`). Existing pre-v23 databases receive additive `ALTER TABLE ... ADD COLUMN` migrations (`SCHEMA_COLUMN_MIGRATIONS`), tested in `backend/tests/test_capabilities.py`.

## Approval gates

- **`binary` tools:** execution only through the existing terminal gateway — `backend/app/services/terminal_approvals.py` creates a `terminal_approvals` row; a human approves/denies before anything runs. The capability layer records the linked `approval_id` in `capability_executions` (status `awaiting_approval` until approved).
- **`docker_artex` tools:** same gate as binary (container execution is still a host process via Docker). Approval precedes `docker run --rm --entrypoint <tool> artex:local ...`.
- **`api` tools** (`dns-lookup`, `rdap-lookup`, `ct-lookup`, `http-headers`, plus aliases `whois-rdap`, `crtsh`): passive lookups; no terminal approval, but inputs are validated (host/IP/domain/URL shape) and every call is written to `capability_executions`.
- **`internal` tools** (`file-info`, `vpn-status`, `mcp-manager`, `embedding`): no approval, no subprocess; `file-info` is workspace-confined; `vpn-status` is read-only; `mcp-manager` and `embedding` only read registry/embedding status counts.
- **Detection probes are not approval-gated:** health detection runs `shutil.which`, a fixed registered version probe (`version_args`, e.g. `git --version`) for binary tools, and `docker images -q` / `docker run --rm --entrypoint <binary> artex:local <version_args>` for `docker_artex`. These probes use catalogue-fixed arguments and accept no user input, but they do execute the registered binary/container automatically during detection. This is an explicit design trade-off (health detection must work without a pending approval) and a residual host-trust risk noted below.
- **Agent role never substitutes for approval:** Guard policies (`guard_policies`/`guard_tasks`) budget and may deny, but a human `terminal_approvals` decision is still required for binary/Docker runs (unless a tool row was explicitly configured with `requires_approval = 0` by the user). The capability execute endpoints do not authenticate an agent identity; orchestration/Guard layers enforce agent scope.
- **Active ARTEX dispatch** additionally obeys `backend/app/integrations/artex/permissions.py::can_dispatch` (authorized investigation + per-job human grant). VPN use does not establish authorization or auto-route capability tools.
- **Skill-level gate:** `execute_skill` requires a non-empty workflow and that every declared `required_tools` entry plus every workflow step tool is `operational`; otherwise it returns HTTP 409 (`skill_not_wired` or `missing_tools`) and records a failed execution. If a workflow step tool requires approval and is binary/`docker_artex`, the skill refuses with 409 `approval_required` rather than creating an implicit approval.

## SSRF guard (`http-headers`)

- `http-headers` validates the initial URL (`http`/`https`, hostname required, max 2048 chars) and resolves the hostname via `socket.getaddrinfo` before connecting.
- `_is_blocked_ip` rejects non-public addresses using Python `ipaddress` properties (`is_private`, `is_loopback`, `is_link_local`, `is_reserved`, `is_multicast`, `is_unspecified`) and treats unparsable values as blocked: loopback, RFC1918/ULA private ranges, link-local (including cloud metadata `169.254.169.254`), CGNAT (`100.64.0.0/10`, covered by `is_private`), multicast, reserved, and unspecified. If any resolved address is blocked, the request fails with HTTP 403 `ssrf_blocked` before any request is sent.
- **Redirects are followed manually with re-validation on every hop:** `_http_get(..., follow_redirects=False)` is used, redirect statuses `301/302/303/307/308` are followed up to 5 hops, and each redirect target is resolved with `urljoin` and passed through `_assert_public_http_url` before the next request. A public host cannot redirect the fetcher into loopback/LAN/metadata addresses; exceeding the hop limit returns 502 `too_many_redirects`. Both the block and the legitimate public-redirect path are covered by tests.
- DNS-rebinding caveat: validation resolves at request time, then the HTTP client connects by hostname, so a hostile resolver could in principle return different addresses between validation and connect. This adapter is a guard for passive header checks, not a network-segmentation guarantee; do not treat it as an active-testing scanner proxy.
- Other API adapters (`rdap-lookup`, `ct-lookup`, and aliases) call fixed upstream services (`rdap.org`, `crt.sh`); they do not fetch arbitrary user-supplied URLs.
- Response sanitisation: `http-headers` returns only an allow-list of response headers (capped at 500 chars) and Set-Cookie **names only** (values are stripped); response bodies are not stored. The other API adapters store parsed metadata only.

## Argument and process safety

- Subprocesses run with `shell=False` and an argv list: binary path from `shutil.which` (stored at detection) or `docker` + fixed image `artex:local` + catalogue `binary_name`; no shell interpolation.
- User-supplied `args` for binary/Docker tools are validated as a list of strings, each ≤ 500 chars, rejecting CR/LF/NUL and shell metacharacters (`; & | < > \` $`). These are **argv data tokens after human approval**, not a flag allow-list: a user can pass any otherwise-safe flags to an approved tool. The approval prompt displays the exact command (`shlex.join`) before it runs.
- `docker_artex` never accepts a user-selected image, entrypoint, or host mount from the capability API; the image and entrypoint come from the catalogue and the command uses `docker run --rm --entrypoint <binary> artex:local ...`.
- Timeouts: per-tool `timeout_seconds` (from the catalogue, 30–900s depending on tool) is enforced on subprocesses; API calls use 15s HTTP timeouts plus DNS resolution time. Skill `timeout_seconds` is a derived step budget (sum of step tool timeouts, capped 300s); each step tool enforces its own timeout.
- Output is truncated: subprocess stdout/stderr capped at 200,000 chars, errors at 2,000–4,000 chars; API adapter outputs are structured and bounded (list caps in parsers, e.g. 20 events/entities, 100 directory entries, 20 sample lines).
- Execution status transitions are recorded (`running` → `completed`/`failed`/`awaiting_approval`); unexpected adapter exceptions are caught and stored as failed executions, never fabricated outputs.
- Pending/unwired skills are refused with 409 `skill_not_wired` and recorded as failed executions; blocked wired skills are refused with 409 `missing_tools` and recorded as failed executions. Execution attempts are auditable even when they cannot start.

## Workspace confinement (`file-info`)

- `file-info` rejects empty/NUL paths and paths > 1024 chars. Relative paths resolve against the backend working directory; `Path.resolve()` canonicalises `..` and symlinks before confinement check, so symlink escapes outside an approved root are rejected.
- Approved roots come from `settings.TERMINAL_WORKSPACE_ROOTS` (semicolon-separated; default `workspace`), resolved to absolute paths. A path must equal or be inside one of those roots; otherwise HTTP 403 `path_outside_workspace`.
- Directory listing is capped at 100 entries (`truncated` flag). File info returns size, MIME guess, SHA-256 (streamed in 64 KiB chunks), mtime, and, for files ≤ 1 MB without NUL in the first 8 KiB, line count and first 20 lines (each line truncated to 300 chars). Large files are hashed but not loaded wholly into memory.
- Paths inside workspace roots are readable regardless of file type; this adapter is for workspace files, not arbitrary host files. Document/log parsing is local-only; no uploads are introduced by these capabilities.

## Explicit non-goals / no-claims

- **No auto-install:** missing tools remain `not_installed` / `missing_dependency`; install hints are text for the user (`TOOL_ECOSYSTEM_CATALOG.md`). Tests never install software.
- **No sandbox claims:** binary/Docker execution runs with the user's host privileges after approval. Docker Desktop + ARTEX runner isolation is ARTEX's architecture, not a new elevyn sandbox guarantee.
- **No VPN routing:** capability tools are not forced through the WireGuard tunnel; `vpn-status` only reports state and is mapped only to two roles as read-only. WireGuard is not installed on this host.
- **No credential-tool openness:** john/hashcat/hydra are not seeded in `capability_catalog.py` (and absent on host); if added later they must remain approval-gated and lab/scope-bound.
- **No authorization bypass:** a tool being operational does not authorize active security testing. Authorization + backend scope/Guard policies remain mandatory for active testing (and ARTEX active dispatch requires `can_dispatch` plus per-job grant).
- **No fabricated results:** failed detection marks tool non-operational; failed execution stores failure; `test_status` values (`passed`, `partial`, `not_tested`, `not_applicable`) reflect real automated coverage rather than implying every adapter was fully verified.

## Audit trail

- `capability_executions`: `kind` (`tool`/`skill`), `tool_id`/`skill_id`, `inputs`, `status` (`running`, `awaiting_approval`, `completed`, `failed`, `cancelled` per schema), `output`, `error`, `approval_id`, `duration_ms`, timestamps; indexed by kind/tool/skill/created_at.
- `terminal_approvals` / `terminal_audit_events` remain the audit trail for human decisions; capability executions reference `approval_id`.
- ARTEX work keeps its own audit inside ARTEX; the capability registry records only its own dispatch/read calls.
- Absence of an execution row is never treated as success; every attempt (including invalid input, missing tool, denied/pending approval, pending skill) creates or updates an audit record.

## Residual risks

- **Automatic detection probes execute binaries/container entrypoints without approval** using fixed version arguments; a hostile or wrong binary on PATH / tampered `artex:local` image is a host-trust problem detection cannot solve. Detection should only probe catalogue-registered names/args and is not user-parameterisable.
- Public API lookups leak the queried domain/IP to RDAP/crt.sh/DNS resolvers (inherent to OSINT); scope review is the user's control.
- Approval fatigue: binary/Docker tools are one approval per run; batching is a policy question for Guard, not silently enabled here.
- User-supplied approved arguments can exercise powerful flags of an installed tool (e.g. scanners); approval prompt displays the exact command, but the human reviewer is the control.
- `http-headers` guard protects passive header checks; it is not a general SSRF-proof browser/scanner and DNS-rebinding between validation and connect is not fully eliminated.
- Metadata `permissions` are descriptive; future enforcement (e.g. per-agent OS permissions) would require additional runtime checks beyond this registry.
- `vpn-status` reports control-plane status; it does not prove tunnel traffic encryption/routing for other processes on the host.

## Verification

See `CAPABILITY_TEST_REPORT.md` for automated backend tests (including SSRF redirect tests, approval flow, argument validation, workspace confinement, migration tests, skill gating, audit), frontend checks, and browser QA evidence.
