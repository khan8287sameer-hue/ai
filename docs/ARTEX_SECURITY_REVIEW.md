# ARTEX — Security Review (integration)

**Date:** 2026-12-30

## Scope reviewed
Vendored ARTEX source at `556506c7…` as integrated from elevyn.log:
integration config/client/health/permissions/adapter/synchronization, the
`/api/artex/*` endpoints, and the Docker service boundary. ARTEX's internal
Go security mechanisms were audited at the file/architecture level; a full
line-by-line audit of 3,101 files is out of scope for this pass and remains
future work.

## Boundary controls (elevyn.log side)

- **Loopback-only by default.** `ArtexConfig.validate()` rejects non-loopback
  base URLs unless `ARTEX_ALLOW_NONLOOPBACK=1`. Default: `127.0.0.1:8787`.
- **No upstream runtime calls.** The integration client only calls the
  configured local base URL (`/api/health`, `/api/ready`). No GitHub, registry,
  or vendor endpoints are contacted by elevyn code.
- **No secret custody.** elevateyn never stores ARTEX provider keys; when
  wiring is completed they must resolve through the encrypted Secrets Vault
  (DPAPI), mirroring ARTEX's own credential handling.
- **No dispatch without authorization.** `permissions.can_dispatch()` requires
  human-granted per-job authorization for active modes; passive is the default.
- **Fail-closed reporting.** Unreachable/auth-required ARTEX states are
  reported honestly; elevyn features degrade gracefully instead of executing
  anything locally as a fallback.
- Existing elevyn protections still apply to the new endpoints: loopback CORS
  preflight handling, non-loopback Origin/Host rejection.

## ARTEX-side controls preserved (not weakened)

- Runner/worker isolation images, token-authenticated runner API
  (`ARTEX_RUNNER_TOKEN` on loopback :8789), egress proxy, recording proxy on an
  internal network (:8788 not published except loopback in compose),
  sandbox + landlock packages, permission-gated routes (403 without recorded
  permission), JWT-based server auth (`ARTEX_JWT_KEY_DIR`).
- elevyn does **not** replace ARTEX sandbox execution with its Windows terminal
  gateway, and does **not** claim terminal policy is an OS sandbox.

## Residual risks / notes

- Docker daemon must be running locally to build/run ARTEX images; first
  build pulls digest-pinned base images and Go modules (build-time network).
- `ARTEX_ALLOW_UNISOLATED` exists in ARTEX test paths — must never be set in
  production compose deployments.
- Traffic replay and any active request-sending remain gated: replay requires
  explicit user approval (documented contract; not auto-enabled in elevyn UI).
- No unrestricted offensive operations were enabled. ARTEX capabilities that
  could be dual-use remain behind ARTEX's own scope/approval gates and the
  elevyn permission adapter.

## Verification performed

- Python integration unit tests (13) cover config rejection, health
  reachable/unreachable/auth-required mapping, permission decisions, adapters,
  and sync planning.
- Live probe: `GET /api/artex/status` returns honest unreachable state while
  the ARTEX image build is pending; becomes reachable once the local stack is up.
