# Settings Academy Guide

**Source:** elevyn.log backend API `PATCH /api/settings` at `127.0.0.1:8010`; frontend at `http://localhost:3000`  
**Key APIs:** `GET /api/settings`, `PATCH /api/settings`, `POST /api/settings/reset`, `GET /api/backup`, `POST /api/backup`, `POST /api/backup/restore`

## 1. Settings API

### 1.1 Known Settings Keys (10 total)

All 10 settings keys are validated via `SETTING_VALIDATORS` in the backend. Only these keys are accepted; any unknown key returns `422 invalid_settings`.

| Key | Type | Validated Range/Values | Description |
|---|---|---|---|
| `default_model` | string | non-empty, max 200 characters | Default AI model to use (e.g., `qwen3.5:4b`) |
| `temperature` | float | 0.0 – 2.0 | Controls randomness of model output |
| `context_length` | integer | 128 – 131072 | Maximum context tokens for the model |
| `max_tokens` | integer | 1 – 131072 | Maximum tokens to generate in a single response |
| `top_p` | float | 0.0 – 1.0 | Nucleus sampling parameter |
| `top_k` | integer | 1 – 200 | Top-k sampling parameter |
| `repeat_penalty` | float | 0.5 – 2.0 | Penalty for token repetition |
| `streaming_enabled` | boolean | `true` or `false` | Whether to enable streaming model responses |
| `memory_retrieval_enabled` | boolean | `true` or `false` | Whether to enable memory retrieval from the knowledge base |
| `thinking_enabled` | boolean | `true` or `false` | Whether the model thinking mode is enabled |

### 1.2 API Endpoints

#### GET `/api/settings`

Returns the current settings document:

```json
{
  "settings": {
    "default_model": "qwen3.5:4b",
    "temperature": "0.7",
    "context_length": "4096",
    "max_tokens": "2048",
    "top_p": "0.9",
    "top_k": "40",
    "repeat_penalty": "1.1",
    "streaming_enabled": "true",
    "memory_retrieval_enabled": "true",
    "thinking_enabled": "false",
    "embedding_model": "nomic-embed-textranking"
  }
}
```

#### PATCH `/api/settings`

Update settings. Body format:
```json
{
  "settings": {
    "temperature": "0.5",
    "thinking_enabled": "true"
  }
}
```

**Validation:**
- Only the 10 known keys are accepted.
- Values must be within the validated ranges.
- **422 Unprocessable Entity** if:
  - Unknown key is provided (e.g., `"bogus_key": "x"`)
  - Value is out of range (e.g., `"temperature": "9.9"`)
  - Boolean value is not `"true"` or `"false"`
  - `default_model` is empty or exceeds 200 characters

**Response on 422:**
```json
{
  "detail": {
    "detail": "Invalid settings: unknown setting 'bogus_key'",
    "type": "invalid_settings",
    "errors": ["unknown setting 'bogus_key'"]
  }
}
```

**Important:** When a PATCH includes both valid and invalid keys:
- Valid keys are **not** applied if any key is invalid (atomic rejection).
- The prior state is preserved; no partial write occurs.

Example: `PATCH /api/settings` with `{"settings": {"bogus_key": "x", "temperature": "0.5"}}`
- Returns `422`
- `temperature` remains at its prior value (not applied)
- `bogus_key` is not added to settings

#### POST `/api/settings/reset`

Reset all settings to factory defaults.

**Response:**
```json
{
  "settings": {
    "default_model": "qwen3.5:4b",
    "temperature": "0.7",
    "context_length": "4096",
    "max_tokens": "2048",
    "top_p": "0.9",
    "top_k": "40",
    "repeat_penalty": "1.1",
    "streaming_enabled": "true",
    "memory_retrieval_enabled": "true",
    "thinking_enabled": "false",
    "embedding_model": "nomic-embed-textranking"
  }
}
```

### 1.2 Settings Validation Details

The backend `SETTING_VALIDATORS` dictionary maps each key to a validator function:

```python
SETTING_VALIDATORS = {
    "default_model": lambda v: v and len(v) <= 200,
    "temperature": lambda v: isinstance(v, (int, float)) and 0.0 <= float(v) <= 2.0,
    "context_length": lambda v: isinstance(v, int) and 128 <= int(v) <= 131072,
    "max_tokens": lambda v: isinstance(v, int) and 1 <= int(v) <= 131072,
    "top_p": lambda v: isinstance(v, (int, float)) and 0.0 <= float(v) <= 1.0,
    "top_k": lambda v: isinstance(v, int) and 1 <= int(v) <= 200,
    "repeat_penalty": lambda v: isinstance(v, (int, float)) and 0.5 <= float(v) <= 2.0,
    "streaming_enabled": lambda v: v in ("true", "false"),
    "memory_retrieval_enabled": lambda v: v in ("true", "false"),
    "thinking_enabled": lambda v: v in ("true", "false"),
}
```

Each validator returns `True` if the value is valid, `False` otherwise. The backend uses these to reject invalid values atomically with `422`.

