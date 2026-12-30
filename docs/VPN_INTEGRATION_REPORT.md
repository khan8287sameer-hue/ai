# VPN Integration Report — elevyn WireGuard Control Plane

**Date:** 2026-12-30 · User guide: `docs/VPN_GUIDE.md` · Code:
`backend/app/api/vpn.py` (routes), `frontend/src/lib/vpn.ts`,
`frontend/src/app/vpn/page.tsx`. This report covers the pre-existing VPN
implementation and how the v23 capability registry consumes it. No VPN code
was changed for the capability expansion.

## Existing implementation (schema v21)

- Schema: migration `(21, "vpn_peers")` in `backend/app/db/schema.py`;
  table `vpn_peers` (`backend/app/db/schema.py`, CREATE TABLE vpn_peers)
  with `idx_vpn_peers_enabled`. Public keys only in the database.
- Keys: server keypair generated once and per-peer Curve25519 keypairs;
  **private keys live only in elevyn's encrypted Secrets Vault**
  (`vault_*` tables), never in the DB and never logged. Deleting a peer
  revokes it and deletes its vault key.
- Peers: named devices with auto-assigned tunnel IPs (10.8.0.2/32, .3, …),
  enabled flag, endpoint, persistent keepalive (default 25), last handshake.
- Config generation: server config lists enabled peers only; peer config
  contains server public key, endpoint `host:51820`, keepalive, and
  full-tunnel routes `0.0.0.0/0, ::/0` for that peer device.
- Tunnel execution: elevyn manages the official WireGuard for Windows
  service (`wireguard.exe`/`elevyn` tunnel service); elevated via UAC.
  elevyn implements no VPN protocol or cryptography of its own.

## API surface (`/api/vpn/*`, verified in `backend/tests/test_vpn.py`)

| Endpoint | Purpose |
|---|---|
| `GET /api/vpn/status` | `wireguard_installed`, `wireguard_path`, tunnel on/off, peer count |
| `POST /api/vpn/toggle` | Start/stop tunnel service when WireGuard is installed |
| `GET / POST /api/vpn/peers` | List / create peers |
| `PATCH / DELETE /api/vpn/peers/{id}` | Enable/disable or delete (revoke) a peer |
| `GET /api/vpn/peers/{id}/config` | Download one peer `.conf` (404 if unknown) |
| `GET /api/vpn/server-config` | Generated server config (enabled peers) |

## UI surface (verified in `frontend/src/`)

- `/vpn` page (`frontend/src/app/vpn/page.tsx`): tunnel card, peers section,
  honest "WireGuard is not installed on this machine" notice with manual
  install link (`https://www.wireguard.com/install/`).
- Dashboard card: `frontend/src/components/vpn/VpnToggleCard.tsx`.
- Header pill/button: `frontend/src/components/vpn/VpnHeaderButton.tsx`
  (used from `frontend/src/components/layout/header.tsx`); shows
  "WireGuard not installed" hint and disables toggle when absent.
- Sidebar entry: `frontend/src/components/layout/sidebar.tsx` → `/vpn`.
- Shared client: `frontend/src/lib/vpn.ts` (`VpnStatus`, peer CRUD).

## How the capability registry consumes VPN (v23)

- Internal tool `vpn-status` (adapter `internal`, category K elevyn utility,
  `binary_name` placeholder `elevyn_vpn`) reads the existing VPN service
  status — same data as `GET /api/vpn/status` (`wireguard_installed`, path,
  enabled state, peer count).
- Metadata (schema v23): permissions `["read:vpn"]`, risk `low`,
  `timeout_seconds = 30`, empty input schema, object output schema,
  `test_status = passed`. Full docs/schema are exposed via
  `GET /api/capabilities/tools/vpn-status` and the `/tools` detail dialog.
- It creates **no** parallel VPN state, peer store, or key handling, and
  exposes no tunnel-control action. It is mapped read-only to
  `general-assistant` and `security-orchestrator` in the agent grants; no
  role is granted tunnel control or VPN auto-routing.
- Honest-status split: the `vpn-status` reader is `operational`; the
  WireGuard tunnel dependency is separate and missing on this host.
  Registry/UI must show both facts, not collapse them into "VPN operational".
- Audit: `capability_executions` records `vpn-status` calls like other
  internal tools (no approval gate; no network effect).

## Diagnostics available today

- Installed? path? (`wireguard_installed` / `wireguard_path` in status)
- Tunnel running vs configured (`enabled` state vs service state)
- Peer count, enabled peers included in next server config
- Last handshake timestamp per peer (stored field)
- Toggle refusal is explicit when WireGuard is absent (UI disables/hints)

## Limitations (unchanged by the capability registry)

- **This host:** WireGuard for Windows is **not installed**, so the tunnel
  toggle is honestly disabled until the user installs it manually once.
  elevyn never downloads drivers itself.
- **NAT traversal not built in:** devices behind double NAT need a
  reachable server endpoint (port 51820 forwarded or a small VPS); no
  relay/STUN/ICE-style traversal exists.
- **No per-peer live traffic stats:** status detail comes from the Windows
  service state; handshake/count detail only.
- **Elevation required:** starting/stopping the tunnel manages a Windows
  network service and prompts UAC.
- **No auto-routing:** capability tools (binary/api/docker_artex) are
  **not** automatically routed through the VPN tunnel. `vpn-status` only
  reports state; egress path is the host/OS routing, unchanged.
- Same-LAN use works with the LAN IP as endpoint; remote peers need the
  user to set a reachable public endpoint per peer.

## Cross-references

`docs/VPN_GUIDE.md` · `backend/tests/test_vpn.py` ·
`TOOL_EXECUTION_MATRIX.md` (vpn-status row) · `CAPABILITY_AUDIT.md`
