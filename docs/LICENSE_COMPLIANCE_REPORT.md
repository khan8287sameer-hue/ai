# License Compliance Report (summary)

Full analysis: `docs/ARTEX_LICENSE_COMPLIANCE.md`.

- ARTEX (`third_party/artex/`) is AGPL-3.0; license and copyright notices are
  preserved verbatim. elevyn.log's own code remains MIT.
- The combined application is treated conservatively as an AGPL-covered
  combination for source-availability purposes: the complete corresponding
  source (elevyn.log + vendored ARTEX) must be made available to users,
  including network users of any hosted ARTEX-derived service.
- Remaining step before any binary distribution: commit the vendored tree to
  the elevyn.log repository (awaiting explicit approval). No binaries/images
  of the combined application should be distributed without the source.
- Third-party inventory: `docs/THIRD_PARTY_LICENSES.md`.
