<#
.SYNOPSIS
    First-time setup for elevyn.log (open-source local install).

.DESCRIPTION
    Prepares a fresh clone for local use:
      * Checks Python (3.11+, 3.12 recommended) and Node.js 20+.
      * Creates backend\.venv and installs backend\requirements.txt.
      * Installs frontend npm dependencies from package-lock.json.
      * Creates .env from .env.example when missing.
      * Optionally pulls the Ollama model when -PullModel is passed.

    Safe to re-run; existing .env and virtual environment are preserved.

.PARAMETER PullModel
    Pull the configured Ollama model (default qwen3.5:4b) if Ollama is running.

.PARAMETER Model
    Ollama model name to pull with -PullModel. Default: qwen3.5:4b.

.PARAMETER CheckOnly
    Only verify prerequisites and print what would be done. Installs nothing.

.EXAMPLE
    .\setup-elevyn.ps1

.EXAMPLE
    .\setup-elevyn.ps1 -PullModel
#>
[CmdletBinding()]
param(
    [switch]$PullModel,
    [string]$Model = "qwen3.5:4b",
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$Requirements = Join-Path $BackendDir "requirements.txt"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

function Write-Info([string]$Message) {
    Write-Host "[elevyn] $Message" -ForegroundColor Cyan
}

function Write-Warn([string]$Message) {
    Write-Host "[elevyn] $Message" -ForegroundColor Yellow
}

function Stop-Setup([string]$Message) {
    Write-Host "[elevyn] $Message" -ForegroundColor Red
    exit 1
}

function Get-PythonVersion {
    param([string]$Exe)
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $out = & $Exe -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null
        if ($LASTEXITCODE -eq 0 -and $out) {
            return [version](($out | Select-Object -First 1).Trim())
        }
    }
    catch { }
    finally {
        $ErrorActionPreference = $previous
    }
    return $null
}

function Resolve-BasePython {
    $candidates = @()
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if (Get-Command py -ErrorAction SilentlyContinue) {
            foreach ($ver in @("-3.12", "-3.11", "-3")) {
                $exe = & py $ver -c "import sys; print(sys.executable)" 2>$null
                if ($LASTEXITCODE -eq 0 -and $exe) {
                    $candidates += ($exe | Select-Object -First 1).Trim()
                }
            }
        }
        foreach ($name in @("python", "python3")) {
            $cmd = Get-Command $name -ErrorAction SilentlyContinue
            if ($cmd) { $candidates += $cmd.Source }
        }
    }
    catch { }
    finally {
        $ErrorActionPreference = $previous
    }

    $seen = @{}
    foreach ($exe in $candidates) {
        if (-not $exe -or $seen.ContainsKey($exe)) { continue }
        $seen[$exe] = $true
        if (-not (Test-Path $exe)) { continue }
        $ver = Get-PythonVersion $exe
        if ($ver -and $ver -ge [version]"3.11") {
            return @{ Path = $exe; Version = $ver }
        }
    }
    return $null
}

# ---------------------------------------------------------------------------
# Prerequisite checks
# ---------------------------------------------------------------------------
Write-Info "Checking local prerequisites ..."

if (-not (Test-Path $BackendDir)) {
    Stop-Setup "backend folder not found at $BackendDir"
}
if (-not (Test-Path $FrontendDir)) {
    Stop-Setup "frontend folder not found at $FrontendDir"
}

