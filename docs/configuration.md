# Configuration

[← Docs Home](./README.md)

`speckit-rest` uses standard `@nestjs/config` (loading `.env.local`, `.env`, and process environment variables) validated at startup via Zod (`envSchema`).

## Environment variables

| Environment variable | Default | Description |
|---|---|---|
| `SPECKIT_REST_HOST` | `127.0.0.1` | Bind address (set `0.0.0.0` or `::` for cloud/container deployments). |
| `SPECKIT_REST_PORT` | `8765` | TCP port (`0` picks a random free port). |
| `SPECKIT_REST_ROOTS` (path-delimited: `:` on POSIX, `;` on Windows) | *(none)* | Optional root directories to scan for existing `.specify` projects. Defaults to empty — projects are added explicitly via `POST /v1/projects/register` (validates `.specify/` at root). |
| `SPECKIT_REST_READONLY=1` | `false` | Disables every non-read route (`403 read_only_mode`). |
| `SPECKIT_REST_ALLOW_TRUST=1` | `false` | Allows `--trust-integration`, `--trust-extension-urls`, and `--allow-symlinks`. Leave off unless required. |
| `SPECIFY_BIN` | `specify` | Path to the `specify` CLI binary. |
| `SPECKIT_REST_MIN_VERSION` | `1.0.0` | Minimum required `specify` CLI version checked at startup. |
| `SPECKIT_REST_SKIP_VERSION_CHECK=1` | `false` | Skip the startup `specify version --json` check. |
| `SPECKIT_REST_API_KEY` | *(none)* | Single API key (assigned label `"default"`). Recommended for single-key cloud/container deployments. |
| `SPECKIT_REST_API_KEYS` | *(none)* | Comma-separated API keys (`key` or `name:key`, split on the first `:`) for multi-client setups and zero-downtime key rotation. Combined with `SPECKIT_REST_API_KEY` if both are set. |
| `SPECKIT_REST_API_KEY_FILE` | `$XDG_STATE_HOME/speckit-rest/api-key` (or `~/.local/state/speckit-rest/api-key`) | Fallback API key file used only when neither `SPECKIT_REST_API_KEY` nor `SPECKIT_REST_API_KEYS` is set (auto-created with mode `0600`). |
| `SPECKIT_REST_STATE_DIR` | `$XDG_STATE_HOME/speckit-rest` (server default; in-memory when embedded) | Directory for persisting `projects.json`, `groups.json`, `jobs.json`, and `sessions.json` across server restarts. |
| `SPECKIT_REST_GROUPS_DIR` | `<state-dir>/groups` | Directory where Studio creates managed Project Group workspace folders (`0700`) and member symlinks. |
| `SPECKIT_REST_TELEMETRY_LOG` | *(none)* | Append-only JSONL telemetry log file (created mode `0600`). |
| `SPECKIT_REST_RATE_LIMIT` | `0` (disabled) | Max requests per minute per API key (`keyId`) enforced via `@nestjs/throttler` (`429 rate_limited` + `Retry-After`). |
| `SPECKIT_REST_TIMEOUT_MS` | `120000` (2 min) | Timeout for synchronous CLI/script commands. |
| `SPECKIT_REST_JOB_TIMEOUT_MS` | `1800000` (30 min) | Timeout for async job commands (`init`, `workflow run`, `/sdd/*`, `/verify/*`). |
| `SPECKIT_REST_MAX_OUTPUT` | `4194304` (4 MiB) | Max bytes captured per stdout/stderr stream. |
| `SPECKIT_REST_MAX_JOBS` | `200` | Max finished jobs retained in the job store before evicting oldest finished entries. |
| `SPECKIT_REST_ALLOWED_ORIGINS` | *(empty)* | Comma-separated extra browser `Origin` values allowed to call the API (same-origin requests matching `Host` are always allowed). |
| `SPECKIT_REST_KOKORO_MODEL_DIR` | `$XDG_CACHE_HOME/speckit-studio/kokoro/onnx-community/Kokoro-82M-v1.0-ONNX` (or `~/.cache/...`) | Local directory containing the user-provisioned Kokoro-82M ONNX model snapshot (`config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/model_quantized.onnx`). Studio never downloads models. |
| `LOG_LEVEL` | `info` | Fastify logger level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`). |
| `SPECKIT_POWERSHELL_BIN` | `pwsh` | PowerShell executable used when invoking `.specify/scripts/powershell/*.ps1` on Windows. |

> [!NOTE]
> Child processes spawned by `speckit-rest` never inherit any `SPECKIT_REST_*` environment variables, so server API keys cannot leak into project scripts or extensions. Pass GitHub credentials to `specify` via `GH_TOKEN` or `GITHUB_TOKEN` in the server's environment.

## API keys (`SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, `SPECKIT_REST_API_KEY_FILE`)

All configured API keys are unscoped and grant full access to the API (unless `SPECKIT_REST_READONLY=1` is set server-wide). Every key must be at least 16 characters, contain no whitespace, and be unique across the active key set.

- **Single key:** `SPECKIT_REST_API_KEY=sk_...` (reported in `/v1/server` and telemetry as `name: "default"`).
- **Multiple named keys & rotation:**
  ```bash
  SPECKIT_REST_API_KEYS="ci:sk_a1b2c3d4e5f60718_...,dashboard:sk_9988776655443322_..."
  ```
  Entries without `:` are assigned sequential names (`key-1`, `key-2`, ...). To rotate a key, add the new key, roll clients over, remove the old key, and restart `speckit-rest`.
- **Zero-config local file:** When neither env var is set, `speckit-rest` reads `SPECKIT_REST_API_KEY_FILE` (default `~/.local/state/speckit-rest/api-key`) or auto-generates a new `sk_<16hex>_<43base64url>` key into a mode `0600` file (with a `0700` parent directory).

## Persistent jobs & sessions (`SPECKIT_REST_STATE_DIR`)

When `SPECKIT_REST_STATE_DIR` is set:
- `<stateDir>/jobs.json` stores job metadata and up to 64 KiB of log tail per job using atomic temp-file renames (`0600`). On restart, any job that was `queued` or `running` when the previous server stopped is marked `"interrupted"`.
- `<stateDir>/sessions.json` persists multi-turn SDD sessions across restarts.

## Telemetry log (`SPECKIT_REST_TELEMETRY_LOG`)

When `SPECKIT_REST_TELEMETRY_LOG` is configured, every completed HTTP request appends one JSON line:

```json
{"ts":"2026-12-06T07:15:02.114Z","keyId":"a1b2c3d4e5f60718","keyName":"ci-bot","method":"POST","url":"/v1/projects/demo/sdd/plan","status":202,"durationMs":14,"project":"demo"}
```

Raw API keys and request bodies are never written to the telemetry log.

## Recommended production-local launch command

```bash
SPECKIT_REST_ROOTS=~/work/repos:~/personal/repos \
SPECKIT_REST_STATE_DIR=~/.local/state/speckit-rest \
SPECKIT_REST_TELEMETRY_LOG=~/.local/state/speckit-rest/telemetry.jsonl \
SPECKIT_REST_RATE_LIMIT=120 \
node apps/speckit-rest/dist/main.js
```

## Docker Sandbox environment variables (`speckit-acp` / `speckit-rest`)

| Variable | Default | Purpose |
|---|---|---|
| `SPECKIT_SBX_BIN` | `sbx` | Path or executable name for Docker Sandboxes CLI (used by both `speckit-acp` and `speckit-rest`) |
| `SPECKIT_MCP_SANDBOX_DIR` | `apps/speckit-mcp/sandbox-bundle` | Read-only production `speckit-mcp` bundle mounted into sandboxes |
| `SPECKIT_ACP_REAPER_INTERVAL_MS` | `600000` (10 min) | Interval for `speckit-acp`'s orphan sandbox reaper (`speckit-acp-*` only) |
| `SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS` | `60000` (60 s) | Start deadline for creating and attaching to a sandboxed session |

## Automatic session title environment variables (`speckit-acp`)

| Variable | Default | Purpose |
|---|---|---|
| `SPECKIT_ACP_AUTO_TITLE` | `true` | Enable or disable automatic session title generation and native `session_info_update` replacement server-wide (`"true"`, `"false"`, `"1"`, or `"0"`) |
| `SPECKIT_ACP_TITLE_GEN_DELAY_MS` | `1500` | Grace window (ms, non-negative int) waiting for native ACP `session_info_update` before spawning an isolated background title helper |
| `SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS` | `15000` | Hard wall-clock timeout (ms, positive int) per isolated background title generation attempt |
| `SPECKIT_ERD_URL` | `http://127.0.0.1:8768` | Base URL of the dedicated `apps/speckit-erd` service (used by `speckit-acp`, `speckit-mcp`, and `VITE_SPECKIT_ERD_URL` dev proxy) |

### Dedicated ERD Persistence Service (`apps/speckit-erd`)

| Variable | Default | Description |
|----------|---------|-------------|
| `SPECKIT_ERD_HOST` | `127.0.0.1` | Bind host for `speckit-erd` |
| `SPECKIT_ERD_PORT` | `8768` | Bind port for `speckit-erd` |
| `SPECKIT_ERD_STATE_DIR` | `$XDG_STATE_HOME/speckit-erd` | Directory storing `erd.db` (SQLite WAL) and derived `workspaces/<projectId>/` scratch projections |
| `SPECKIT_ERD_API_KEY` | Falls back to `SPECKIT_REST_API_KEY` | Single Bearer API key for `speckit-erd` |
| `SPECKIT_ERD_API_KEY_FILE` | Falls back to `SPECKIT_REST_API_KEY_FILE` / `$XDG_STATE_HOME/speckit-rest/api-key` | Path to shared Studio API-key file (`0600`) |
| `SPECKIT_ERD_READONLY` | `false` | When `true`, blocks all write routes except read-only exports |
| `SPECKIT_ERD_ALLOWED_ORIGINS` | Falls back to `SPECKIT_REST_ALLOWED_ORIGINS` | Extra allowed browser origins for CSRF protection |
| `SPECKIT_SYSTEM_DESIGN_URL` | `http://127.0.0.1:8769` | Base URL of the dedicated `apps/speckit-system-design` service (used by `speckit-acp`, `speckit-mcp`, and `VITE_SPECKIT_SYSTEM_DESIGN_URL` dev proxy) |

### Dedicated System Design Persistence Service (`apps/speckit-system-design`)

| Variable | Default | Description |
|----------|---------|-------------|
| `SPECKIT_SYSTEM_DESIGN_HOST` | `127.0.0.1` | Bind host for `speckit-system-design` (loopback-only by default) |
| `SPECKIT_SYSTEM_DESIGN_PORT` | `8769` | Bind port for `speckit-system-design` |
| `SPECKIT_SYSTEM_DESIGN_STATE_DIR` | `$XDG_STATE_HOME/speckit-system-design` | Directory storing `system-design.db` (SQLite WAL, `0600`) and derived `workspaces/<projectId>/` scratch projections (`0700`) |
| `SPECKIT_SYSTEM_DESIGN_API_KEY` | Falls back to `SPECKIT_REST_API_KEY` | Single Bearer API key for `speckit-system-design` |
| `SPECKIT_SYSTEM_DESIGN_API_KEYS` | Falls back to `SPECKIT_REST_API_KEYS` | Comma-separated named API keys (`key` or `name:key`) for zero-downtime key rotation |
| `SPECKIT_SYSTEM_DESIGN_API_KEY_FILE` | Falls back to `SPECKIT_REST_API_KEY_FILE` / `$XDG_STATE_HOME/speckit-rest/api-key` | Path to shared Studio API-key file (`0600`) |
| `SPECKIT_SYSTEM_DESIGN_READONLY` | `false` | When `true`, blocks all non-read write routes (`403 read_only_mode`) while keeping reads and exports accessible |
| `SPECKIT_SYSTEM_DESIGN_ALLOWED_ORIGINS` | Falls back to `SPECKIT_REST_ALLOWED_ORIGINS` | Extra allowed browser origins for CSRF protection |
| `SPECKIT_SYSTEM_DESIGN_AUDIT_LOG` | *(none)* | Optional append-only JSONL audit log path (`0600`) recording method, path, status, `keyId`, and `projectId` (never raw keys or bodies) |

## Local Voice Dictation (Hex Desktop)

Agent composer voice dictation has **no new `speckit-rest` environment variables**. It requires the Hex desktop app installed and running on the same computer with a ready dictation model and OS microphone access granted to Hex; Studio uses the Hex TypeScript SDK (`@kitlangton/hex`) in `speckit-rest` to discover and control the running app's local API v2 for capture, and Hex's local `/control` API (with the same discovery token) to read the model catalog and switch the selected model. Studio never installs Hex, downloads/installs/verifies models, or captures/transcribes audio in Studio itself; model installation stays in Hex.

- Hex's owner-only local API discovery file is read from its standard per-user data directory (macOS `~/Library/Application Support/hex`, Linux `$XDG_DATA_HOME/hex` or `~/.local/share/hex`, Windows `%APPDATA%\hex`). The SDK also honors Hex's own `HEX_APPLICATION_SUPPORT_DIR` environment variable when Hex runs with a non-default data directory.
- `SPECKIT_REST_READONLY=1` blocks dictation start/stop/cancel and model switching (`403 read_only_mode`); capabilities and the model catalog remain readable so the UI can show read-only/unavailable guidance.
- If Hex is not running or its local API is incompatible, `GET /v1/dictation/capabilities` and `GET /v1/dictation/models` report the reason/guidance and the composer control / Settings selector stay disabled without affecting typing, attachments, or sending.
- Settings → **Voice dictation** shows the currently selected Hex model and language, lists Hex's catalog, enables only models already installed in Hex, and switches models through `POST /v1/dictation/model`. Switching is blocked while a dictation is active or Hex is busy; Studio never initiates model downloads.

## Local Read-Aloud (Kokoro)

Agent response read-aloud uses the local open-weight Kokoro-82M model through the official `kokoro-js@1.2.1` package running inside a `speckit-rest` worker thread. Studio does not install a Python runtime, invoke the `kokoro` CLI, or download/install models. Set `SPECKIT_REST_KOKORO_MODEL_DIR` to a directory containing the `q8` model snapshot files (`config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/model_quantized.onnx`, ~92 MB for the ONNX file). The default model directory is `$XDG_CACHE_HOME/speckit-studio/kokoro/onnx-community/Kokoro-82M-v1.0-ONNX` (fallback `~/.cache/speckit-studio/kokoro/onnx-community/Kokoro-82M-v1.0-ONNX`).

Example manual download using the Hugging Face CLI (`hf`; older installs may use `huggingface-cli download`):

```bash
export MODEL_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/speckit-studio/kokoro/onnx-community/Kokoro-82M-v1.0-ONNX"
mkdir -p "$MODEL_DIR"
hf download onnx-community/Kokoro-82M-v1.0-ONNX \
  --include config.json tokenizer.json tokenizer_config.json onnx/model_quantized.onnx \
  --local-dir "$MODEL_DIR"
export SPECKIT_REST_KOKORO_MODEL_DIR="$MODEL_DIR"
```

- The worker sets `allowRemoteModels = false`, `allowLocalModels = true`, `useFSCache = false`, and `localModelPath` to the parent of the configured model directory before loading. There is no cloud or browser `SpeechSynthesis` fallback; once the files are installed, read-aloud works offline.
- If the directory/files are missing, `GET /v1/speech/capabilities` returns `available: false`, `reason: "speech_model_missing"`, and setup guidance; the UI read-aloud control shows the reason and actionable guidance with **Check again**. No model files or Python/system packages are downloaded or installed by Studio.
- Read-aloud routes are read-only-safe: `SPECKIT_REST_READONLY=1` does not block capabilities, playback lease, or synthesis, and no conversation/draft state is mutated. One active playback lease (30 s TTL, heartbeat renewed) is enforced across Studio tabs; the UI stops/discards playback on session/route/content changes and page hide.
- **Licensing note:** `kokoro-js` and `@huggingface/transformers` are Apache-2.0; transitive `phonemizer` declares Apache-2.0 and bundles eSpeak NG WASM data. Confirm eSpeak NG GPLv3 distribution/compliance obligations during legal/release review before packaging.
