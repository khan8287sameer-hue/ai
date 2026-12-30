# ARTEX — Patch History

Local modifications to vendored ARTEX source (`third_party/artex/`).
Policy: every change to a vendored file gets a row here **before** it lands;
elevyn.log-side integration code lives outside the vendored tree and is not
listed here.

| Date | File(s) | Change | Reason | Upstream alignment |
|---|---|---|---|---|
| 2026-12-30 | — (import) | Vendored complete fork tree at `556506c7…` unmodified (`.git/` excluded from working-tree copy; history conversion documented in `ARTEX_SOURCE_PROVENANCE.md`) | Initial acquisition | Exact upstream fork content |
| 2026-12-30 | `Dockerfile` (runtime stage, after `COPY skills/`) | Added `RUN chmod -R go-w /app/skills` with explanatory comment | Windows/Docker-Desktop build contexts materialize copied files group/other-writable; ARTEX's fail-closed isolation self-test then refuses startup ("writable by others"). Stripping group/other write restores the intended read-only skill entries without weakening isolation. Verified live: server starts, `/api/health` → `{"ok":true}` | Local-only compliance patch; upstream Linux builds unaffected (files already ≤755 there). Candidate for upstreaming. |

No other local patches have been applied. Future patches must include:
file list, rationale, security impact, and whether the patch should be
upstreamed or kept local-only.
