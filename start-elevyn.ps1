<#
.SYNOPSIS
    Single-command launcher for elevyn.log.

.DESCRIPTION
    Starts the local FastAPI backend (127.0.0.1:8000) and the Next.js
    frontend (127.0.0.1:3000) together, waits until both are ready, and opens
    the browser. Press Ctrl+C to stop both processes.

    elevyn.log is local-first: the backend, SQLite database, Ollama
    integration, PTY terminal and security tools all run on this machine.
    Vercel cannot host the backend; see docs/SINGLE_COMMAND_STARTUP.md.

.PARAMETER BackendPort
    Loopback port for the FastAPI backend. Default: 8000.

.PARAMETER FrontendPort
    Loopback port for the Next.js frontend. Default: 3000.

.PARAMETER Prod
    Build the frontend and run `next start` instead of `next dev`.

.PARAMETER NoBrowser
    Do not open the default browser after startup.

.PARAMETER SkipSetup
    Do not auto-run setup-elevyn.ps1 when dependencies are missing.

.EXAMPLE
    .\start-elevyn.ps1

.EXAMPLE
    .\start-elevyn.ps1 -Prod -NoBrowser
#>
[CmdletBinding()]
param(
    [int]$BackendPort = 8000,
    [int]$FrontendPort = 3000,
    [switch]$Prod,
    [switch]$NoBrowser,
    [switch]$SkipSetup
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$LogDir = Join-Path $Root "logs"
$Python = Join-Path $BackendDir ".venv\Scripts\python.exe"

function Write-Info([string]$Message) {
    Write-Host "[elevyn] $Message" -ForegroundColor Cyan
}

function Write-Warn([string]$Message) {
    Write-Host "[elevyn] $Message" -ForegroundColor Yellow
}

function Write-Fail([string]$Message) {
    Write-Host "[elevyn] $Message" -ForegroundColor Red
}

function Test-TcpPort {
    param([string]$HostName, [int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(500)) { return $false }
        $client.EndConnect($iar)
        return $true
    }
    catch {
        return $false
    }
    finally {
        $client.Close()
    }
}

function Test-Http {
    param([string]$Url, [int]$TimeoutSec = 2)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec -ErrorAction Stop
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500)
    }
    catch {
        return $false
    }
}

function Show-LogTail {
    param([string]$Path, [string]$Label)
    if (Test-Path $Path) {
        $tail = Get-Content $Path -Tail 20 -ErrorAction SilentlyContinue
        if ($tail) {
            Write-Host "--- last lines of $Label ($Path) ---" -ForegroundColor DarkYellow
            $tail | ForEach-Object { Write-Host "  $_" }
        }
    }
}

function Stop-ProcessTree {
    param([int]$ProcessId)
    if ($ProcessId -le 0) { return }
    $existing = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($existing) {
        & taskkill.exe /PID $ProcessId /T /F 2>$null | Out-Null
    }
}

# ---------------------------------------------------------------------------
# Pre-flight checks
# ---------------------------------------------------------------------------
if (-not (Test-Path $BackendDir)) {
    Write-Fail "backend folder not found at $BackendDir"
    exit 1
}
if (-not (Test-Path $FrontendDir)) {
    Write-Fail "frontend folder not found at $FrontendDir"
    exit 1
}
$needsBackendSetup = -not (Test-Path $Python)
$needsFrontendSetup = -not (Test-Path (Join-Path $FrontendDir "node_modules"))
if ($needsBackendSetup -or $needsFrontendSetup) {
    if ($SkipSetup) {
        Write-Fail "Dependencies are missing and -SkipSetup was passed."
        if ($needsBackendSetup) {
            Write-Host "  Backend venv missing: $Python"
        }
        if ($needsFrontendSetup) {
            Write-Host "  Frontend dependencies missing: $(Join-Path $FrontendDir 'node_modules')"
        }
        Write-Host "  Run .\setup-elevyn.ps1 first."
        exit 1
    }

    $setupScript = Join-Path $Root "setup-elevyn.ps1"
    if (-not (Test-Path $setupScript)) {
        Write-Fail "Dependencies are missing and setup-elevyn.ps1 was not found."
        Write-Host "  Run a manual install (see README.md) or restore setup-elevyn.ps1."
        exit 1
    }

    Write-Info "First-time setup required; running setup-elevyn.ps1 ..."
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $setupScript
    if ($LASTEXITCODE -ne 0) {
        Write-Fail "First-time setup failed. Fix the error above and re-run .\start-elevyn.ps1."
        exit 1
    }
}

if (-not (Test-Path $Python)) {
    Write-Fail "Backend virtual environment not found after setup: $Python"
    exit 1
}
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Fail "Frontend dependencies not found after setup (missing frontend\node_modules)."
    exit 1
}

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# Ollama is optional: the app degrades gracefully when it is not running.
if (Test-Http "http://127.0.0.1:11434/api/tags" 2) {
    Write-Info "Ollama detected on http://127.0.0.1:11434"
} else {
    Write-Warn "Ollama is not reachable on http://127.0.0.1:11434."
    Write-Warn "AI chat/model endpoints will report unavailable until you run 'ollama serve'."
}

