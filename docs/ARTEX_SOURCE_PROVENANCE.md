# ARTEX — Source Provenance

**Date:** 2026-12-30

## Exact source acquired

| Item | Value |
|---|---|
| Repository | `https://github.com/sohelkhan8287sameer-code/ARTEX-ai` (user-owned fork, as instructed; no substitute used) |
| Branch | `main` |
| Commit | `556506c7381546f18a51de9c790569127285cb08` |
| Commit subject | `fix(llmpool): opt-in profile concurrency cap and resilient 429 breaker handling (#2614)` |
| Clone location (audit) | `C:\Users\Lenovo\AppData\Local\Temp\opencode\artex-audit` (full clone incl. `.git` history) |
| Vendored location | `third_party/artex/` in this repository (3,101 files, ~44.8 MB) |
| License | AGPL-3.0 (`third_party/artex/LICENSE`) |
| Module | `github.com/Autumn-27/artex`, Go 1.26.12 |

## Vendoring strategy (chosen)

**Full working-tree copy (`third_party/artex/`), no Git submodule.**

Rationale:

- A submodule would require the upstream GitHub repository to remain available
  at clone time — explicitly against the independence requirement.
- A subtree import preserves history but requires a commit; elevyn.log's
  standing rule is *no commit without explicit user approval*. The vendored
  copy plus this provenance record makes the source independently recoverable
  right now, and the history-preserving conversion is a one-command step at
  approval time (below).
- The audit clone (with complete `.git` history at the exact commit) remains
  on this machine at the temp path above, outside the source tree, until the
  conversion is performed.

## Converting to a history-preserving subtree (at approval time)

```powershell
# 1. Remove the plain copy (content-identical tree; git will re-add it with history)
Remove-Item -Recurse -Force third_party\artex
# 2. Add as subtree from the local audit clone (no network needed)
git fetch "C:\Users\Lenovo\AppData\Local\Temp\opencode\artex-audit" main
git subtree add --prefix=third_party/artex FETCH_HEAD --squash=false
```

If the temp clone is gone by then, re-clone the fork at the exact commit
above (`git clone` + `git checkout 556506c7…`) and subtree-add from that
local path — still no submodule and no runtime upstream dependency.

## Integrity checks

- File count matches the clone's checkout count (3,101).
- No vendored file was modified during import (see `ARTEX_PATCH_HISTORY.md`).
- License file present verbatim at `third_party/artex/LICENSE`.
