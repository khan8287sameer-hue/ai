"""Real local system telemetry and runtime controls for the Command Centre.

Everything in this module is measured from the local machine or the fixed
loopback Ollama runtime:

- CPU / memory / disk / process metrics come from ``psutil``.
- GPU utilization is read from Windows PDH ``GPU Engine`` counters when
  available. On other platforms, or when the counters are missing, GPU
  utilization is reported as unsupported (``percent: None``) rather than
  invented.
- A bounded in-memory sampler records history samples since the backend
  process started (no persistence, no synthetic backfill).
- Ollama start/stop is tightly scoped: only ``ollama serve`` (resolved from
  PATH, no shell, no user arguments) can be started, and stop only terminates
  a process that this backend started itself.
- The active model preference is persisted in ``application_settings``
  (``default_model``) and validated against the models actually installed in
  Ollama before it is saved.
"""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
import threading
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

import httpx
import psutil

from app.core.config import settings
from app.db import repositories

SAMPLER_INTERVAL_SECONDS = 5.0
HISTORY_CAPACITY = 720  # one hour at 5 s intervals
OLLAMA_PROBE_TIMEOUT = 1.0
OLLAMA_START_TIMEOUT = 8.0

_STARTED_AT = time.time()
_STARTED_MONOTONIC = time.monotonic()


