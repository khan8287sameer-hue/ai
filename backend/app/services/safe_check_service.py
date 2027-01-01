"""Beginner-safe one-click security checks.

Passive-only checks designed for non-expert users:
- domain: DNS resolution, TLS certificate, HTTP security headers (GET/HEAD only,
  no probing of any kind beyond fetching the public home page headers).
- secrets: read-only scan of a workspace folder for committed credentials.

Every finding carries a plain-language explanation, a concrete fix and a MITRE
ATT&CK mapping so a beginner understands what it means and what to do next.
Results are persisted with a 0-100 score and linked into a Case + Report.
"""

from __future__ import annotations

import json
import re
import socket
import ssl
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.db.session import get_connection, transaction
from app.services import case_service, report_service
from app.services.terminal_policy import get_primary_root, get_workspace_roots, redact_secrets


_DOMAIN_RE = re.compile(r"^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$")
_MAX_FILES = 300
_MAX_FILE_BYTES = 256 * 1024
_SKIP_DIRS = {".git", "node_modules", ".next", "__pycache__", ".venv", "venv", "dist", "build"}

_SEVERITY_DEDUCTIONS = {"critical": 25, "high": 25, "medium": 10, "low": 3, "info": 0}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def score_from_findings(findings: List[Dict[str, Any]]) -> int:
    score = 100
    for finding in findings:
        score -= _SEVERITY_DEDUCTIONS.get(str(finding.get("severity", "info")), 0)
    return max(0, min(100, score))


def normalize_domain(raw: str) -> str:
    value = (raw or "").strip()
    value = re.sub(r"^https?://", "", value, flags=re.IGNORECASE)
    value = value.split("/")[0].split(":")[0].strip().lower()
    if not _DOMAIN_RE.match(value):
        raise ValueError("Please enter a valid domain like example.com (no path needed).")
    return value


def resolve_target_path(raw: str) -> Path:
    """Resolve a scan target that must stay inside an approved workspace root."""
    value = (raw or "").strip()
    if not value or "\x00" in value:
        raise ValueError("Please enter a folder path inside the elevyn workspace.")
    roots = get_workspace_roots()
    candidate = Path(value)
    if not candidate.is_absolute():
        candidate = get_primary_root() / candidate
    resolved = candidate.resolve(strict=True)
    for root in roots:
        try:
            resolved.relative_to(root)
            return resolved
        except ValueError:
            continue
    raise ValueError("That path is outside the approved workspace roots.")


def _finding(
    fid: str,
    title: str,
    severity: str,
    explanation: str,
    fix: str,
    mitre_tactic: str,
    mitre_technique: str,
    evidence: str = "",
) -> Dict[str, Any]:
    return {
        "id": fid,
        "title": title,
        "severity": severity,
        "explanation": explanation,
        "fix": fix,
        "mitre": {"tactic": mitre_tactic, "technique": mitre_technique},
        "evidence": redact_secrets(evidence)[:500],
    }


# ---------------------------------------------------------------------------
# Domain check (passive)
# ---------------------------------------------------------------------------

