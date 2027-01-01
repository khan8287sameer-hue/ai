# OSINT Academy Guide

**Verified:** 2026-12-31
**Module:** `/academy/osint-academy` (advanced, 3 lessons, 26 min)
**APIs:** `/api/osint/investigations`, `/api/osint/entities`, `/api/osint/relationships`, `/api/osint/observations`, `/api/osint/evidence`, `/api/osint/providers`, `/api/osint/collection-jobs`, `/api/osint/audit`
**Tools source:** `GET /api/capabilities/tools`; **Skills source:** `GET /api/capabilities/skills`

## 1. Investigation model

An OSINT investigation is a scoped container for a question. The Academy teaches this record model:

| Record | Purpose |
|---|---|
| Investigation | Scope, authorisation/constraints, question, status, timestamps |
| Entity | Domain, IP, organisation, person, repository, certificate, etc. |
| Relationship | Typed link between entities (for example resolves-to, belongs-to, hosts) |
| Observation | A fact collected from a source, with source and timestamp; separate from inference/unknown |
| Evidence | Preserved artefact with hash/provenance for verification and reporting |
| Provider | Configured data source or enrichment provider |
| Collection job | Bounded collection task/record with audit trail |
| Audit | Append-only trace of OSINT actions for accountability |

Know the difference between **observation** (what a source actually returned), **inference** (an interpretation), and **unknown** (a gap). The lessons and QA fixes specifically require honest JSON handling and evidence provenance in the OSINT UI/API.

## 2. Core workflows

| Workflow | Passive public-source options | Active options (only with explicit authorisation/scope) | Verified limits (2026-12-30 snapshot) |
|---|---|---|---|
| Domain registration | `rdap-lookup`, `whois-rdap` (APIs) | Registrar/portal interaction | Avoid manual PII over-collection |
| DNS records | `dns-lookup` (OS resolver), `nslookup`, `dig` | Zone-transfer attempts only where authorised | `dns-lookup` operational; `amass` not installed |
| IP / ASN | RDAP/WHOIS, local evidence, provider APIs | Scoped network probes | Network recon binaries mostly unavailable |
| Subdomains | `ct-lookup`, `crtsh`, public CT logs | `subfinder`/active enumeration with authorisation | `subfinder`/`httpx-pd` operational in verified snapshot; with ARTEX stopped they become `missing_dependency`; `dnsx` is `missing_dependency` |
| Certificates | `ct-lookup`, `crtsh` | Direct TLS probing where authorised | `openssl`/`testssl` availability varies |
| HTTP surface | `http-headers` (public GET) | `curl`/`nuclei`/web scanners only within scope and approvals | `nuclei` operational in snapshot only with ARTEX; many web scanners not installed/unsupported |
| Repository intelligence | Public repository metadata/API calls | Authenticated repository access only with permission | Avoid secret exposure |
| Document metadata | `file-info` (size/type/hash/text sample) for approved local files | — | `document-metadata-analysis` is wired but **blocked** because `exiftool` is not installed; never claim ExifTool metadata was extracted |
| Threat intelligence | Provider queries (VirusTotal/OTX/AbuseIPDB/MISP/OpenCTI config-dependent) | — | Provider keys/availability not assumed; record provider/verdict/confidence |
| Attack-surface mapping | Combine passive sources; label gaps | Authorised active validation | Report partial maps as partial |

## 3. Passive vs authorised active collection

- **Passive collection** uses public sources/records (RDAP, CT logs, public APIs, local copies) and does not directly interact with the target beyond ordinary public requests.
- **Active collection** sends probes to target infrastructure (DNS enumeration, port/service scanning, web scanning, TLS probing). It requires explicit authorisation, a defined scope, and (where configured) human approval via the approval gateway.
- Never scan beyond authorised scope. Never auto-install binaries. If a tool is `not_installed`, `unsupported`, or `missing_dependency`, report the gap and use an operational fallback or mark the result unknown.
- Skills such as `passive-reconnaissance`, `dns-intelligence`, `certificate-intelligence`, `domain-intelligence`, `ip-intelligence`, `entity-relationship-mapping`, `evidence-verification`, and `intelligence-report-generation` are among the operational workflows. `document-metadata-analysis` and `subdomain-discovery` are wired-but-blocked in the verified snapshot/pending ARTEX runtime; most remaining catalogue entries are pending (`409 skill_not_wired`).

## 4. Evidence handling and reporting

- Preserve provenance (source URL/record, collector/tool, timestamp) and integrity (hash for files/artefacts) before analysis.
- Work on copies for untrusted files; never execute unknown samples on the host.
- Separate facts from hypotheses; cite exact evidence records.
- Reports should state scope, methods, evidence, verified findings, unverified items, gaps, and limitations. Do not present pending skills or unavailable tools as executed.
- The OSINT workspace supports creating investigations and adding entities/observations/evidence; QA fixes verified JSON payload handling and honest error display.

## 5. Commands

```powershell
Invoke-RestMethod http://127.0.0.1:8010/api/osint/investigations | ConvertTo-Json -Depth 5
Invoke-RestMethod http://127.0.0.1:8010/api/osint/evidence | ConvertTo-Json -Depth 5
Invoke-RestMethod http://127.0.0.1:8010/api/osint/audit | ConvertTo-Json -Depth 5
Invoke-RestMethod http://127.0.0.1:8010/api/capabilities/tools | ConvertTo-Json -Depth 3
```

The lesson navigation for OSINT is covered in `LESSON_COVERAGE.md`; the Academy module page also exposes these API paths and related Tools/Agents/ARTEX modules.