### 1.3 Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| `422 invalid_settings` when PATCHing valid keys | Prior PATCH may have left state in invalid state | Use `POST /api/settings/reset` to restore factory defaults, then retry |
| `class="undefined"` badges | Backend missing `variant="default"` on badges | Fixed: `security/page.tsx` now uses `variant="default"` on `statusBadge` and `decisionBadge` |
| Settings not persisting | Frontend sending unknown keys | Only the 10 known keys are accepted; unknown keys are atomically rejected |
| `temperature` value snaps back after change | Previous PATCH had invalid key; atomic rejection | Reset with `POST /api/settings/reset`, then PATCH with only valid keys |
| `PATCH` accepts unknown keys (pre-fix) | Backend validator not yet wired | Fixed: `SETTING_VALIDATORS` now rejects unknown keys with `422` |
| Reset doesn't restore custom values | Settings were never custom; only defaults exist | Reset always restores the factory defaults defined in `SETTING_VALIDATORS` |

### 1.4 Settings Change Workflow

1. Navigate to `/settings`
2. Click the **AI Providers** tab (or any tab)
3. Modify a setting value in the input field
4. Click **Save Changes** — `PATCH /api/settings` is called
5. If valid: settings update; if invalid: `422` banner appears
6. Click **Discard** to revert unsaved changes
7. Click **Reset Defaults** — `POST /api/settings/reset` restores factory settings
8. Click **Backup & Recovery** tab → **Create Backup** → saves current settings state
9. **Refresh** → reloads backup list from `/api/backup`
10. **Restore** from backup → restores database from backup filename

## 2. Backup and Recovery

### 2.1 Backup API

| Endpoint | Description |
|---|---|
| `GET /api/backup` | List all backups. Response: `{"backups": [{"filename": "elevyn_backup_2026-12-30", "created_at": "2026-12-30T14:00:00", "size": 1495040}]}` |
| `POST /api/backup` | Create a new backup. Response: `200` with `{"status": "backup created"}` |
| `POST /api/backup/restore` | Restore from backup. Query parameter `filename` specifies which backup to restore. |

**Restore responses:**
- `200` — database restored from backup filename
- `400` — traversal filename (e.g., `../../elevyn.db`); blocked for security
- `409` — non-existent backup filename; honest error

**Traversal protection:**
- `POST /api/backup/restore?filename=../../elevyn.db` → `400`
- `POST /api/backup/restore?filename=elevyn_backup_nope.db` → `409`

### 2.2 Recovery Workflow

1. Click **Backup & Recovery** tab (must click tab first to reveal backup controls)
2. Click **Create Backup** → backup created, filename recorded
3. Click **Refresh** → reloads backup list from `/api/backup`
4. Click **Restore** on newest backup → `POST /api/backup/restore?filename=<name>`
   - If filename is valid: database restored, notice shown
   - If filename is traversal (`../../elevyn.db`): `400` error shown
   - If filename doesn't exist: `409` error shown

### 2.2 Key Takeaways

- **Only 10 known settings keys** are accepted; all others return `422` atomically.
- **Valid ranges** are strictly enforced: temperature 0–2, context_length 128–131072, etc.
- **Atomic rejection:** If any key in a PATCH is invalid, the entire request is rejected; no partial write.
- **Backup/Restore** traversal-protected: `../../elevyn.db` → `400`; missing filename → `409`.
- **Reset** restores factory defaults; valid PATCH values are preserved across resets only if they're in the known keys list.
- All settings APIs require loopback Origin header; non-loopback → 403.
- The full settings UI with 6 tabs is documented in the Academy module.

## 3. Settings UI (Frontend)

The Settings page at `/settings` has 6 tabs, toggled via a `tablist` with `aria-controls` and `tabpanel`:

| Tab | Content |
|---|---|
| **General** | System info blocks, model/configuration summary |
| **AI Providers** | Model temperature, streaming, thinking enabled, provider CRUD |
| **Memory** | Memory retrieval status, memory entries |
| **Terminal** | Terminal configuration and status |
| **Backup & Recovery** | Backup create, refresh, restore, traversal protection |
| **System** | System information, security status |

**Each tab renders distinct content**; the Backup & Recovery tab is the only one that shows Create Backup/Refresh/Restore controls.

**Backup & Recovery tab flow:**
- Tab must be clicked first to reveal backup controls
- Create Backup → 200 → filename added to list
- Refresh → reloads list from `/api/backup`
- Restore on newest button → `POST /api/backup/restore?filename=<name>`

**Badge variants:** `statusBadge` and `decisionBadge` always have `variant="default"` specified (no more `class="undefined"`).

## 4. Key Takeaways

- **Only 10 known settings keys** are accepted; all others return `422 invalid_settings` atomically.
- **Valid ranges** are strictly enforced for all numeric settings.
- **Atomic rejection:** Any invalid key in a PATCH causes the entire request to be rejected; no partial write.
- **Backup/Restore** is traversal-protected; `../../elevyn.db` → `400`; missing filename → `409`.
- **Reset** restores factory defaults; valid PATCH values are preserved only if they use known keys.
- **All 6 tabs** render distinct content; Backup & Recovery is the only tab with create/refresh/restore controls.
- **Badges** always have `variant="default"` (no more `class="undefined"`).
- Settings PATCH with valid keys applied; invalid keys rejected; Reset restores factory defaults.
- The Settings Academy module documents all 6 tabs, validation, and backup/recovery workflow.

## 5. Known Limitations (from KNOWN_LIMITATIONS.md)

- PowerShell console UTF-8 mojibake (fixed in terminal/page.tsx; actual file-state clean via Python)
- All QA/fixes remain uncommitted on top of `34b4c58`
- WireGuard VPN not installed → only status/peer config testable
- Ollama inference may be slow/503 → avoid inference-dependent tests