class SystemServiceError(Exception):
    """Error raised by system endpoints with an explicit HTTP status."""

    def __init__(self, message: str, status_code: int = 400, code: str = "system_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


# ---------------------------------------------------------------------------
# Time helpers
# ---------------------------------------------------------------------------

def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# GPU utilization via Windows PDH counters (optional, honest fallback)
# ---------------------------------------------------------------------------

class _GpuSampler:
    """Read GPU engine utilization using Windows PDH performance counters.

    Returns the busiest engine type's summed utilization (matching how Task
    Manager reports "GPU utilization" much more closely than a raw sum across
    every process/engine pair). If PDH or the GPU Engine counter set is not
    available, ``supported`` becomes False and ``percent`` stays None.
    """

    PDH_FMT_DOUBLE = 0x00000200
    PDH_MORE_DATA = 0x800007D2
    COUNTER_PATH = r"\GPU Engine(*)\Utilization Percentage"

    def __init__(self) -> None:
        self.supported = False
        self.reason = "GPU utilization counters are only implemented on Windows."
        self._lock = threading.Lock()
        self._pdh = None
        self._query = None
        self._counter = None
        self._primed = False
        if sys.platform != "win32":
            return
        try:
            self._init_pdh()
            self.supported = True
            self.reason = ""
        except Exception as exc:  # pragma: no cover - depends on host hardware
            self._cleanup()
            self.reason = f"Windows GPU Engine counters unavailable ({type(exc).__name__})."

    def _init_pdh(self) -> None:
        import ctypes
        import ctypes.wintypes as wt

        pdh = ctypes.WinDLL("pdh")
        self._ctypes = ctypes
        self._wt = wt

        class _Val(ctypes.Structure):
            _fields_ = [("CStatus", wt.DWORD), ("doubleValue", ctypes.c_double)]

        class _Item(ctypes.Structure):
            _fields_ = [("szName", wt.LPWSTR), ("FmtValue", _Val)]

        self._Item = _Item
        query = wt.HANDLE()
        counter = wt.HANDLE()
        status = pdh.PdhOpenQueryW(None, 0, ctypes.byref(query))
        if status != 0:
            raise OSError(f"PdhOpenQueryW failed: 0x{status & 0xFFFFFFFF:08x}")
        status = pdh.PdhAddEnglishCounterW(
            query, self.COUNTER_PATH, 0, ctypes.byref(counter)
        )
        if status != 0:
            pdh.PdhCloseQuery(query)
            raise OSError(f"PdhAddEnglishCounterW failed: 0x{status & 0xFFFFFFFF:08x}")
        self._pdh = pdh
        self._query = query
        self._counter = counter
        self._primed = False

    def _cleanup(self) -> None:
        try:
            if self._pdh is not None and self._query is not None:
                self._pdh.PdhCloseQuery(self._query)
        except Exception:
            pass
        self._query = None
        self._counter = None
        self._primed = False

    def close(self) -> None:
        with self._lock:
            self._cleanup()

    def sample(self) -> Optional[float]:
        if not self.supported:
            return None
        with self._lock:
            try:
                import time as _time

                pdh = self._pdh
                status = pdh.PdhCollectQueryData(self._query)
                if status != 0:
                    return None
                if not self._primed:
                    _time.sleep(0.15)
                    pdh.PdhCollectQueryData(self._query)
                    self._primed = True
                size = self._wt.DWORD(0)
                count = self._wt.DWORD(0)
                status = pdh.PdhGetFormattedCounterArrayW(
                    self._counter,
                    self.PDH_FMT_DOUBLE,
                    self._ctypes.byref(size),
                    self._ctypes.byref(count),
                    None,
                )
                if (status & 0xFFFFFFFF) != self.PDH_MORE_DATA or size.value == 0:
                    return None
                buf = self._ctypes.create_string_buffer(size.value)
                status = pdh.PdhGetFormattedCounterArrayW(
                    self._counter,
                    self.PDH_FMT_DOUBLE,
                    self._ctypes.byref(size),
                    self._ctypes.byref(count),
                    buf,
                )
                if status != 0:
                    return None
                items = self._ctypes.cast(buf, self._ctypes.POINTER(self._Item))
                engines: Dict[str, float] = {}
                for i in range(count.value):
                    item = items[i]
                    if item.FmtValue.CStatus != 0:
                        continue
                    name = item.szName or ""
                    engine = name.split("engtype_")[-1].rstrip(")\\")
                    value = item.FmtValue.doubleValue
                    if not (value == value) or value < 0:  # NaN guard
                        continue
                    engines[engine] = engines.get(engine, 0.0) + value
                if not engines:
                    return 0.0
                return round(min(100.0, max(engines.values())), 1)
            except Exception:
                return None


# ---------------------------------------------------------------------------
# Ollama probe + sampler
# ---------------------------------------------------------------------------

def _probe_ollama(timeout: float = OLLAMA_PROBE_TIMEOUT) -> Dict[str, Any]:
    """Read-only probe of the fixed local Ollama runtime."""
    base = settings.OLLAMA_BASE_URL.rstrip("/")
    result: Dict[str, Any] = {
        "connected": False,
        "url": base,
        "installed_models": 0,
        "running_models": [],
        "error": None,
        "checked_at": _iso(_utc_now()),
    }
    try:
        with httpx.Client(timeout=timeout, trust_env=False) as client:
            tags = client.get(f"{base}/api/tags")
            tags.raise_for_status()
            data = tags.json()
            models = data.get("models", []) if isinstance(data, dict) else []
            result["connected"] = True
            result["installed_models"] = len(models)
            try:
                ps = client.get(f"{base}/api/ps")
                if ps.status_code == 200:
                    ps_data = ps.json()
                    result["running_models"] = [
                        m.get("name", "unknown")
                        for m in (ps_data.get("models", []) if isinstance(ps_data, dict) else [])
                    ]
            except Exception:
                pass
    except Exception:
        result["error"] = f"Ollama is not reachable at {base}."
    return result


class _SystemSampler:
    """Background sampler with a bounded in-memory history buffer."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._samples: Deque[Dict[str, Any]] = deque(maxlen=HISTORY_CAPACITY)
        self._thread: Optional[threading.Thread] = None
        self._stop = threading.Event()
        self._gpu = _GpuSampler()
        self._ollama_state: Dict[str, Any] = {
            "connected": False,
            "url": settings.OLLAMA_BASE_URL.rstrip("/"),
            "installed_models": 0,
            "running_models": [],
            "error": "Not probed yet.",
            "checked_at": None,
            "checked_monotonic": 0.0,
        }
        self._tick = 0

    # -- lifecycle ---------------------------------------------------------

    def ensure_started(self) -> None:
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stop.clear()
            self._thread = threading.Thread(
                target=self._run,
                name="elevyn-system-sampler",
                daemon=True,
            )
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=2.0)
        self._thread = None
        self._gpu.close()

    # -- sampling ----------------------------------------------------------

    def _run(self) -> None:
        # Prime psutil's CPU counter so the first delta is meaningful.
        try:
            psutil.cpu_percent(interval=None)
        except Exception:
            pass
        self._record_tick(first=True)
        while not self._stop.wait(SAMPLER_INTERVAL_SECONDS):
            try:
                self._record_tick(first=False)
            except Exception:
                # Sampling must never kill the backend; skip this tick.
                continue

    def _record_tick(self, first: bool) -> None:
        self._tick += 1
        if first or self._tick % 3 == 1:
            # For the very first tick allow a short blocking CPU measurement so
            # the first history point is a real value, not the priming zero.
            self._refresh_ollama()
        sample = self._take_metrics(cpu_interval=0.12 if first else None)
        with self._lock:
            self._samples.append(sample)

    def _refresh_ollama(self, min_age: float = 0.0) -> Dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            state = self._ollama_state or {}
            age = now - float(state.get("checked_monotonic") or 0.0)
            has_state = state.get("checked_at") is not None
            if has_state and age < min_age:
                return dict(state)
        probe = _probe_ollama()
        probe["checked_monotonic"] = time.monotonic()
        with self._lock:
            self._ollama_state = probe
            return dict(probe)

    def _take_metrics(self, cpu_interval: Optional[float] = None) -> Dict[str, Any]:
        now = _utc_now()
        if cpu_interval:
            cpu = psutil.cpu_percent(interval=cpu_interval)
        else:
            cpu = psutil.cpu_percent(interval=None)
        vm = psutil.virtual_memory()
        disk = psutil.disk_usage(_disk_root())
        gpu = self._gpu.sample() if self._gpu.supported else None
        with self._lock:
            ollama = dict(self._ollama_state or {})
        return {
            "t": _iso(now),
            "cpu": round(float(cpu), 1),
            "ram": round(float(vm.percent), 1),
            "disk": round(float(disk.percent), 1),
            "gpu": gpu,
            "ollama_connected": bool(ollama.get("connected")),
        }

    # -- public reads ------------------------------------------------------

    def pulse(self, limit: int = 180) -> Dict[str, Any]:
        self.ensure_started()
        with self._lock:
            samples = list(self._samples)
        total = len(samples)
        if limit > 0 and total > limit:
            # Keep the newest sample and evenly thin older ones.
            stride = total / float(limit)
            picked = [samples[min(total - 1, int(i * stride))] for i in range(limit)]
            picked[-1] = samples[-1]
            samples = picked
        return {
            "generated_at": _iso(_utc_now()),
            "interval_seconds": SAMPLER_INTERVAL_SECONDS,
            "history_capacity": HISTORY_CAPACITY,
            "history_total": total,
            "started_at": _iso(datetime.fromtimestamp(_STARTED_AT, tz=timezone.utc)),
            "gpu_supported": bool(self._gpu.supported),
            "gpu_reason": self._gpu.reason,
            "samples": samples,
        }

    def gpu_info(self) -> Dict[str, Any]:
        return {
            "supported": bool(self._gpu.supported),
            "percent": self._gpu.sample() if self._gpu.supported else None,
            "source": "Windows PDH GPU Engine counters" if self._gpu.supported else None,
            "reason": None if self._gpu.supported else self._gpu.reason,
        }

    def ollama_snapshot(self, max_age: float = 2.0) -> Dict[str, Any]:
        return self._refresh_ollama(min_age=max_age)


_sampler = _SystemSampler()


# ---------------------------------------------------------------------------
# Snapshot helpers
# ---------------------------------------------------------------------------

def _disk_root() -> str:
    if os.name == "nt":
        drive = os.environ.get("SystemDrive", "C:")
        return f"{drive}\\"
    return "/"


def _safe_db_size() -> Tuple[str, bool, int]:
    raw = settings.DATABASE_PATH
    path = Path(raw)
    if not path.is_absolute():
        path = (Path.cwd() / path).resolve()
    exists = path.exists()
    size = path.stat().st_size if exists else 0
    return str(path), exists, int(size)


def _gib(value: float) -> float:
    return round(float(value) / (1024 ** 3), 2)


def get_active_model() -> str:
    """Return the persisted active model preference (DB first, env fallback)."""
    try:
        stored = repositories.get_setting("default_model")
        if stored and str(stored).strip():
            return str(stored).strip()
    except Exception:
        pass
    return settings.DEFAULT_MODEL or "qwen3.5:4b"


def _build_telemetry(ollama: Dict[str, Any], gpu_override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    now = _utc_now()
    cpu_percent = psutil.cpu_percent(interval=0.05)
    per_core = [round(float(v), 1) for v in psutil.cpu_percent(interval=None, percpu=True)]
    vm = psutil.virtual_memory()
    swap = psutil.swap_memory()
    disk = psutil.disk_usage(_disk_root())
    proc = psutil.Process()
    try:
        rss = proc.memory_info().rss
    except Exception:
        rss = 0
    try:
        freq = psutil.cpu_freq()
        freq_mhz = round(float(freq.current), 0) if freq and freq.current else None
    except Exception:
        freq_mhz = None
    try:
        load_avg = [round(float(x), 2) for x in psutil.getloadavg()]
    except Exception:
        load_avg = None
    gpu = gpu_override if gpu_override is not None else _sampler.gpu_info()
    db_path, db_exists, db_size = _safe_db_size()
    boot = psutil.boot_time()
    system_uptime = max(0.0, time.time() - boot)
    backend_uptime = max(0.0, time.monotonic() - _STARTED_MONOTONIC)
    active_model = get_active_model()
    ollama_connected = bool(ollama.get("connected"))
    services = [
        {
            "id": "backend",
            "label": "Backend API",
            "status": "ok",
            "detail": f"127.0.0.1:{settings.BACKEND_PORT} · v{settings.APP_VERSION}",
        },
        {
            "id": "database",
            "label": "SQLite database",
            "status": "ok" if db_exists else "degraded",
            "detail": f"{db_path} · {round(db_size / 1024, 1)} KB" if db_exists else f"{db_path} · file not found",
        },
        {
            "id": "ollama",
            "label": "Ollama runtime",
            "status": "ok" if ollama_connected else "offline",
            "detail": (
                f"{ollama.get('url')} · {len(ollama.get('running_models') or [])} running · "
                f"{ollama.get('installed_models', 0)} installed"
            ),
        },
        {
            "id": "model",
            "label": "Active model",
            "status": "ok" if ollama_connected else "offline",
            "detail": active_model,
        },
    ]
    return {
        "generated_at": _iso(now),
        "data_source": "psutil + loopback Ollama probe",
        "cpu": {
            "percent": round(float(cpu_percent), 1),
            "per_core": per_core,
            "logical_cores": psutil.cpu_count(logical=True),
            "physical_cores": psutil.cpu_count(logical=False),
            "frequency_mhz": freq_mhz,
            "load_avg": load_avg,
            "processor": platform.processor() or platform.machine(),
        },
        "memory": {
            "percent": round(float(vm.percent), 1),
            "total_bytes": int(vm.total),
            "used_bytes": int(vm.used),
            "available_bytes": int(vm.available),
            "total_gib": _gib(vm.total),
            "used_gib": _gib(vm.used),
            "available_gib": _gib(vm.available),
            "swap_percent": round(float(swap.percent), 1),
            "swap_total_gib": _gib(swap.total),
            "swap_used_gib": _gib(swap.used),
        },
        "disk": {
            "path": _disk_root(),
            "percent": round(float(disk.percent), 1),
            "total_bytes": int(disk.total),
            "used_bytes": int(disk.used),
            "free_bytes": int(disk.free),
            "total_gib": _gib(disk.total),
            "used_gib": _gib(disk.used),
            "free_gib": _gib(disk.free),
        },
        "gpu": gpu,
        "process": {
            "pid": os.getpid(),
            "rss_mb": round(rss / (1024 ** 2), 1),
            "threads": proc.num_threads(),
            "python": platform.python_version(),
            "platform": f"{platform.system()} {platform.release()}",
        },
        "uptime": {
            "system_seconds": int(system_uptime),
            "backend_seconds": int(backend_uptime),
            "boot_time": _iso(datetime.fromtimestamp(boot, tz=timezone.utc)),
            "backend_started_at": _iso(datetime.fromtimestamp(_STARTED_AT, tz=timezone.utc)),
        },
        "backend": {
            "status": "ok",
            "version": settings.APP_VERSION,
            "environment": settings.APP_ENV,
            "db_path": db_path,
            "db_exists": db_exists,
            "db_size_bytes": db_size,
        },
        "ollama": {
            "connected": ollama_connected,
            "url": ollama.get("url"),
            "installed_models": int(ollama.get("installed_models") or 0),
            "running_models": list(ollama.get("running_models") or []),
            "error": ollama.get("error"),
            "checked_at": ollama.get("checked_at"),
            "active_model": active_model,
            "control": ollama_control_state(),
        },
        "services": services,
    }


# ---------------------------------------------------------------------------
# Public API used by routes
# ---------------------------------------------------------------------------

def get_telemetry() -> Dict[str, Any]:
    """Return a fresh local telemetry snapshot (real measurements only)."""
    _sampler.ensure_started()
    ollama = _sampler.ollama_snapshot(max_age=2.0)
    return _build_telemetry(ollama)


def get_pulse(limit: int = 180) -> Dict[str, Any]:
    """Return bounded history of real resource samples since backend start."""
    pulse = _sampler.pulse(limit=limit)
    pulse["snapshot"] = get_telemetry()
    return pulse


def _installed_models() -> List[str]:
    base = settings.OLLAMA_BASE_URL.rstrip("/")
    try:
        with httpx.Client(timeout=2.0, trust_env=False) as client:
            response = client.get(f"{base}/api/tags")
            response.raise_for_status()
            data = response.json()
            return [
                str(item.get("name", ""))
                for item in (data.get("models", []) if isinstance(data, dict) else [])
                if item.get("name")
            ]
    except Exception as exc:
        raise SystemServiceError(
            "Ollama is not reachable; cannot verify installed models.",
            status_code=503,
            code="connection_error",
        ) from exc


def set_active_model(model: str) -> Dict[str, Any]:
    """Validate against installed Ollama models and persist the active model."""
    cleaned = " ".join((model or "").split())
    if not cleaned or len(cleaned) > 200:
        raise SystemServiceError("A valid model name is required.", status_code=422, code="invalid_model")
    installed = _installed_models()
    if cleaned not in installed:
        raise SystemServiceError(
            f"Model '{cleaned}' is not installed in Ollama.",
            status_code=400,
            code="model_not_installed",
        )
    repositories.set_setting("default_model", cleaned)
    return {
        "model": cleaned,
        "installed": True,
        "ollama_connected": True,
        "persisted": True,
    }


# ---------------------------------------------------------------------------
# Scoped Ollama process control
# ---------------------------------------------------------------------------

_ollama_lock = threading.Lock()
_ollama_proc: Optional[subprocess.Popen] = None


def _managed_ollama_pid() -> Optional[int]:
    proc = _ollama_proc
    if proc is None:
        return None
    if proc.poll() is not None:
        return None
    return proc.pid


def _terminate_process_tree(proc: subprocess.Popen) -> None:
    try:
        parent = psutil.Process(proc.pid)
        children = parent.children(recursive=True)
    except Exception:
        parent = None
        children = []
    for child in children:
        try:
            child.terminate()
        except Exception:
            pass
    if parent is not None:
        try:
            parent.terminate()
        except Exception:
            pass
    try:
        proc.wait(timeout=5.0)
    except Exception:
        for child in children:
            try:
                child.kill()
            except Exception:
                pass
        if parent is not None:
            try:
                parent.kill()
            except Exception:
                pass
        try:
            proc.wait(timeout=3.0)
        except Exception:
            pass


def start_ollama() -> Dict[str, Any]:
    """Start ``ollama serve`` if Ollama is not already reachable.

    The command is fixed (no shell, no user-supplied arguments) and the child
    process is tracked so only it can be stopped by ``stop_ollama``.
    """
    global _ollama_proc
    with _ollama_lock:
        probe = _probe_ollama(timeout=0.8)
        if probe["connected"]:
            return {
                "status": "already_running",
                "connected": True,
                "managed": _managed_ollama_pid() is not None,
                "pid": _managed_ollama_pid(),
                "message": "Ollama is already reachable; nothing was started.",
            }
        executable = shutil.which("ollama")
        if not executable:
            raise SystemServiceError(
                "Ollama executable was not found on PATH.",
                status_code=404,
                code="ollama_not_found",
            )
        creationflags = 0
        if os.name == "nt":
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            proc = subprocess.Popen(
                [executable, "serve"],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                shell=False,
                creationflags=creationflags,
                close_fds=True,
            )
        except OSError as exc:
            raise SystemServiceError(
                f"Could not launch Ollama: {exc}",
                status_code=500,
                code="ollama_start_failed",
            ) from exc
        _ollama_proc = proc
        deadline = time.monotonic() + OLLAMA_START_TIMEOUT
        connected = False
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                break
            if _probe_ollama(timeout=0.6)["connected"]:
                connected = True
                break
            time.sleep(0.4)
        return {
            "status": "started" if connected else "starting",
            "connected": connected,
            "managed": proc.poll() is None,
            "pid": proc.pid,
            "message": (
                "Ollama started by elevyn.log."
                if connected
                else "Ollama process launched; waiting for it to accept connections."
            ),
        }


def stop_ollama() -> Dict[str, Any]:
    """Stop Ollama only if this backend started it."""
    global _ollama_proc
    with _ollama_lock:
        proc = _ollama_proc
        if proc is None or proc.poll() is not None:
            _ollama_proc = None
            raise SystemServiceError(
                "Ollama was not started by elevyn.log; refusing to stop an externally managed runtime.",
                status_code=409,
                code="not_managed",
            )
        pid = proc.pid
        _terminate_process_tree(proc)
        _ollama_proc = None
        return {
            "status": "stopped",
            "connected": False,
            "managed": False,
            "pid": pid,
            "message": "Ollama process started by elevyn.log was stopped.",
        }


def ollama_control_state() -> Dict[str, Any]:
    pid = _managed_ollama_pid()
    return {
        "managed_process": pid is not None,
        "pid": pid,
        "executable_available": shutil.which("ollama") is not None,
    }


def shutdown() -> None:
    """Stop the sampler and any Ollama process started by this backend."""
    global _ollama_proc
    try:
        _sampler.stop()
    except Exception:
        pass
    with _ollama_lock:
        proc = _ollama_proc
        _ollama_proc = None
        if proc is not None and proc.poll() is None:
            try:
                _terminate_process_tree(proc)
            except Exception:
                pass


def sampler_started() -> bool:
    _sampler.ensure_started()
    return True
