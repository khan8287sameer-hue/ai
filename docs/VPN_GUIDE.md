# elevyn VPN — User Guide

**Date:** 2026-12-30

elevyn VPN is your own WireGuard-based VPN, managed entirely inside elevyn.log:
server keypair, peer devices, config generation, and the tunnel on/off switch.

## One-time setup (5 minutes)

1. Install **WireGuard for Windows** once from
   <https://www.wireguard.com/install/> (elevyn never downloads drivers itself).
2. Open **VPN** in the sidebar (or the VPN card on the Dashboard).
3. Add each device as a **peer** (laptop, phone, office PC…). A Curve25519
   keypair is generated per peer; the private key is stored only in elevyn's
   encrypted Secrets Vault — the database holds public keys only.
4. Download the peer's `.conf` and import it into WireGuard on that device.
5. Set the peer's **Endpoint** to your server's reachable `host:51820`
   (public IP/DNS if the server is remote; for same-LAN use, the LAN IP).
   For full-tunnel access the generated peer config routes
   `0.0.0.0/0, ::/0` through the tunnel.
6. Press **Turn ON** here or on the Dashboard. Windows will show a UAC prompt
   to install the `elevyn` tunnel service — that is expected and is the
   system's own confirmation. **Turn OFF** uninstalls the tunnel service.

## What elevyn manages for you

- Server keypair (generated once, stored in the vault)
- Peer registry with auto-assigned tunnel IPs (`10.8.0.2/32`, `.3`, …)
- Server config (`/api/vpn/server-config`) listing enabled peers only
- Peer configs with server public key, endpoint, keepalive
- Honest status: installed?, tunnel running?, peer count

## Security notes

- Private keys never enter the database and are never logged.
- Deleting a peer revokes it immediately and deletes its vault key.
- Disabling a peer removes it from the generated server config on next toggle.
- The tunnel runs as the official WireGuard Windows service — elevyn does not
  implement its own VPN protocol or cryptography.

## Known limitations

- Devices behind two layers of NAT need a reachable server endpoint
  (port 51820 forwarded, or a small VPS) — NAT traversal/relay is not built in.
- Tunnel start/stop requires elevation (UAC prompt) because it manages a
  Windows network service.
- Handshake/status detail beyond running/not-running comes from the Windows
  service state; per-peer live traffic stats are not shown yet.
