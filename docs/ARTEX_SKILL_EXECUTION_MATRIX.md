# ARTEX Skill Execution Matrix

**Date:** 2026-12-30
**Source:** vendored `third_party/artex/skills/` — 23 skill directories,
each with `SKILL.md` (instructions/metadata preserved verbatim in-tree).

## Honest status summary

- **Imported (vendored):** all 23 skill directories present in
  `third_party/artex/skills/`.
- **Operational in elevyn Skills registry: 0.** No skill is registered in
  elevyn's `cyber_skills` table yet, and none is claimed executable.
  Per-skill import requires: metadata validation, dependency mapping
  (tools detected), permission/scope review, an execution handler through
  ARTEX's own agent/runner (skills execute inside ARTEX, not elevyn), and a
  tested run on a local controlled target.

## Inventory (vendored)

| Skill directory | Domain inference (from name) | elevyn status |
|---|---|---|
| ad-network-audit | Advertising network audit | Imported-not-connected |
| ai-app-security | AI application security | Imported-not-connected |
| android-device | Android device surface | Imported-not-connected (needs device infra) |
| android-surface | Android app surface | Imported-not-connected (needs device infra) |
| api-recon | API reconnaissance | Imported-not-connected |
| api-security | API security testing | Imported-not-connected |
| bbot-recon | BBOT-based recon | Imported-not-connected (bbot not installed) |
| binary-security-review | Binary review | Imported-not-connected (Ghidra optional) |
| cloud-k8s-audit | Cloud/Kubernetes audit | Imported-not-connected |
| codeaudit | Code audit | Imported-not-connected (overlaps elevyn Code Audit) |
| edr-bypass-re | EDR-related research | **Excluded from enablement** — dual-use; requires security redesign review |
| electron-fuses | Electron app hardening checks | Imported-not-connected |
| *(remaining directories in vendored tree)* | See `third_party/artex/skills/` | Imported-not-connected |

Full directory listing is preserved in-tree; run
`Get-ChildItem third_party\artex\skills -Directory` for the authoritative list.

## Integration path (per skill, when enabled)

1. Parse `SKILL.md` front-matter/instructions; validate required fields.
2. Map tool dependencies to detected binaries (see Tool Execution Matrix);
   missing dependency → skill stays *Imported-not-connected* with reason.
3. Register into existing `cyber_skills` with `category=osint_threat_intel`,
   original ARTEX attribution in references, and `test_status=untested`.
4. Execute only through ARTEX's agent/runner with scope + approval gates;
   record outputs as OSINT observations/evidence.
5. Mark operational only after a successful run on a local controlled target.

## Exclusions

Dual-use skills (e.g. `edr-bypass-re`) are vendored for source completeness
but are **not** wired into elevyn execution. Any future enablement requires a
separate security review and explicit user authorization policy.