def check_domain(domain_raw: str) -> Dict[str, Any]:
    domain = normalize_domain(domain_raw)
    findings: List[Dict[str, Any]] = []
    summary: Dict[str, Any] = {"domain": domain, "ips": [], "http_status": None, "security_headers": {}}

    try:
        infos = socket.getaddrinfo(domain, 443, proto=socket.IPPROTO_TCP)
        ips = sorted({info[4][0] for info in infos})
        summary["ips"] = ips
        if not ips:
            findings.append(_finding("dns_empty", "Domain does not resolve", "high",
                                     "No computer address (IP) was found for this domain, so visitors cannot reach it.",
                                     "Check that the DNS A/AAAA records point to your server.",
                                     "Initial Access", "T1190 Exploit Public-Facing Application"))
    except (socket.gaierror, UnicodeError) as exc:
        findings.append(_finding("dns_failed", "Domain does not resolve", "high",
                                 f"The domain could not be looked up ({exc}). It may not exist or DNS may be down.",
                                 "Verify the domain spelling and that DNS is configured.",
                                 "Initial Access", "T1190 Exploit Public-Facing Application"))

    # TLS certificate (passive handshake only)
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((domain, 443), timeout=6) as sock:
            with ctx.wrap_socket(sock, server_hostname=domain) as ssock:
                cert = ssock.getpeercert()
        not_after = cert.get("notAfter", "")
        summary["cert_not_after"] = not_after
        summary["cert_issuer"] = str(cert.get("issuer", ""))[:200]
        try:
            expiry = datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
            days_left = (expiry - datetime.now(timezone.utc)).days
            summary["cert_days_left"] = days_left
            if days_left < 0:
                findings.append(_finding("cert_expired", "TLS certificate expired", "critical",
                                         "Your HTTPS certificate has expired. Browsers will warn every visitor.",
                                         "Renew the certificate (e.g. Let's Encrypt auto-renewal) immediately.",
                                         "Initial Access", "T1190 Exploit Public-Facing Application",
                                         f"notAfter={not_after}"))
            elif days_left <= 14:
                findings.append(_finding("cert_expiring", "TLS certificate expires soon", "medium",
                                         f"The HTTPS certificate expires in {days_left} days.",
                                         "Renew it now or confirm auto-renewal is working.",
                                         "Initial Access", "T1190 Exploit Public-Facing Application",
                                         f"notAfter={not_after}"))
        except ValueError:
            pass
    except Exception as exc:  # noqa: BLE001 - honest partial result
        summary["cert_error"] = str(exc)[:200]
        findings.append(_finding("cert_unreachable", "HTTPS not reachable", "medium",
                                 "The secure HTTPS service did not answer. Visitors may see errors or plain HTTP.",
                                 "Check that port 443 is open and a valid certificate is installed.",
                                 "Initial Access", "T1190 Exploit Public-Facing Application",
                                 str(exc)[:200]))

    # HTTP security headers (single passive GET of the home page)
    try:
        with httpx.Client(timeout=10.0, follow_redirects=True) as client:
            resp = client.get(f"https://{domain}/")
        summary["http_status"] = resp.status_code
        summary["final_url"] = str(resp.url)[:300]
        headers = {k.lower(): v for k, v in resp.headers.items()}
        present = {}
        expectations = {
            "strict-transport-security": ("HSTS header missing", "medium",
                                          "HSTS forces browsers to always use HTTPS, preventing downgrade attacks.",
                                          "Add Strict-Transport-Security: max-age=31536000; includeSubDomains",
                                          "Defense Evasion", "T1027 Obfuscated Files or Information"),
            "content-security-policy": ("Content-Security-Policy missing", "medium",
                                        "CSP restricts which scripts/styles can load, helping stop XSS attacks.",
                                        "Add a Content-Security-Policy header appropriate for your site.",
                                        "Execution", "T1059 Command and Scripting Interpreter"),
            "x-content-type-options": ("X-Content-Type-Options missing", "low",
                                       "Without nosniff, browsers may guess file types and execute malicious content.",
                                       "Add X-Content-Type-Options: nosniff",
                                       "Defense Evasion", "T1027 Obfuscated Files or Information"),
            "x-frame-options": ("X-Frame-Options / frame-ancestors missing", "low",
                                "Without it, your site can be framed by other pages (clickjacking) or vice versa.",
                                "Add X-Frame-Options: SAMEORIGIN (or CSP frame-ancestors).",
                                "Defense Evasion", "T1027 Obfuscated Files or Information"),
            "referrer-policy": ("Referrer-Policy missing", "low",
                                "Browsers may leak full URLs (including tokens) to third-party sites.",
                                "Add Referrer-Policy: strict-origin-when-cross-origin",
                                "Collection", "T1114 Email Collection"),
        }
        has_frame_ancestors = "frame-ancestors" in headers.get("content-security-policy", "")
        for header, (title, severity, explanation, fix, tactic, technique) in expectations.items():
            ok = header in headers or (header == "x-frame-options" and has_frame_ancestors)
            present[header] = ok
            if not ok:
                findings.append(_finding(f"header_{header}", title, severity, explanation, fix, tactic, technique))
        set_cookie = headers.get("set-cookie", "")
        if set_cookie and "secure" not in set_cookie.lower():
            findings.append(_finding("cookie_not_secure", "Session cookie without Secure flag", "medium",
                                     "A cookie was set without the Secure flag, so it can travel over plain HTTP.",
                                     "Set Secure (and HttpOnly) on session cookies.",
                                     "Credential Access", "T1539 Steal Web Session Cookie"))
        summary["security_headers"] = present
    except Exception as exc:  # noqa: BLE001
        summary["http_error"] = str(exc)[:200]
        findings.append(_finding("http_unreachable", "Website did not respond over HTTPS", "medium",
                                 "The home page could not be fetched over HTTPS.",
                                 "Check the web server is running and reachable on port 443.",
                                 "Initial Access", "T1190 Exploit Public-Facing Application",
                                 str(exc)[:200]))

    return {"domain": domain, "findings": findings, "summary": summary}


