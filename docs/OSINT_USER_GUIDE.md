# ELEVYN.LOG — OSINT User Guide

**Date:** 2026-12-30

## Opening the OSINT Centre

Start elevyn.log (`.\start-elevyn.ps1`), then open **OSINT** in the left sidebar
(Security group) or go directly to `http://localhost:3000/osint`.

## Dashboard tab

Shows real counts from your local database: investigations, active/pending
investigations, entities, observations, evidence items, and pending collection
jobs. If the numbers are zero, that is the honest state — nothing is simulated.

## Creating an investigation

1. **Investigations → New Investigation.**
2. Enter a name and target (e.g. `example.com`), target type (domain, ip, asn,
   organization, repository, url, certificate_fingerprint, hash_ioc).
3. Leave the type as **Passive** unless you have explicit authorization for
   active validation. Passive is the default.
4. Click an investigation card/row to open its detail dialog (target, mode,
   authorization status, scope definition).

Creating an investigation does **not** scan anything. Authorization is recorded
separately (`authorization_status` starts at `pending`) — entering a target
never implies you own it.

## Entities and relationships

- **Entities tab:** add discovered assets for the selected investigation
  (domain, subdomain, ip, asn, organization, repository, certificate, url, ioc,
  technology, public_source). Duplicates for the same investigation/type/value
  are rejected (409).
- **Relationships tab:** link two entities with a relationship type
  (e.g. `resolves_to`), a confidence level, and a source/evidence reference.
  Relationships are only as trustworthy as their recorded source — there is no
  name-similarity guessing.

## Observations and Evidence Vault

- **Observations** list raw/normalized collector results with source, collector,
  confidence, verification status, and timestamps (API-created; the UI lists
  them read-only for now).
- **Evidence Vault** lists verified evidence items with SHA-256 content hashes,
  collector provenance, and verification state. Evidence is append-only through
  the API; entries are never silently overwritten.

## Providers

Register OSINT data providers (VirusTotal, Shodan, AbuseIPDB, AlienVault OTX,
urlscan.io, crt.sh, Internet Archive, …) with a display name, type, and base
URL. **API keys are never typed into OSINT fields** — store them in
**AI Providers → Secrets Vault** and reference the vault secret name. Rate
limits and health status are tracked per provider.

## Audit Log

Every management action you record appears in the Audit Log tab with actor,
action, decision (allow/deny/require_approval), target, and timestamp.

## Collection jobs (API)

Jobs are created and authorized through the API (`/api/osint/collection-jobs`).
Passive jobs start as `pending`. Active jobs on investigations without
authorization are parked awaiting approval and `authorization_granted = 0`;
they never execute automatically. Execution of external tools (when wired)
goes through the Terminal approval gateway like every other command in
elevyn.log.

## Privacy reminders

- Everything stays on your machine (`127.0.0.1` backend, local SQLite).
- No external calls happen unless you configure a provider and explicitly run
  a collection.
- Do not enter targets you are not authorized to assess. Passive OSINT still
  requires a lawful basis.
