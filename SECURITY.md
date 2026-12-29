# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x (main branch / latest release) | Yes |
| Older commits / forks | Best effort |

## Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities.

Use GitHub's private vulnerability reporting on this repository:
**Security → Report a vulnerability** (GitHub Security Advisories). If that is
unavailable, open a minimal public issue asking the maintainer for a private
contact channel without disclosing exploit details.

Include in your report:

- Affected version/commit and Windows version
- Clear reproduction steps or proof-of-concept
- Impact (what an attacker could do, required preconditions)
- Any suggested fix or mitigation

Reports are handled on a best-effort basis. There is no bug bounty program.
Please give the maintainer a reasonable window to fix the issue before public
disclosure.

## Scope

In scope:

- The local elevyn.log backend (`127.0.0.1:8000`), frontend
  (`localhost:3000`), terminal approval gateway, terminal policy/classification,
  scan orchestration, local project registration, file handling, backup/restore,
  and stored-data isolation.
- Bypasses of the human approval gateway, workspace-root containment, secret
  redaction, loopback-only restrictions, or local-first/network constraints.

Out of scope:

- Attacks requiring the attacker to already control your local machine or user
  account.
- Issues in third-party dependencies without a demonstrated impact on elevyn.log
  (report those upstream as well).
- Testing against systems, networks, or targets you do not own or lack explicit
  authorization to test.
- Missing OS-level sandboxing (documented limitation — the terminal runs with
  your user token).

## Safe harbor for good-faith research

We will not pursue legal action against researchers who:

- Test only on their own local installation and data,
- Do not access, modify, or exfiltrate other people's data or systems,
- Do not run scans against public or third-party targets,
- Report findings privately and give reasonable time to remediate.

## Security model summary

elevyn.log is local-first by design:

- Backend binds to `127.0.0.1` only; do **not** expose it through tunnels,
  reverse proxies, or port forwarding.
- All shell commands from AI tasks and cybersecurity scans require explicit
  human approval through the terminal gateway.
- Command policy checks, workspace-root containment, stripped environments,
  timeouts and secret redaction are defence-in-depth, **not** an OS sandbox.
- Cybersecurity features are limited to passive, read-only, loopback-only
  diagnostics; exploitation, credential theft, persistence and exfiltration are
  intentionally unsupported.
- Never commit `.env`, databases, credentials, logs or evidence. Runtime data
  lives in git-ignored `data/`, `workspace/`, and `logs/`.

For the full model see [docs/SECURITY.md](docs/SECURITY.md) and
[docs/MASTER_SECURITY_MODEL.md](docs/MASTER_SECURITY_MODEL.md).