$backendProc = $null
$frontendProc = $null

# ---------------------------------------------------------------------------
# Backend
# ---------------------------------------------------------------------------
$backendHealth = "http://127.0.0.1:$BackendPort/api/health"
if (Test-Http $backendHealth 2) {
    Write-Info "Backend already running on http://127.0.0.1:$BackendPort"
} else {
    $backendOut = Join-Path $LogDir "backend.out.log"
    $backendErr = Join-Path $LogDir "backend.err.log"
    Write-Info "Starting backend on http://127.0.0.1:$BackendPort ..."
    $backendProc = Start-Process -FilePath $Python `
        -ArgumentList @("-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "$BackendPort") `
        -WorkingDirectory $BackendDir `
        -RedirectStandardOutput $backendOut `
        -RedirectStandardError $backendErr `
        -WindowStyle Hidden `
        -PassThru

    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        if ($backendProc.HasExited) { break }
        if (Test-Http $backendHealth 2) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Fail "Backend did not become ready at $backendHealth"
        Show-LogTail $backendErr "backend errors"
        Show-LogTail $backendOut "backend output"
        Stop-ProcessTree $backendProc.Id
        exit 1
    }
    Write-Info "Backend ready."
}

# ---------------------------------------------------------------------------
# Frontend
# ---------------------------------------------------------------------------
$frontendUrl = "http://localhost:$FrontendPort"
$frontendRunning = Test-TcpPort "127.0.0.1" $FrontendPort
if ($frontendRunning) {
    Write-Warn "Port $FrontendPort is already in use; assuming the frontend is running at $frontendUrl"
} else {
    if ($Prod) {
        Write-Info "Building frontend for production ..."
        Push-Location $FrontendDir
        try {
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) {
                Write-Fail "Frontend production build failed."
                if ($backendProc) { Stop-ProcessTree $backendProc.Id }
                exit 1
            }
        }
        finally {
            Pop-Location
        }
        $nextArgs = "/c npm.cmd run start -- -p $FrontendPort"
    } else {
        $nextArgs = "/c npm.cmd run dev -- -p $FrontendPort"
    }

    $frontendOut = Join-Path $LogDir "frontend.out.log"
    $frontendErr = Join-Path $LogDir "frontend.err.log"
    # Make the frontend point at the chosen backend port for this process tree.
    $env:NEXT_PUBLIC_BACKEND_URL = "http://127.0.0.1:$BackendPort"

    Write-Info "Starting frontend on $frontendUrl ..."
    $frontendProc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList $nextArgs `
        -WorkingDirectory $FrontendDir `
        -RedirectStandardOutput $frontendOut `
        -RedirectStandardError $frontendErr `
        -WindowStyle Hidden `
        -PassThru

    $ready = $false
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Milliseconds 500
        if ($frontendProc.HasExited) { break }
        if (Test-TcpPort "127.0.0.1" $FrontendPort) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Fail "Frontend did not start on $frontendUrl"
        Show-LogTail $frontendErr "frontend errors"
        Show-LogTail $frontendOut "frontend output"
        Stop-ProcessTree $frontendProc.Id
        if ($backendProc) { Stop-ProcessTree $backendProc.Id }
        exit 1
    }
    Write-Info "Frontend ready."
}

# ---------------------------------------------------------------------------
# Open browser & monitor
# ---------------------------------------------------------------------------
Write-Host ""
Write-Info "elevyn.log is running:"
Write-Host "  Frontend : $frontendUrl"
Write-Host "  Backend  : http://127.0.0.1:$BackendPort/api/health"
Write-Host "  API docs : http://127.0.0.1:$BackendPort/docs"
Write-Host "  Logs     : $LogDir"
Write-Host "  Press Ctrl+C to stop."
Write-Host ""

if (-not $NoBrowser) {
    try { Start-Process $frontendUrl } catch { Write-Warn "Could not open the browser automatically." }
}

try {
    while ($true) {
        if ($backendProc -and $backendProc.HasExited) {
            Write-Fail "Backend exited unexpectedly (code $($backendProc.ExitCode))."
            Show-LogTail (Join-Path $LogDir "backend.err.log") "backend errors"
            break
        }
        if ($frontendProc -and $frontendProc.HasExited) {
            Write-Fail "Frontend exited unexpectedly (code $($frontendProc.ExitCode))."
            Show-LogTail (Join-Path $LogDir "frontend.err.log") "frontend errors"
            break
        }
        if (-not $backendProc -and -not $frontendProc) {
            # Both services were already running before this script started.
            Write-Info "Both services were already running; nothing to monitor. Exiting."
            break
        }
        Start-Sleep -Seconds 1
    }
}
finally {
    if ($frontendProc -and -not $frontendProc.HasExited) {
        Write-Info "Stopping frontend ..."
        Stop-ProcessTree $frontendProc.Id
    }
    if ($backendProc -and -not $backendProc.HasExited) {
        Write-Info "Stopping backend ..."
        Stop-ProcessTree $backendProc.Id
    }
}
