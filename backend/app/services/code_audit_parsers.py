"""Pure parsers and normalizers for code security audit tool outputs.

Every function in this module is side-effect free: it takes the raw JSON text
produced by a real tool (Bandit, Semgrep, Gitleaks, pip-audit, npm audit or
Trivy) and returns a list of normalized finding dictionaries with the columns
used by ``code_scan_findings``. Nothing is fabricated: when a tool reports no
findings (or an empty report) the parsers return ``[]``; malformed output
raises ``ValueError`` so the caller can record an honest tool error.

Secret hygiene
--------------
Gitleaks and Trivy secret findings carry the raw secret in their output. The
parsers never copy ``Secret``/``Match`` values or source code lines containing
secrets into the normalized finding: those fields are replaced with
``[REDACTED]`` and any occurrence of the secret value is scrubbed from every
other string field before returning.
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, Iterable, List, Optional, Sequence

SEVERITIES = ("info", "low", "medium", "high", "critical")
SEVERITY_RANK = {name: index for index, name in enumerate(SEVERITIES)}

_SEVERITY_MAP = {
    "critical": "critical",
    "crit": "critical",
    "high": "high",
    "error": "high",
    "severe": "high",
    "medium": "medium",
    "moderate": "medium",
    "warning": "medium",
    "warn": "medium",
    "med": "medium",
    "low": "low",
    "minor": "low",
    "info": "info",
    "informational": "info",
    "unknown": "info",
    "none": "info",
}

_CWE_RE = re.compile(r"CWE-\d+", re.IGNORECASE)
_CVE_RE = re.compile(r"CVE-\d{4}-\d{4,}", re.IGNORECASE)
_GHSA_RE = re.compile(r"GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}", re.IGNORECASE)

_ASSIGN_SECRET_RE = re.compile(
    r"(?i)\b("
    r"[A-Za-z0-9_]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|"
    r"access[_-]?key|private[_-]?key|client[_-]?secret|credential)"
    r"[A-Za-z0-9_]*)"
    r"(\s*[:=]\s*)"
    r"(\"[^\"]*\"|'[^']*'|[^\s,;#]+)"
)

_KNOWN_TOKEN_PATTERNS = (
    (re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"), "[REDACTED_SLACK_TOKEN]"),
    (re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b"), "[REDACTED_GOOGLE_KEY]"),
    (
        re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"),
        "[REDACTED_JWT]",
    ),
)

_REDACTED = "[REDACTED]"


# ---------------------------------------------------------------------------
# Generic helpers
# ---------------------------------------------------------------------------


def normalize_severity(value: Any) -> str:
    """Map a tool-specific severity label to the five-level schema scale."""
    if value is None:
        return "medium"
    key = str(value).strip().lower()
    return _SEVERITY_MAP.get(key, "medium")


def make_fingerprint(
    tool: str,
    rule_id: str = "",
    *,
    file_path: str = "",
    line: Optional[int] = None,
    package_name: str = "",
    package_version: str = "",
    cve: str = "",
    extra: str = "",
) -> str:
    """Deterministic 24-hex-char fingerprint for a normalized finding."""
    normalized_file = str(file_path or "").replace("\\", "/").strip()
    parts = [
        str(tool or "").strip().lower(),
        str(rule_id or "").strip(),
        normalized_file,
        "" if line is None else str(line),
        str(package_name or "").strip().lower(),
        str(package_version or "").strip(),
        str(cve or "").strip().upper(),
        str(extra or "").strip(),
    ]
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:24]


def load_json_lenient(text: str) -> Any:
    """Parse JSON from tool output that may contain BOM or trailing warnings.

    The terminal gateway combines stdout and stderr, so a tool may emit valid
    JSON on stdout followed by warnings on stderr. ``json.JSONDecoder.raw_decode``
    from the first JSON object/array start recovers the payload; if even the
    leading JSON is truncated the function raises ``ValueError``.
    """
    if text is None:
        raise ValueError("Tool produced no output.")
    cleaned = str(text).lstrip("\ufeff").strip()
    if not cleaned:
        raise ValueError("Tool produced empty output.")
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    decoder = json.JSONDecoder()
    for index, char in enumerate(cleaned):
        if char in "{[":
            try:
                obj, _end = decoder.raw_decode(cleaned, index)
                return obj
            except json.JSONDecodeError:
                continue
    raise ValueError("Could not parse JSON from tool output.")


def redact_inline_secrets(text: Any) -> str:
    """Scrub credential-like assignments and known token formats from text."""
    if text is None:
        return ""
    redacted = str(text)
    redacted = _ASSIGN_SECRET_RE.sub(r"\1\2" + _REDACTED, redacted)
    for pattern, replacement in _KNOWN_TOKEN_PATTERNS:
        redacted = pattern.sub(replacement, redacted)
    return redacted


def _rewrite_strings(value: Any, transform) -> Any:
    if isinstance(value, str):
        return transform(value)
    if isinstance(value, list):
        return [_rewrite_strings(item, transform) for item in value]
    if isinstance(value, dict):
        return {str(key): _rewrite_strings(item, transform) for key, item in value.items()}
    return value


def _sanitize_against_values(value: Any, secrets: Sequence[str]) -> Any:
    """Replace explicit secret values (and credential assignments) everywhere."""
    needles = [s for s in secrets if isinstance(s, str) and len(s) >= 3]
    needles.sort(key=len, reverse=True)

    def _clean(text: str) -> str:
        cleaned = text
        for needle in needles:
            if needle in cleaned:
                cleaned = cleaned.replace(needle, _REDACTED)
        return redact_inline_secrets(cleaned)

    return _rewrite_strings(value, _clean)


def _int_or_none(value: Any) -> Optional[int]:
    try:
        if value is None or isinstance(value, bool):
            return None
        return int(value)
    except (TypeError, ValueError):
        return None


def _relativize(path: Any, project_root: Optional[str]) -> str:
    """Normalize a reported path and make it relative to the project root."""
    if not path:
        return ""
    raw = str(path).strip()
    if not raw:
        return ""
    normalized = raw.replace("\\", "/")
    if project_root:
        root = str(project_root).replace("\\", "/").rstrip("/")
        if root:
            low_path = normalized.lower()
            low_root = root.lower()
            if low_path == low_root:
                return "."
            if low_path.startswith(low_root + "/"):
                return normalized[len(root) + 1 :]
    return normalized


def _extract_cwes(value: Any) -> List[str]:
    found: List[str] = []

    def _scan(item: Any) -> None:
        if item is None:
            return
        if isinstance(item, (list, tuple, set)):
            for sub in item:
                _scan(sub)
            return
        if isinstance(item, dict):
            _scan(item.get("id"))
            _scan(item.get("cwe"))
            _scan(item.get("value"))
            return
        for match in _CWE_RE.findall(str(item)):
            normalized = match.upper()
            if normalized not in found:
                found.append(normalized)

    _scan(value)
    return found


def _extract_cve(value: Any) -> str:
    values: List[str] = []

    def _scan(item: Any) -> None:
        if item is None:
            return
        if isinstance(item, (list, tuple, set)):
            for sub in item:
                _scan(sub)
            return
        if isinstance(item, dict):
            for sub in item.values():
                _scan(sub)
            return
        match = _CVE_RE.search(str(item))
        if match:
            values.append(match.group(0).upper())

    _scan(value)
    return values[0] if values else ""


def _first_line(text: str, limit: int = 160) -> str:
    line = ""
    for candidate in str(text or "").splitlines():
        stripped = candidate.strip()
        if stripped:
            line = stripped
            break
    if len(line) > limit:
        return line[: limit - 1].rstrip() + "\u2026"
    return line


def _base_finding(**overrides: Any) -> Dict[str, Any]:
    finding: Dict[str, Any] = {
        "fingerprint": "",
        "tool": "",
        "rule_id": "",
        "category": "sast",
        "severity": "medium",
        "title": "",
        "description": "",
        "file_path": "",
        "line_start": None,
        "line_end": None,
        "package_name": "",
        "package_version": "",
        "fixed_version": "",
        "cwe": "",
        "cve": "",
        "remediation": "",
        "raw": {},
    }
    finding.update(overrides)
    return finding


# ---------------------------------------------------------------------------
# Bandit
# ---------------------------------------------------------------------------

_BANDIT_REMEDIATION = {
    "B101": "Avoid assert statements in production code; use explicit checks and raise exceptions.",
    "B102": "Avoid exec(); refactor to explicit code paths.",
    "B103": "Restrict file permissions instead of disabling permission checks.",
    "B104": "Bind servers to a specific interface (e.g. 127.0.0.1) instead of all interfaces.",
    "B105": "Move hardcoded passwords out of source code into environment variables or a secrets manager and rotate the exposed credential.",
    "B106": "Move hardcoded passwords out of function defaults into a secrets manager and rotate the credential.",
    "B107": "Move hardcoded passwords out of function defaults into a secrets manager and rotate the credential.",
    "B108": "Avoid predictable temporary file paths; use the tempfile module.",
    "B110": "Do not silently ignore exceptions in try/except/pass; handle or log the error.",
    "B112": "Do not silently continue past exceptions; handle or log the error.",
    "B301": "Avoid pickle on untrusted data; use JSON or another safe serialization format.",
    "B302": "Avoid marshal on untrusted data; use JSON or another safe serialization format.",
    "B303": "Use a strong hash such as SHA-256 via hashlib; avoid MD5/SHA1 for security purposes.",
    "B304": "Use modern authenticated ciphers (e.g. AES-GCM) instead of insecure ciphers.",
    "B307": "Avoid eval(); use ast.literal_eval or explicit parsing instead.",
    "B310": "Validate URLs before opening them and restrict allowed schemes.",
    "B311": "Use the secrets module for security-sensitive randomness.",
    "B314": "Use defusedxml to parse untrusted XML.",
    "B321": "Use FTPS or SFTP instead of plain FTP.",
    "B324": "Use SHA-256 or stronger for security-sensitive hashing.",
    "B501": "Enable TLS certificate verification (verify=True).",
    "B506": "Avoid yaml.load(); use yaml.safe_load() instead.",
    "B602": "Avoid shell=True; pass an argument list to subprocess and validate all inputs.",
    "B603": "Pass a validated argument list to subprocess without shell expansion.",
    "B604": "Do not pass untrusted input directly to shell commands.",
    "B605": "Avoid os.system(); use subprocess with an argument list.",
    "B607": "Use an absolute executable path or validate PATH resolution.",
    "B608": "Use parameterized queries instead of string-built SQL.",
    "B610": "Avoid Django RawSQL with untrusted input.",
    "B701": "Enable Jinja2 autoescaping.",
}

_BANDIT_FALLBACK_REMEDIATION = (
    "Review the flagged code and apply the Bandit recommendation; see raw finding details for the rule reference."
)


def _bandit_remediation(test_id: str) -> str:
    return _BANDIT_REMEDIATION.get(test_id, _BANDIT_FALLBACK_REMEDIATION)


def parse_bandit_json(text: str, project_root: Optional[str] = None) -> List[Dict[str, Any]]:
    """Normalize Bandit ``-f json`` output."""
    data = load_json_lenient(text)
    if not isinstance(data, dict):
        raise ValueError("Bandit output is not a JSON object.")
    results = data.get("results", [])
    if results is None:
        results = []
    if not isinstance(results, list):
        raise ValueError("Bandit output has no results list.")

    findings: List[Dict[str, Any]] = []
    for item in results:
        if not isinstance(item, dict):
            continue
        test_id = str(item.get("test_id") or item.get("test_name") or "B000")
        test_name = str(item.get("test_name") or test_id)
        filename = _relativize(item.get("filename") or "", project_root)
        line_number = _int_or_none(item.get("line_number"))
        line_range = item.get("line_range")
        if isinstance(line_range, list) and line_range:
            end_values = [v for v in (_int_or_none(entry) for entry in line_range) if v is not None]
            line_end = max(end_values) if end_values else line_number
        else:
            line_end = line_number

        cwe_obj = item.get("issue_cwe")
        cwe_id: Optional[int] = None
        if isinstance(cwe_obj, dict):
            cwe_id = _int_or_none(cwe_obj.get("id"))
        elif isinstance(cwe_obj, (int, str)):
            cwe_id = _int_or_none(cwe_obj)
        cwe = f"CWE-{cwe_id}" if cwe_id else ""

        severity = normalize_severity(item.get("issue_severity"))
        title = redact_inline_secrets(test_name.replace("_", " ")).strip() or test_id
        issue_text = redact_inline_secrets(str(item.get("issue_text") or "")).strip()
        description = issue_text or title

        raw: Dict[str, Any] = {
            "test_id": test_id,
            "test_name": test_name,
            "issue_severity": item.get("issue_severity"),
            "issue_confidence": item.get("issue_confidence"),
            "filename": filename,
            "line_number": line_number,
            "line_range": line_range if isinstance(line_range, list) else [],
            "more_info": item.get("more_info"),
        }
        if cwe:
            raw["issue_cwe"] = {"id": cwe_id, "link": f"https://cwe.mitre.org/data/definitions/{cwe_id}.html"}
        code_text = item.get("code")
        if code_text:
            raw["code"] = redact_inline_secrets(str(code_text))[:2000]

        findings.append(
            _base_finding(
                fingerprint=make_fingerprint("bandit", test_id, file_path=filename, line=line_number),
                tool="bandit",
                rule_id=test_id,
                category="sast",
                severity=severity,
                title=title,
                description=description,
                file_path=filename,
                line_start=line_number,
                line_end=line_end,
                cwe=cwe,
                remediation=_bandit_remediation(test_id),
                raw=raw,
            )
        )
    return findings


# ---------------------------------------------------------------------------
# Semgrep
# ---------------------------------------------------------------------------


def parse_semgrep_json(text: str, project_root: Optional[str] = None) -> List[Dict[str, Any]]:
    """Normalize Semgrep ``--json`` output."""
    data = load_json_lenient(text)
    if not isinstance(data, dict):
        raise ValueError("Semgrep output is not a JSON object.")
    results = data.get("results", [])
    if results is None:
        results = []
    if not isinstance(results, list):
        raise ValueError("Semgrep output has no results list.")

    findings: List[Dict[str, Any]] = []
    for item in results:
        if not isinstance(item, dict):
            continue
        check_id = str(item.get("check_id") or "semgrep")
        extra = item.get("extra") if isinstance(item.get("extra"), dict) else {}
        path = _relativize(item.get("path") or "", project_root)
        start = item.get("start") if isinstance(item.get("start"), dict) else {}
        end = item.get("end") if isinstance(item.get("end"), dict) else {}
        line_start = _int_or_none(start.get("line"))
        line_end = _int_or_none(end.get("line")) or line_start

        metadata = extra.get("metadata") if isinstance(extra.get("metadata"), dict) else {}
        message = redact_inline_secrets(str(extra.get("message") or "")).strip()
        title = _first_line(message, 160) or check_id.split(".")[-1].replace("-", " ").replace("_", " ")
        description = message or title
        severity = normalize_severity(extra.get("severity"))
        cwes = _extract_cwes(metadata.get("cwe"))
        if not cwes:
            # Some rules encode the CWE in the rule id.
            cwes = _extract_cwes(check_id)
        cwe = ", ".join(cwes)
        lines_text = redact_inline_secrets(str(extra.get("lines") or ""))
        fix_text = redact_inline_secrets(str(extra.get("fix") or "")).strip()
        remediation = fix_text or "Review the flagged code and follow the rule guidance."

        raw: Dict[str, Any] = {
            "check_id": check_id,
            "path": path,
            "start": {"line": line_start, "col": _int_or_none(start.get("col"))},
            "end": {"line": line_end, "col": _int_or_none(end.get("col"))},
            "severity": extra.get("severity"),
            "message": message,
            "metadata": _sanitize_against_values(metadata, []),
            "is_ignored": bool(extra.get("is_ignored", False)),
        }
        if lines_text:
            raw["lines"] = lines_text[:2000]
        if fix_text:
            raw["fix"] = fix_text[:2000]

        findings.append(
            _base_finding(
                fingerprint=make_fingerprint("semgrep", check_id, file_path=path, line=line_start),
                tool="semgrep",
                rule_id=check_id,
                category="sast",
                severity=severity,
                title=title,
                description=description,
                file_path=path,
                line_start=line_start,
                line_end=line_end,
                cwe=cwe,
                remediation=remediation,
                raw=raw,
            )
        )
    return findings


# ---------------------------------------------------------------------------
# Gitleaks
# ---------------------------------------------------------------------------

_GITLEAKS_REMEDIATION = (
    "Remove the secret from the repository, rotate it immediately, and load credentials "
    "from environment variables or a secrets manager. Purge it from version history if committed."
)


def parse_gitleaks_json(text: str, project_root: Optional[str] = None) -> List[Dict[str, Any]]:
    """Normalize Gitleaks JSON report output. Secret values are never retained."""
    if text is None:
        return []
    cleaned = str(text).lstrip("\ufeff").strip()
    if not cleaned:
        return []
    data = load_json_lenient(cleaned)
    if data is None:
        return []
    if isinstance(data, dict):
        # Be tolerant of wrappers, though gitleaks v8 emits a top-level array.
        data = data.get("findings") or data.get("Findings") or data.get("leaks") or []
    if not isinstance(data, list):
        raise ValueError("Gitleaks output is not a JSON array of findings.")

    findings: List[Dict[str, Any]] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        rule_id = str(item.get("RuleID") or item.get("RuleId") or "gitleaks")
        description_text = str(item.get("Description") or rule_id)
        file_path = _relativize(item.get("File") or item.get("SymlinkFile") or "", project_root)
        line_start = _int_or_none(item.get("StartLine"))
        line_end = _int_or_none(item.get("EndLine")) or line_start
        secret_value = str(item.get("Secret") or "")
        match_value = str(item.get("Match") or "")
        secret_needles = [value for value in (secret_value, match_value) if value and len(value) >= 3]

        title = redact_inline_secrets(description_text).strip() or f"Hardcoded secret ({rule_id})"
        description = (
            f"{redact_inline_secrets(description_text)}. Gitleaks rule '{rule_id}' matched a "
            "credential; the secret value is redacted."
        )
        raw: Dict[str, Any] = {
            "RuleID": rule_id,
            "Description": description_text,
            "File": file_path,
            "StartLine": line_start,
            "EndLine": line_end,
            "StartColumn": _int_or_none(item.get("StartColumn")),
            "EndColumn": _int_or_none(item.get("EndColumn")),
            "Entropy": item.get("Entropy"),
            "Tags": item.get("Tags") if isinstance(item.get("Tags"), list) else [],
            "Fingerprint": item.get("Fingerprint"),
            "Commit": item.get("Commit") or "",
            "Link": item.get("Link") or "",
            "Secret": _REDACTED if secret_value else "",
            "Match": _REDACTED if match_value else "",
        }
        raw = _sanitize_against_values(raw, secret_needles)
        # Guarantee the explicit secret fields are placeholders.
        raw["Secret"] = _REDACTED if secret_value else ""
        raw["Match"] = _REDACTED if match_value else ""
        title = _sanitize_against_values(title, secret_needles)
        description = _sanitize_against_values(description, secret_needles)

        findings.append(
            _base_finding(
                fingerprint=make_fingerprint("gitleaks", rule_id, file_path=file_path, line=line_start),
                tool="gitleaks",
                rule_id=rule_id,
                category="secrets",
                severity="high",
                title=title,
                description=description,
                file_path=file_path,
                line_start=line_start,
                line_end=line_end,
                cwe="CWE-798",
                remediation=_GITLEAKS_REMEDIATION,
                raw=raw,
            )
        )
    return findings


# ---------------------------------------------------------------------------
# pip-audit
# ---------------------------------------------------------------------------


def parse_pip_audit_json(text: str, project_root: Optional[str] = None) -> List[Dict[str, Any]]:
    """Normalize pip-audit ``--format json`` output (v1 list or v2 object)."""
    data = load_json_lenient(text)
    if isinstance(data, dict):
        dependencies = data.get("dependencies")
    elif isinstance(data, list):
        dependencies = data
    else:
        raise ValueError("pip-audit output has an unexpected shape.")
    if dependencies is None:
        dependencies = []
    if not isinstance(dependencies, list):
        raise ValueError("pip-audit output has no dependencies list.")

    findings: List[Dict[str, Any]] = []
    for dependency in dependencies:
        if not isinstance(dependency, dict):
            continue
        name = str(dependency.get("name") or "").strip()
        version = str(dependency.get("version") or "").strip()
        vulns = dependency.get("vulns")
        if vulns is None:
            vulns = dependency.get("vulnerabilities")
        if not isinstance(vulns, list):
            continue
        for vuln in vulns:
            if not isinstance(vuln, dict):
                continue
            vuln_id = str(vuln.get("id") or "PIP-AUDIT")
            aliases = [str(alias) for alias in (vuln.get("aliases") or []) if alias]
            fix_versions = [str(fix) for fix in (vuln.get("fix_versions") or []) if fix]
            cve = next((alias.upper() for alias in aliases if _CVE_RE.fullmatch(alias.strip())), "")
            if not cve and _CVE_RE.fullmatch(vuln_id.strip()):
                cve = vuln_id.upper()
            description_text = redact_inline_secrets(str(vuln.get("description") or "")).strip()
            description = description_text or f"{vuln_id} affects {name} {version}."
            fixed_version = ", ".join(fix_versions)
            if fix_versions:
                remediation = f"Upgrade {name} to {fixed_version}."
            else:
                remediation = (
                    f"No fixed version is listed for {vuln_id}; remove, replace or otherwise mitigate "
                    f"{name} {version}."
                )
            title = f"Vulnerable dependency {name} {version}".strip()
            raw: Dict[str, Any] = {
                "id": vuln_id,
                "aliases": aliases,
                "fix_versions": fix_versions,
                "dependency": {"name": name, "version": version},
                "description": description_text[:1500],
            }
            findings.append(
                _base_finding(
                    fingerprint=make_fingerprint(
                        "pip-audit",
                        vuln_id,
                        package_name=name,
                        package_version=version,
                        cve=cve,
                    ),
                    tool="pip-audit",
                    rule_id=vuln_id,
                    category="dependency",
                    # pip-audit does not report severity; treat known vulnerable
                    # packages as high until triaged.
                    severity="high",
                    title=f"{title}: {vuln_id}",
                    description=description,
                    package_name=name,
                    package_version=version,
                    fixed_version=fixed_version,
                    cve=cve,
                    remediation=remediation,
                    raw=raw,
                )
            )
    return findings


# ---------------------------------------------------------------------------
# npm audit
# ---------------------------------------------------------------------------


def _rule_from_url(url: str) -> str:
    if not url:
        return ""
    match = _GHSA_RE.search(url)
    if match:
        return match.group(0).upper()
    tail = url.rstrip("/").rsplit("/", 1)[-1]
    return tail if tail and len(tail) <= 64 else ""


def _npm_remediation(name: str, fix: Any) -> str:
    if isinstance(fix, dict):
        version = fix.get("version")
        target = fix.get("name") or name
        if version:
            note = f"Upgrade {target} to {version}"
            if fix.get("isSemVerMajor"):
                note += " (semver-major change)."
            else:
                note += "."
            return note
    if fix is True:
        return "Run npm audit fix to apply the available update."
    return f"Update {name} to a patched version; no automatic fix was reported by npm."


def _parse_npm_v2(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    findings: List[Dict[str, Any]] = []
    vulnerabilities = data.get("vulnerabilities")
    if not isinstance(vulnerabilities, dict):
        return findings
    for pkg_key, entry in vulnerabilities.items():
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("name") or pkg_key)
        via = entry.get("via") if isinstance(entry.get("via"), list) else []
        advisories = [item for item in via if isinstance(item, dict)]
        fix = entry.get("fixAvailable")
        range_text = str(entry.get("range") or "")
        entry_severity = normalize_severity(entry.get("severity"))

        if not advisories:
            via_names = [str(item) for item in via if isinstance(item, str)]
            title = f"Vulnerable package {name}"
            rule_id = "npm-audit"
            description = (
                f"npm audit reports {name} ({range_text or 'unknown range'}) as {entry.get('severity') or 'vulnerable'}"
                + (f" via {', '.join(via_names)}." if via_names else ".")
            )
            raw = {
                "name": name,
                "severity": entry.get("severity"),
                "range": range_text,
                "isDirect": bool(entry.get("isDirect")),
                "fixAvailable": fix,
                "nodes": entry.get("nodes") or [],
                "via": via_names,
            }
            findings.append(
                _base_finding(
                    fingerprint=make_fingerprint("npm", rule_id, package_name=name, extra=range_text),
                    tool="npm",
                    rule_id=rule_id,
                    category="dependency",
                    severity=entry_severity,
                    title=title,
                    description=description,
                    remediation=_npm_remediation(name, fix),
                    raw=raw,
                )
            )
            continue

        for advisory in advisories:
            title = str(advisory.get("title") or f"Vulnerable package {name}")
            url = str(advisory.get("url") or "")
            rule_id = _rule_from_url(url) or str(advisory.get("source") or "npm-audit")
            advisory_severity = normalize_severity(advisory.get("severity") or entry.get("severity") or entry_severity)
            cwe_list = _extract_cwes(advisory.get("cwe"))
            cwe = ", ".join(cwe_list)
            cve = _extract_cve(advisory.get("cves") or advisory.get("cve"))
            description = (
                f"{title} affects {name} (vulnerable range: {advisory.get('range') or range_text or 'unknown'})."
                + (f" Advisory: {url}" if url else "")
            )
            raw = {
                "name": name,
                "severity": advisory.get("severity") or entry.get("severity"),
                "range": range_text,
                "isDirect": bool(entry.get("isDirect")),
                "advisory": {
                    "source": advisory.get("source"),
                    "title": title,
                    "url": url,
                    "cwe": advisory.get("cwe"),
                    "cvss": advisory.get("cvss"),
                    "range": advisory.get("range"),
                },
                "fixAvailable": fix,
                "nodes": entry.get("nodes") or [],
            }
            findings.append(
                _base_finding(
                    fingerprint=make_fingerprint(
                        "npm", rule_id, package_name=name, cve=cve, extra=url
                    ),
                    tool="npm",
                    rule_id=rule_id,
                    category="dependency",
                    severity=advisory_severity,
                    title=title,
                    description=description,
                    cwe=cwe,
                    cve=cve,
                    remediation=_npm_remediation(name, fix),
                    raw=raw,
                )
            )
    return findings


def _parse_npm_v1(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    findings: List[Dict[str, Any]] = []
    advisories = data.get("advisories")
    if not isinstance(advisories, dict):
        return findings
    for adv_key, advisory in advisories.items():
        if not isinstance(advisory, dict):
            continue
        name = str(advisory.get("module_name") or advisory.get("name") or adv_key)
        title = str(advisory.get("title") or f"Vulnerable package {name}")
        severity = normalize_severity(advisory.get("severity"))
        url = str(advisory.get("url") or "")
        rule_id = _rule_from_url(url) or f"npm-{advisory.get('id') or adv_key}"
        cwe = ", ".join(_extract_cwes(advisory.get("cwe")))
        cve = _extract_cve(advisory.get("cves") or advisory.get("cve"))
        package_version = ""
        raw_findings = advisory.get("findings")
        if isinstance(raw_findings, list):
            for entry in raw_findings:
                if isinstance(entry, dict) and entry.get("version"):
                    package_version = str(entry.get("version"))
                    break
        vulnerable_range = str(advisory.get("vulnerable_versions") or advisory.get("range") or "")
        patched_range = str(advisory.get("patched_versions") or "")
        fixed_version = patched_range if patched_range and patched_range != "<0.0.0" else ""
        recommendation = str(advisory.get("recommendation") or "").strip()
        remediation = recommendation or (
            f"Upgrade {name} to a patched version ({patched_range})."
            if fixed_version
            else f"Update {name} to a patched version; no automatic fix was reported by npm."
        )
        description = (
            f"{title} affects {name} {package_version} (vulnerable range: {vulnerable_range or 'unknown'})."
            + (f" Advisory: {url}" if url else "")
        )
        raw = {
            "id": advisory.get("id") or adv_key,
            "module_name": name,
            "title": title,
            "severity": advisory.get("severity"),
            "cwe": advisory.get("cwe"),
            "cves": advisory.get("cves") or [],
            "vulnerable_versions": vulnerable_range,
            "patched_versions": patched_range,
            "findings": raw_findings or [],
            "url": url,
        }
        findings.append(
            _base_finding(
                fingerprint=make_fingerprint(
                    "npm",
                    rule_id,
                    package_name=name,
                    package_version=package_version,
                    cve=cve,
                    extra=url or adv_key,
                ),
                tool="npm",
                rule_id=rule_id,
                category="dependency",
                severity=severity,
                title=title,
                description=description,
                package_name=name,
                package_version=package_version,
                fixed_version=fixed_version,
                cwe=cwe,
                cve=cve,
                remediation=remediation,
                raw=raw,
            )
        )
    return findings


def parse_npm_audit_json(text: str, project_root: Optional[str] = None) -> List[Dict[str, Any]]:
    """Normalize ``npm audit --json`` output (auditReportVersion 2 and legacy v1)."""
    data = load_json_lenient(text)
    if not isinstance(data, dict):
        raise ValueError("npm audit output is not a JSON object.")
    if isinstance(data.get("vulnerabilities"), dict):
        return _parse_npm_v2(data)
    if isinstance(data.get("advisories"), dict):
        return _parse_npm_v1(data)
    if isinstance(data.get("error"), dict):
        error = data["error"]
        summary = error.get("summary") or error.get("code") or "unknown npm audit error"
        raise ValueError(f"npm audit error: {summary}")
    if data.get("auditReportVersion") is not None and not data.get("vulnerabilities"):
        return []
    raise ValueError("Unrecognized npm audit JSON output.")


# ---------------------------------------------------------------------------
# Trivy
# ---------------------------------------------------------------------------

_TRIVY_SECRET_REMEDIATION = (
    "Remove the secret from source control, rotate it immediately, and load credentials from "
    "environment variables or a secrets manager."
)


def parse_trivy_json(text: str, project_root: Optional[str] = None) -> List[Dict[str, Any]]:
    """Normalize ``trivy fs --format json`` output (vulnerabilities, secrets, misconfigurations)."""
    data = load_json_lenient(text)
    if not isinstance(data, dict):
        raise ValueError("Trivy output is not a JSON object.")
    results = data.get("Results", data.get("results", []))
    if results is None:
        results = []
    if not isinstance(results, list):
        raise ValueError("Trivy output has no Results list.")

    findings: List[Dict[str, Any]] = []
    for block in results:
        if not isinstance(block, dict):
            continue
        target = _relativize(block.get("Target") or "", project_root)
        target_class = str(block.get("Class") or "")
        target_type = str(block.get("Type") or "")

        # --- Vulnerable dependencies -------------------------------------
        vulnerabilities = block.get("Vulnerabilities") or []
        if isinstance(vulnerabilities, list):
            for vuln in vulnerabilities:
                if not isinstance(vuln, dict):
                    continue
                vuln_id = str(vuln.get("VulnerabilityID") or "TRIVY")
                pkg_name = str(vuln.get("PkgName") or "")
                installed = str(vuln.get("InstalledVersion") or "")
                fixed = str(vuln.get("FixedVersion") or "")
                severity = normalize_severity(vuln.get("Severity"))
                title_text = redact_inline_secrets(str(vuln.get("Title") or "")).strip()
                title = title_text or (
                    f"Vulnerable dependency {pkg_name} ({vuln_id})".strip()
                    if pkg_name
                    else vuln_id
                )
                description = redact_inline_secrets(str(vuln.get("Description") or title)).strip() or title
                cwe = ", ".join(_extract_cwes(vuln.get("CweIDs") or vuln.get("CweID") or []))
                cve = ""
                if _CVE_RE.fullmatch(vuln_id.strip()):
                    cve = vuln_id.upper()
                else:
                    cve = _extract_cve(vuln.get("VendorIDs") or [])
                if fixed:
                    remediation = f"Upgrade {pkg_name} to {fixed}."
                else:
                    remediation = (
                        f"No fixed version is listed for {vuln_id}; mitigate or remove {pkg_name} {installed}."
                    )
                raw = {
                    "VulnerabilityID": vuln_id,
                    "PkgName": pkg_name,
                    "InstalledVersion": installed,
                    "FixedVersion": fixed,
                    "Severity": vuln.get("Severity"),
                    "Title": title_text,
                    "PrimaryURL": vuln.get("PrimaryURL"),
                    "CweIDs": vuln.get("CweIDs") or [],
                    "VendorIDs": vuln.get("VendorIDs") or [],
                    "Target": target,
                    "Class": target_class,
                    "Type": target_type,
                }
                findings.append(
                    _base_finding(
                        fingerprint=make_fingerprint(
                            "trivy",
                            vuln_id,
                            package_name=pkg_name,
                            package_version=installed,
                            cve=cve,
                        ),
                        tool="trivy",
                        rule_id=vuln_id,
                        category="dependency",
                        severity=severity,
                        title=title,
                        description=description,
                        package_name=pkg_name,
                        package_version=installed,
                        fixed_version=fixed,
                        cwe=cwe,
                        cve=cve,
                        remediation=remediation,
                        raw=raw,
                    )
                )

        # --- Secrets (values are redacted, never persisted) ---------------
        secrets = block.get("Secrets") or []
        if isinstance(secrets, list):
            for secret in secrets:
                if not isinstance(secret, dict):
                    continue
                rule_id = str(secret.get("RuleID") or "trivy-secret")
                title_text = redact_inline_secrets(str(secret.get("Title") or rule_id)).strip() or rule_id
                match_value = str(secret.get("Match") or "")
                code_obj = secret.get("Code") if isinstance(secret.get("Code"), dict) else {}
                code_lines = code_obj.get("Lines") if isinstance(code_obj.get("Lines"), list) else []
                line_start = _int_or_none(secret.get("StartLine"))
                line_end = _int_or_none(secret.get("EndLine")) or line_start
                secret_needles: List[str] = []
                if match_value:
                    secret_needles.append(match_value)
                for line in code_lines:
                    if isinstance(line, dict):
                        content = line.get("Content")
                        if content:
                            secret_needles.append(str(content))
                        if line_start is None:
                            line_start = _int_or_none(line.get("Number"))
                if line_end is None:
                    line_end = line_start
                severity = normalize_severity(secret.get("Severity"))
                description = (
                    f"{title_text}. Trivy rule '{rule_id}' detected a secret"
                    + (f" in {target}" if target else "")
                    + "; the secret value is redacted."
                )
                raw = {
                    "Target": target,
                    "RuleID": rule_id,
                    "TrivyCategory": secret.get("Category"),
                    "Severity": secret.get("Severity"),
                    "Title": title_text,
                    "StartLine": line_start,
                    "EndLine": line_end,
                    "Match": _REDACTED if match_value else "",
                    "Code": _REDACTED if code_lines else "",
                    "Class": target_class,
                    "Type": target_type,
                }
                raw = _sanitize_against_values(raw, secret_needles)
                raw["Match"] = _REDACTED if match_value else ""
                raw["Code"] = _REDACTED if code_lines else ""
                title = _sanitize_against_values(title_text, secret_needles)
                description = _sanitize_against_values(description, secret_needles)
                findings.append(
                    _base_finding(
                        fingerprint=make_fingerprint("trivy", rule_id, file_path=target, line=line_start),
                        tool="trivy",
                        rule_id=rule_id,
                        category="secrets",
                        severity=severity,
                        title=title,
                        description=description,
                        file_path=target,
                        line_start=line_start,
                        line_end=line_end,
                        cwe="CWE-798",
                        remediation=_TRIVY_SECRET_REMEDIATION,
                        raw=raw,
                    )
                )

        # --- IaC misconfigurations ----------------------------------------
        misconfigs = block.get("Misconfigurations") or []
        if isinstance(misconfigs, list):
            for misconf in misconfigs:
                if not isinstance(misconf, dict):
                    continue
                misconf_id = str(misconf.get("ID") or misconf.get("AvdID") or "TRIVY-MISCONFIG")
                severity = normalize_severity(misconf.get("Severity"))
                title_text = redact_inline_secrets(str(misconf.get("Title") or misconf_id)).strip() or misconf_id
                message = redact_inline_secrets(str(misconf.get("Message") or "")).strip()
                desc_text = redact_inline_secrets(str(misconf.get("Description") or "")).strip()
                description = message or desc_text or title_text
                cause = misconf.get("CauseMetadata") if isinstance(misconf.get("CauseMetadata"), dict) else {}
                line_start = _int_or_none(cause.get("StartLine"))
                line_end = _int_or_none(cause.get("EndLine")) or line_start
                resolution = redact_inline_secrets(str(misconf.get("Resolution") or "")).strip()
                remediation = resolution or "Review the misconfiguration and apply the recommended hardening."
                raw = _sanitize_against_values(
                    {
                        "ID": misconf_id,
                        "AvdID": misconf.get("AvdID"),
                        "Title": title_text,
                        "Description": desc_text,
                        "Message": message,
                        "Severity": misconf.get("Severity"),
                        "Namespace": misconf.get("Namespace"),
                        "Query": misconf.get("Query"),
                        "Resolution": resolution,
                        "Target": target,
                        "Class": target_class,
                        "Type": target_type,
                        "CauseMetadata": {
                            "StartLine": line_start,
                            "EndLine": line_end,
                            "Code": cause.get("Code"),
                        },
                    },
                    [],
                )
                findings.append(
                    _base_finding(
                        fingerprint=make_fingerprint(
                            "trivy", misconf_id, file_path=target, line=line_start
                        ),
                        tool="trivy",
                        rule_id=misconf_id,
                        category="iac",
                        severity=severity,
                        title=title_text,
                        description=description,
                        file_path=target,
                        line_start=line_start,
                        line_end=line_end,
                        remediation=remediation,
                        raw=raw,
                    )
                )
    return findings


# ---------------------------------------------------------------------------
# Dispatch
# ---------------------------------------------------------------------------

_TOOL_PARSERS = {
    "bandit": parse_bandit_json,
    "semgrep": parse_semgrep_json,
    "gitleaks": parse_gitleaks_json,
    "pip-audit": parse_pip_audit_json,
    "npm": parse_npm_audit_json,
    "npm-audit": parse_npm_audit_json,
    "trivy": parse_trivy_json,
}


def parse_tool_output(
    tool: str,
    text: str,
    project_root: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Dispatch raw tool output to its parser; unknown tools raise ``ValueError``."""
    parser = _TOOL_PARSERS.get(str(tool or "").strip().lower())
    if parser is None:
        raise ValueError(f"Unsupported audit tool '{tool}'.")
    return parser(text, project_root=project_root)