$python = Resolve-BasePython
if (-not $python) {
    Stop-Setup "Python 3.11+ (3.12 recommended) was not found. Install it from https://www.python.org/downloads/ and re-run setup."
}
Write-Info "Python $($python.Version) found: $($python.Path)"
if ($python.Version -lt [version]"3.12") {
    Write-Warn "Python 3.12 is recommended; $($python.Version) will be used."
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
if (-not $nodeCmd -or -not $npmCmd) {
    Stop-Setup "Node.js 20+ and npm were not found. Install them from https://nodejs.org/ and re-run setup."
}
$nodeVersionText = (& node --version 2>$null)
$nodeVersion = $null
if ($nodeVersionText) {
    try { $nodeVersion = [version](($nodeVersionText | Select-Object -First 1) -replace '^v', '') } catch { }
}
if (-not $nodeVersion -or $nodeVersion -lt [version]"20.0") {
    Stop-Setup "Node.js 20+ is required (found '$nodeVersionText'). Install it from https://nodejs.org/."
}
Write-Info "Node.js $nodeVersion found."

if ($CheckOnly) {
    Write-Info "Check-only mode: no files were changed."
    if (Test-Path $VenvPython) {
        Write-Info "backend\.venv exists."
    } else {
        Write-Info "backend\.venv would be created and backend\requirements.txt installed."
    }
    if (Test-Path (Join-Path $FrontendDir "node_modules")) {
        Write-Info "frontend\node_modules exists."
    } else {
        Write-Info "frontend npm dependencies would be installed."
    }
    if (Test-Path (Join-Path $Root ".env")) {
        Write-Info ".env exists."
    } else {
        Write-Info ".env would be created from .env.example."
    }
    exit 0
}

# ---------------------------------------------------------------------------
# Backend virtual environment + dependencies
# ---------------------------------------------------------------------------
if (-not (Test-Path $VenvPython)) {
    Write-Info "Creating Python virtual environment in backend\.venv ..."
    Push-Location $BackendDir
    try {
        & $python.Path -m venv .venv
        if ($LASTEXITCODE -ne 0) { Stop-Setup "Failed to create backend\.venv." }
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path $VenvPython)) {
    Stop-Setup "Virtual environment was not created at $VenvPython"
}
if (-not (Test-Path $Requirements)) {
    Stop-Setup "Missing backend\requirements.txt"
}

Write-Info "Installing backend dependencies (this may take a minute on first run) ..."
& $VenvPython -m pip install --upgrade pip --disable-pip-version-check -q
& $VenvPython -m pip install -r $Requirements --disable-pip-version-check
if ($LASTEXITCODE -ne 0) {
    Stop-Setup "Backend dependency installation failed. Check your internet connection and Python version."
}
Write-Info "Backend dependencies installed."

# ---------------------------------------------------------------------------
# Frontend dependencies
# ---------------------------------------------------------------------------
Write-Info "Installing frontend dependencies (this may take a minute on first run) ..."
Push-Location $FrontendDir
try {
    & $npmCmd.Source install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
        Stop-Setup "Frontend dependency installation failed. Check your internet connection and Node.js version."
    }
}
finally {
    Pop-Location
}
Write-Info "Frontend dependencies installed."

# ---------------------------------------------------------------------------
# Environment file
# ---------------------------------------------------------------------------
$envExample = Join-Path $Root ".env.example"
$envFile = Join-Path $Root ".env"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Info "Created .env from .env.example (local-only defaults)."
} elseif (Test-Path $envFile) {
    Write-Info "Existing .env kept unchanged."
}

# ---------------------------------------------------------------------------
# Ollama (optional)
# ---------------------------------------------------------------------------
$ollamaUp = $false
try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:11434/api/tags" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500) { $ollamaUp = $true }
}
catch { $ollamaUp = $false }

$ollamaCmd = Get-Command ollama -ErrorAction SilentlyContinue
if ($ollamaUp) {
    Write-Info "Ollama is running on http://127.0.0.1:11434"
    if ($PullModel) {
        if (-not $ollamaCmd) {
            Write-Warn "ollama CLI not found on PATH; open a new terminal or pull the model manually: ollama pull $Model"
        } else {
            Write-Info "Pulling Ollama model '$Model' ..."
            & $ollamaCmd.Source pull $Model
            if ($LASTEXITCODE -ne 0) {
                Write-Warn "Model pull failed. Run 'ollama pull $Model' manually when ready."
            }
        }
    } else {
        Write-Info "AI features use Ollama model '$Model'. Pull it with: ollama pull $Model"
    }
    Write-Info "Optional: pull 'nomic-embed-text' for semantic knowledge search: ollama pull nomic-embed-text"
} else {
    Write-Warn "Ollama is not reachable on http://127.0.0.1:11434 (optional)."
    Write-Warn "Install from https://ollama.com, then run 'ollama serve' and 'ollama pull $Model' to enable AI features."
    Write-Info "Optional: also run 'ollama pull nomic-embed-text' for semantic knowledge search."
}

Write-Host ""
Write-Info "Setup complete."
Write-Host "  Start the app with:  .\start-elevyn.ps1"
Write-Host "  Or double-click:     start-elevyn.cmd"
exit 0
