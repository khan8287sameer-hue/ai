# ARTEX — User Guide (inside elevyn.log)

**Date:** 2026-12-30

## Where ARTEX appears in elevyn.log

**Integrations → ARTEX Engine tab.** It shows:

- Whether the local ARTEX service is reachable (honest status, refreshed on demand)
- The loopback address elevyn uses (`http://127.0.0.1:8787`)
- The exact vendored source commit and AGPL-3.0 license note
- The command to start the ARTEX stack when it is not running

elevyn.log works fully whether ARTEX is up or down. The tab is a status and
launch panel — ARTEX's own full UI remains available at its local address
(`http://127.0.0.1:8787`) when the stack is running; elevyn.log does not embed
or replace it.

## Typical workflow

1. **OSINT investigation first.** Create and scope an investigation in
   **OSINT** (passive by default). Record authorization explicitly if — and
   only if — you are authorized for active validation.
2. **Start ARTEX locally** (Integrations → ARTEX Engine shows the command, or
   see `ARTEX_DEPLOYMENT_GUIDE.md`).
3. **Check status.** Refresh the ARTEX Engine tab until it shows *Reachable*.
4. **Work in ARTEX** for planner/worker execution, traffic recording, and
   graph exploration inside its own UI/API. elevyn.log approvals and scope
   rules still apply to anything dispatched from elevyn.
5. **Bring results back.** Findings/assets synced through the adapter appear
   as OSINT evidence/entities with ARTEX provenance ids and SHA-256 hashes in
   the Security Center / OSINT Evidence Vault.

## What the tab does not do

- It does not start/stop containers for you (run the compose command shown).
- It does not execute ARTEX tools through elevyn's terminal — ARTEX execution
  stays inside its isolated runner.
- It does not install the browser extension or any binary automatically.

## Troubleshooting

| Symptom | Meaning / action |
|---|---|
| "Unavailable" | ARTEX stack is down. Run the compose command, wait for health, refresh. |
| "Reachable but authentication is required" | ARTEX server is up; its JWT auth applies to API calls beyond health probes. Use ARTEX's own login flow. |
| elevyn Backend health OK but ARTEX tab error | elevyn backend is down or `ARTEX_BASE_URL` is mis-set (must be loopback unless `ARTEX_ALLOW_NONLOOPBACK=1`). |
