# ARTEX — License Compliance (AGPL-3.0)

**Date:** 2026-12-30

## What was integrated

The complete ARTEX Go/Next.js source tree from the exact user-owned fork
(`sohelkhan8287sameer-code/ARTEX-ai` @ `556506c7…`) is vendored unmodified at
`third_party/artex/`, together with its `LICENSE` (AGPL-3.0), copyright
notices, Dockerfiles, and compose files. elevyn.log adds an original Python
integration layer that communicates with ARTEX over its HTTP API.

## Obligations assessment

- **Copyright/license preservation:** all vendored files retain original
  notices; `LICENSE` is included verbatim. Attribution is recorded in
  `ARTEX_ATTRIBUTION.md`.
- **Derivative work:** elevyn.log + vendored ARTEX form a combined application
  in one repository. To comply with AGPL-3.0 §13 (and GPLv3 source
  requirements), the **complete corresponding source of the combined work must
  be available** to users of the application, including over a network.
  elevyn.log is published as open source (its own GitHub repository), which
  satisfies source availability for the combined codebase **provided the
  vendored ARTEX tree is committed to that repository** — see the pending
  approval step in `ARTEX_IMPLEMENTATION_REPORT.md`. Until that commit is
  approved, the source exists in the working tree and in the recorded local
  clone; do not distribute binaries/images of the combined application without
  also providing the corresponding source.
- **Network use (§13):** if a modified AGPL component is offered over a
  network, its source must be offered to users of that service. Our deployment
  model is local/self-hosted; the same source-availability rule applies to any
  hosted deployment of the ARTEX server.
- **No warranty / liability:** AGPL terms apply as written in
  `third_party/artex/LICENSE`; nothing here grants additional rights.

## elevyn.log MIT code boundary

elevyn.log's original code remains under its MIT `LICENSE`. The Python
integration layer is written against ARTEX's public HTTP API (separate
services/processes), but because both are distributed together in one
repository/application, this project treats the combination conservatively
under AGPL-3.0 source-availability rules rather than claiming a clean
"mere aggregation" exemption. When in doubt, ship the source: it is vendored
in-tree.

## Practical checklist

- [x] License text preserved (`third_party/artex/LICENSE`)
- [x] Copyright attribution recorded (`ARTEX_ATTRIBUTION.md`)
- [x] Modified-file inventory (`ARTEX_SOURCE_MAPPING.md`) — none at import
- [x] Patch tracking (`ARTEX_PATCH_HISTORY.md`)
- [ ] Commit vendored tree to elevyn.log repo so corresponding source is
      publicly available (awaiting explicit approval — see final report)
- [ ] Any future binary/container distribution must include or offer the
      corresponding source (vendored tree + elevyn sources)

*This document is an engineering compliance record, not legal advice.*