# ---------------------------------------------------------------------------
# Secrets scan (read-only)
# ---------------------------------------------------------------------------

_SECRET_PATTERNS: List[Tuple[str, str, str, str]] = [
    ("aws_key", r"AKIA[0-9A-Z]{16}", "AWS access key found", "high"),
    ("private_key", r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", "Private key material found", "critical"),
    ("github_token", r"gh[pousr]_[A-Za-z0-9_]{30,}", "GitHub token found", "high"),
    ("generic_secret", r"(?i)(?:secret|password|passwd|api[_-]?key|token)\s*[:=]\s*['\"][^'\"]{8,}['\"]", "Hard-coded secret/password assignment", "medium"),
    ("jwt", r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", "JWT-like token in source", "medium"),
]


def scan_secrets(path_raw: str) -> Dict[str, Any]:
    root = resolve_target_path(path_raw)
    findings: List[Dict[str, Any]] = []
    files_scanned = 0
    files: List[Path] = []
    if root.is_file():
        files = [root]
    else:
        for candidate in root.rglob("*"):
            if candidate.is_dir():
                continue
            if any(part in _SKIP_DIRS for part in candidate.parts):
                continue
            files.append(candidate)
            if len(files) >= _MAX_FILES:
                break

    for file_path in files:
        try:
            if file_path.stat().st_size > _MAX_FILE_BYTES:
                continue
            text = file_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        files_scanned += 1
        rel = str(file_path)
        if file_path.name == ".env":
            findings.append(_finding("env_file", ".env file present in scanned folder", "medium",
                                     "A .env file with configuration/secrets sits in this folder. If this folder is shared or committed, secrets leak.",
                                     "Keep .env out of git (add to .gitignore) and never share the folder publicly.",
                                     "Credential Access", "T1003 OS Credential Dumping", rel))
        for line_no, line in enumerate(text.splitlines(), start=1):
            for fid, pattern, title, severity in _SECRET_PATTERNS:
                if re.search(pattern, line):
                    findings.append(_finding(
                        f"secret_{fid}", title, severity,
                        "A value that looks like a real credential was found in source. Anyone with this folder can use it.",
                        "Move the secret to the elevyn vault / environment variables and rotate the exposed credential.",
                        "Credential Access", "T1552.001 Credentials In Files",
                        f"{rel}:{line_no}: {line.strip()[:80]}",
                    ))
                    break

    summary = {"path": str(root), "files_scanned": files_scanned}
    return {"path": str(root), "findings": findings, "summary": summary}


# ---------------------------------------------------------------------------
# Persisted runs
# ---------------------------------------------------------------------------

def _save_run(kind: str, target: str, status: str, score: int, findings: List[Dict[str, Any]], summary: Dict[str, Any], error: str = "") -> Dict[str, Any]:
    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO safe_check_runs (kind, target, status, score, findings, summary, error, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (kind, target, status, score, json.dumps(findings), json.dumps(summary), error, now),
        )
        run_id = cur.lastrowid
    return get_run(int(run_id))  # type: ignore[return-value]


def get_run(run_id: int) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute("SELECT * FROM safe_check_runs WHERE id = ?", (run_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["findings"] = json.loads(result["findings"] or "[]")
    result["summary"] = json.loads(result["summary"] or "{}")
    return result


def list_runs(kind: Optional[str] = None, limit: int = 20) -> Dict[str, Any]:
    conn = get_connection()
    if kind:
        rows = conn.execute(
            "SELECT * FROM safe_check_runs WHERE kind = ? ORDER BY created_at DESC LIMIT ?", (kind, limit)
        ).fetchall()
        total = conn.execute("SELECT COUNT(*) FROM safe_check_runs WHERE kind = ?", (kind,)).fetchone()[0]
    else:
        rows = conn.execute(
            "SELECT * FROM safe_check_runs ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
        total = conn.execute("SELECT COUNT(*) FROM safe_check_runs").fetchone()[0]
    runs = [dict(r) for r in rows]
    for r in runs:
        r["findings"] = json.loads(r["findings"] or "[]")
        r["summary"] = json.loads(r["summary"] or "{}")
    return {"runs": runs, "total": total}


def latest_score() -> Dict[str, Any]:
    conn = get_connection()
    row = conn.execute("SELECT * FROM safe_check_runs ORDER BY id DESC LIMIT 1").fetchone()
    if row is None:
        return {"score": None, "run": None}
    run = get_run(int(row["id"]))
    return {"score": run["score"] if run else None, "run": run}


def run_check(kind: str, target: str, create_case: bool = True) -> Dict[str, Any]:
    """Execute a beginner-safe check and persist it (optionally as Case + Report)."""
    if kind not in ("domain", "secrets"):
        raise ValueError("kind must be 'domain' or 'secrets'")
    try:
        result = check_domain(target) if kind == "domain" else scan_secrets(target)
    except ValueError:
        raise
    except Exception as exc:  # noqa: BLE001
        run = _save_run(kind, target, "failed", 0, [], {}, str(exc)[:500])
        return run

    findings = result["findings"]
    score = score_from_findings(findings)
    run = _save_run(kind, result.get("domain") or result.get("path") or target, "completed", score, findings, result["summary"])

    if create_case and run is not None:
        try:
            lines = [f"# Safe check ({kind}): {run['target']}", "", f"**Score:** {score}/100", ""]
            if findings:
                for f in findings:
                    lines.append(f"## [{f['severity'].upper()}] {f['title']}")
                    lines.append(f"{f['explanation']}")
                    lines.append(f"**Fix:** {f['fix']}")
                    lines.append(f"**MITRE:** {f['mitre']['tactic']} · {f['mitre']['technique']}")
                    lines.append("")
            else:
                lines.append("No problems found by this passive check.")
            report = report_service.create_report(
                title=f"Safe check report: {run['target']}",
                kind="platform",
                content="\n".join(lines),
                format="markdown",
                summary=f"Score {score}/100 · {len(findings)} finding(s)",
                metadata={"safe_check_run_id": run["id"], "kind": kind},
            )
            case = case_service.create_case(
                title=f"Safe check: {run['target']}",
                description=f"Beginner-safe {kind} check. Score {score}/100, {len(findings)} finding(s).",
                severity="high" if score < 50 else "medium" if score < 80 else "low",
                tags=["safe-check", kind],
            )
            case_service.add_case_item(
                case["id"], "report", str(report["id"]),
                f"Safe check report #{report['id']}",
                f"Score {score}/100", {"safe_check_run_id": run["id"]},
            )
            with transaction() as conn:
                conn.execute(
                    "UPDATE safe_check_runs SET case_id = ?, report_id = ? WHERE id = ?",
                    (case["id"], report["id"], run["id"]),
                )
            refreshed = get_run(run["id"])
            if refreshed is not None:
                run = refreshed
        except Exception:
            pass  # Case/report linking is best-effort; the run itself is the record.
    return run
