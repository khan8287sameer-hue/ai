# ELEVYN.LOG — OSINT Skill Catalog

**Date:** 2026-12-30
**Status:** Catalog only — **no OSINT skill is marked operational yet.**

## Why nothing is marked operational

The existing Skills engine (`cyber_skills` table, `/skills` page) is the home
for skills; this module does not create a parallel engine. A skill becomes
operational only after (a) its dependencies are installed and detected,
(b) its execution path runs through the Terminal approval gateway, and
(c) at least one real, tested execution produced sourced observations.
Until then, listing it as "operational" would be fabrication.

## Proposed skills (pending dependencies + testing)

| # | Skill | Depends on | OSINT mapping | Status |
|---|---|---|---|---|
| 1 | Domain Intelligence | RDAP/WHOIS web endpoints (no binary) | Investigation → observations | Pending implementation |
| 2 | Passive Reconnaissance | CT logs (crt.sh), public DNS | Passive jobs only | Pending implementation |
| 3 | DNS Intelligence | `nslookup` (present) via approval gateway | A/AAAA/MX/NS/TXT/CNAME/SOA observations | Pending implementation |
| 4 | Subdomain Discovery | Subfinder/Amass (not installed) or CT sources | Passive only; no brute force by default | Blocked: tool not installed |
| 5 | Certificate Intelligence | crt.sh / CT logs (web) | Certificate entities + relationships | Pending implementation |
| 6 | IP Intelligence | RDAP web endpoints | IP entities | Pending implementation |
| 7 | ASN Intelligence | RDAP/BGP public sources | ASN entities | Pending implementation |
| 8 | Technology Fingerprinting | Public HTTP metadata via approval-gated curl (present) | Technology entities | Pending implementation |
| 9 | Attack Surface Inventory | Aggregation of entities (internal) | Entity list/report | Pending implementation |
| 10 | Public Repository Intelligence | GitHub public API via configured provider | Repository entities | Pending implementation |
| 11 | Historical Website Analysis | Internet Archive Wayback CDX (web) | Historical observations | Pending implementation |
| 12 | Document Metadata Analysis | Local parsers (pypdf/python-docx already used by RAG) | Local-only; no uploads | Pending implementation |
| 13 | Threat Intelligence Enrichment | Configured providers (VirusTotal, AbuseIPDB, OTX, urlscan…) | Needs user API keys in Secrets Vault | Blocked: no keys configured |
| 14 | IOC Correlation | Internal graph queries | Relationships | Pending implementation |
| 15 | Public Source Verification | Cross-source observation comparison | Verification states | Pending implementation |
| 16 | Entity Relationship Mapping | Relationships API (implemented) | Graph edges with evidence | Data layer ready |
| 17 | Intelligence Gap Analysis | Internal (missing observation types) | Dashboard/reporting | Pending implementation |
| 18 | Confidence Assessment | Observation confidence fields (implemented) | Reporting | Data layer ready |
| 19 | Cross-Source Correlation | Multiple sources per entity | Verification/conflict flags | Pending implementation |
| 20 | Intelligence Report Generation | Evidence/export APIs | Reports | Pending implementation |

## Skill Record Shape (when implemented)

Each skill, when registered in `cyber_skills`, must include: unique skill_id,
name, category (`osint_threat_intel`), objective, required_tools (detected
status), required_permissions, input/output schemas, execution workflow through
the approval gateway, safety boundaries (passive default, scope validation),
validation criteria, and test status. Skills must never invent observations:
every output row traces to a collector run or a named public source.
