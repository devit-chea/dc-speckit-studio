# API Reference

[← Docs Home](./README.md)

For interactive exploration and live requests, open **`http://127.0.0.1:8765/docs/`** (Scalar API Reference & API Client) or download the OpenAPI 3.1 spec from `/docs/openapi.json`, `/docs/openapi.yaml`, or `/v1/openapi.json`.

See also:
- [Daily SDD Operations](./daily-sdd.md) for `/sdd/*` endpoints
- [Workspaces & Verification](./workspaces-verify.md) for `/bugs/*`, `/assessments/*`, `/config/*`, and `/verify/*` endpoints

---

## Conventions

- **Auth:** Send `Authorization: Bearer <api-key>` on all `/v1/*` endpoints. All configured API keys are unscoped and grant full access unless the server is started with `SPECKIT_REST_READONLY=1`.
- **Parameter transport:** `GET` and `DELETE` endpoints take parameters in the **query string**; `POST` and `PUT` endpoints take a **JSON object body** (`Content-Type: application/json`). Path parameters (`{projectId}`, `{extension}`, etc.) come from the URL.
- **Async execution:** Long-running commands (`async` below) return `202 Accepted` with `Location: /v1/jobs/{id}`. Pass `?async=true` to force any synchronous CLI route to run as a background job.
- **Confirmation gate:** Endpoints marked `confirm` require `"confirm": true` in the JSON body (or `?confirm=true` on `DELETE`), else `428 confirmation_required`.
- **Per-project locking:** Mutating commands on the same project execute serially; read-only requests run concurrently without waiting.

## Response envelope

Every wrapped CLI command and helper script returns this uniform JSON structure:

```json
{
  "ok": true,
  "command": "extension list",
  "argv": ["extension", "list", "--json"],
  "exitCode": 0,
  "format": "json",
  "data": [],
  "durationMs": 412
}
```

| Field | Description |
|---|---|
| `ok` | `true` when `exitCode === 0`, otherwise `false`. |
| `command` | Human-readable CLI command label. |
| `argv` | Exact argv array passed to `specify` (or script). |
| `exitCode` | Process exit code (`null` on spawn error, timeout, or cancel). |
| `format` | `"json"` when the CLI returned JSON (`data` populated), else `"text"` (`stdout` populated, ANSI stripped). |
| `data` | Parsed JSON payload from `--json` commands. |
| `parsed` | Best-effort structured extraction (`{ kind: "table" \| "blocks" \| "empty", items: [...] }`) for text-only CLI list/search commands. |
| `stdout` / `stderr` | Captured text output (ANSI stripped). |
| `error` | `{ code, message, details? }` on failure. |
| `durationMs` | Execution duration in milliseconds. |
| `truncated` | Present and `true` if stdout/stderr hit `SPECKIT_REST_MAX_OUTPUT`. |

## HTTP status codes

| Status | Meaning |
|---|---|
| `200` / `201` | Synchronous operation succeeded. |
| `202` | Accepted as a background job (`Location: /v1/jobs/{id}`). |
| `400` | Validation error, malformed JSON, or unknown parameter. |
| `401` | Missing or invalid API key (`"Missing or invalid API key"`). |
| `403` | `bad_origin`, `read_only_mode`, `trust_disabled`, or `path_not_allowed`. |
| `404` | Unknown project, job, route, or file. |
| `409` | `not_a_project` (no `.specify/` directory) or `script_missing`. |
| `413` | File exceeds 1 MiB limit. |
| `422` | Underlying CLI command exited non-zero (`error.code: "command_failed"`). |
| `428` | `confirmation_required` — resend with `confirm: true`. |
| `429` | `rate_limited` — retry after `Retry-After` seconds. |
| `502` | `spawn_failed` or `mcp_disconnected`. |
| `504` | `timeout` — command exceeded timeout and its process tree was terminated. |

---

## System, Docs, Jobs & MCP Bridge

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/healthz` | *(public)* | Liveness probe (`{ "ok": true }`). |
| `GET` | `/docs/` | *(public)* | Scalar API Reference & API Client UI (`/docs` redirects `301` → `/docs/`). |
| `GET` | `/docs/openapi.json` | *(public)* | OpenAPI 3.1 JSON spec for Scalar. |
| `GET` | `/docs/openapi.yaml` | *(public)* | OpenAPI 3.1 YAML spec for Scalar. |
| `GET` | `/v1/server` | `read` | Server version, detected `specifyVersion`, roots list, persistence/telemetry/rate-limit flags, caller `auth` (`keyId`, `name`). |
| `GET` | `/v1/openapi.json` | `read` | Authenticated OpenAPI 3.1 JSON spec. |

## Project Groups (Virtual Monorepo Workspaces)

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/v1/groups` | `read` | List managed Project Groups with live member link health and `.specify` status. |
| `POST` | `/v1/groups` | `write` | Create a managed Project Group workspace directory (`<groupsDir>/<id>`, mode `0700`). |
| `GET` | `/v1/groups/{groupId}` | `read` | Fetch one Project Group and live member link health. |
| `PATCH` | `/v1/groups/{groupId}` | `write` | Rename a Project Group or update its description. |
| `GET` | `/v1/groups/{groupId}/deletion-preview` | `read` | Inspect group-owned entries (including `.specify`) vs. symlinked external targets prior to deletion. |
| `DELETE` | `/v1/groups/{groupId}` | `write` | Delete a group (`confirm: true` required). Unlinks symlinks first; never deletes external linked repositories. |
| `POST` | `/v1/groups/{groupId}/members` | `write` | Link any local folder (with or without `.specify`) as a subdirectory symlink inside the group root. |
| `PATCH` | `/v1/groups/{groupId}/members/{alias}` | `write` | Rename a member alias and/or relink to a new target path. |
| `POST` | `/v1/groups/{groupId}/members/{alias}/repair` | `write` | Recreate a missing or drifted member symlink on disk. |
| `DELETE` | `/v1/groups/{groupId}/members/{alias}` | `write` | Unlink a member symlink without modifying the external target folder. |
| `POST` | `/v1/groups/{groupId}/init` | `write` | Initialize an optional `.specify` workspace inside the group root via non-interactive `specify init`. |
| `GET` | `/v1/commands` | `read` | Machine-readable inventory of all 93 wrapped CLI commands. |
| `GET` | `/v1/projects` | `read` | List projects discovered under configured roots plus registered full-path projects (`id`, `path`, `root`, `initialized`, `source`). |
| `POST` | `/v1/projects/register` | `write` | Register an existing project by full absolute directory path (`{ "path": "/abs/path", "id"?: "alias" }`). Strictly validates that a real `.specify/` directory exists directly at the root of `path` (returns `422 missing_specify_dir` if absent, `400` if relative, `404` if missing, `409` on ID conflict). Persisted to `<stateDir>/projects.json` when `--state-dir` is enabled. |
| `DELETE` | `/v1/projects/{projectId}/registration` | `write` | Unregister a previously added full-path project without touching any files on disk. |
| `GET` | `/v1/jobs` | `read` | List recent jobs (`?limit=1..200`, default `50`). |
| `GET` | `/v1/jobs/{id}` | `read` | Get one job including `status`, `log` tail, and `result` envelope. |
| `DELETE` | `/v1/jobs/{id}` | `write` | Request cancellation and terminate the job's process tree (`202` if running, `200` if already finished). |
| `GET` | `/v1/jobs/{id}/events` | `read` | Server-Sent Events (`text/event-stream`): emits `status`, `log`, and `done` events, with 15s keepalive pings. |
| `POST` | `/v1/mcp` | `read` | JSON-RPC 2.0 HTTP bridge to `specify mcp` (read-only stdio server). Supports `initialize`, `notifications/initialized`, `tools/list`, `tools/call`. |

### Example: calling `specify mcp` over HTTP

```bash
curl -s -H "Authorization: Bearer $API_KEY" -H 'content-type: application/json' \
  -X POST "$BASE/v1/mcp" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}' | jq

curl -s -H "Authorization: Bearer $API_KEY" -H 'content-type: application/json' \
  -X POST "$BASE/v1/mcp" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'

curl -s -H "Authorization: Bearer $API_KEY" -H 'content-type: application/json' \
  -X POST "$BASE/v1/mcp" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' | jq
```

---

## Wrapped `specify` CLI routes (93 commands)

> [!NOTE]
> `specify init` is deliberately disabled: `speckit-rest` starts with no default root project and requires adding existing `.specify` repositories via `POST /v1/projects/register`.

### Global (4)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `GET` | `/v1/version` | `specify version` | read, json, sync | CLI version, runtime, and feature flags (`?features=true`) |
| `GET` | `/v1/check` | `specify check` | read, text, sync | Check that required tools are installed |
| `GET` | `/v1/self/check` | `specify self check` | read, text, sync | Check for a newer `specify` release |
| `POST` | `/v1/self/upgrade` | `specify self upgrade` | danger, text, async, confirm *(unless `dry_run`)* | Upgrade the `specify` CLI in place |

### Extensions (12)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/extensions` | `specify extension list` | read, json, sync | List installed extensions (`?available=`, `?all=`) |
| `GET` | `/v1/projects/{projectId}/extensions/search` | `specify extension search` | read, text, sync | Search extension catalogs (`?query=`, `?tag=`, `?author=`, `?verified=`) |
| `GET` | `/v1/projects/{projectId}/extensions/{extension}` | `specify extension info` | read, json, sync | Show an extension (`?versions=true`) |
| `POST` | `/v1/projects/{projectId}/extensions` | `specify extension add` | write, text, async | Install an extension (`extension`, `dev`, `from`, `force`, `priority`, `version`) |
| `DELETE` | `/v1/projects/{projectId}/extensions/{extension}` | `specify extension remove` | danger, text, sync, confirm | Remove an extension (`?keep_config=true&confirm=true`) |
| `POST` | `/v1/projects/{projectId}/extensions/{extension}/enable` | `specify extension enable` | write, text, sync | Enable an extension |
| `POST` | `/v1/projects/{projectId}/extensions/{extension}/disable` | `specify extension disable` | write, text, sync | Disable an extension |
| `PUT` | `/v1/projects/{projectId}/extensions/{extension}/priority` | `specify extension set-priority` | write, text, sync | Set extension priority (`{ "priority": 5 }`) |
| `POST` | `/v1/projects/{projectId}/extensions/update` | `specify extension update` | write, text, async | Update one or all extensions (`{ "extension"?: "jira" }`) |
| `GET` | `/v1/projects/{projectId}/extensions/catalogs` | `specify extension catalog list` | read, text, sync | List extension catalogs |
| `POST` | `/v1/projects/{projectId}/extensions/catalogs` | `specify extension catalog add` | write, text, sync | Add an extension catalog (`url`, `name`, `priority`, `install_allowed`, `description`) |
| `DELETE` | `/v1/projects/{projectId}/extensions/catalogs/{name}` | `specify extension catalog remove` | write, text, sync | Remove an extension catalog |

### Presets (13)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/presets` | `specify preset list` | read, json, sync | List installed presets |
| `GET` | `/v1/projects/{projectId}/presets/search` | `specify preset search` | read, text, sync | Search preset catalogs (`?query=`, `?tag=`, `?author=`) |
| `GET` | `/v1/projects/{projectId}/presets/resolve/{template}` | `specify preset resolve` | read, text, sync | Resolve which preset provides a template |
| `GET` | `/v1/projects/{projectId}/presets/{preset}` | `specify preset info` | read, json, sync | Show a preset (`?versions=true`) |
| `POST` | `/v1/projects/{projectId}/presets` | `specify preset add` | write, text, async | Install a preset |
| `DELETE` | `/v1/projects/{projectId}/presets/{preset}` | `specify preset remove` | danger, text, sync, confirm | Remove a preset |
| `POST` | `/v1/projects/{projectId}/presets/{preset}/enable` | `specify preset enable` | write, text, sync | Enable a preset |
| `POST` | `/v1/projects/{projectId}/presets/{preset}/disable` | `specify preset disable` | write, text, sync | Disable a preset |
| `PUT` | `/v1/projects/{projectId}/presets/{preset}/priority` | `specify preset set-priority` | write, text, sync | Set preset priority |
| `POST` | `/v1/projects/{projectId}/presets/{preset}/update` | `specify preset update` | write, text, async | Update a preset |
| `GET` | `/v1/projects/{projectId}/presets/catalogs` | `specify preset catalog list` | read, text, sync | List preset catalogs |
| `POST` | `/v1/projects/{projectId}/presets/catalogs` | `specify preset catalog add` | write, text, sync | Add a preset catalog |
| `DELETE` | `/v1/projects/{projectId}/presets/catalogs/{name}` | `specify preset catalog remove` | write, text, sync | Remove a preset catalog |

### Bundles (13)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/bundles/search` | `specify bundle search` | read, json, sync | Search bundle catalogs |
| `GET` | `/v1/projects/{projectId}/bundles` | `specify bundle list` | read, json, sync | List installed bundles |
| `GET` | `/v1/projects/{projectId}/bundles/{bundle}` | `specify bundle info` | read, json, sync | Show a bundle |
| `POST` | `/v1/projects/{projectId}/bundles` | `specify bundle add` | write, text, async | Add a bundle |
| `POST` | `/v1/projects/{projectId}/bundles/install` | `specify bundle install` | write, text, async | Install a bundle |
| `DELETE` | `/v1/projects/{projectId}/bundles/{bundle}` | `specify bundle remove` | danger, text, sync, confirm | Remove a bundle |
| `POST` | `/v1/projects/{projectId}/bundles/update` | `specify bundle update` | write, text, async | Update one or all bundles |
| `GET` | `/v1/projects/{projectId}/bundles/validate` | `specify bundle validate` | read, text, sync | Validate a bundle directory |
| `POST` | `/v1/projects/{projectId}/bundles/build` | `specify bundle build` | write, text, sync | Build a bundle archive |
| `POST` | `/v1/projects/{projectId}/bundles/init` | `specify bundle init` | write, text, sync | Scaffold a new bundle |
| `GET` | `/v1/projects/{projectId}/bundles/catalogs` | `specify bundle catalog list` | read, text, sync | List bundle catalogs |
| `POST` | `/v1/projects/{projectId}/bundles/catalogs` | `specify bundle catalog add` | write, text, sync | Add a bundle catalog |
| `DELETE` | `/v1/projects/{projectId}/bundles/catalogs` | `specify bundle catalog remove` | write, text, sync | Remove a bundle catalog (`?id_or_url=`) |

### Integrations (13)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/integrations` | `specify integration list` | read, text, sync | List coding-agent integrations (`?catalog=true`) |
| `GET` | `/v1/projects/{projectId}/integrations/status` | `specify integration status` | read, json, sync | Integration status |
| `GET` | `/v1/projects/{projectId}/integrations/search` | `specify integration search` | read, text, sync | Search integrations |
| `GET` | `/v1/projects/{projectId}/integrations/{integration}` | `specify integration info` | read, text, sync | Show an integration |
| `POST` | `/v1/projects/{projectId}/integrations` | `specify integration install` | write, text, async | Install an integration |
| `DELETE` | `/v1/projects/{projectId}/integrations` | `specify integration uninstall` | danger, text, sync, confirm | Uninstall an integration (`?key=&confirm=true`) |
| `POST` | `/v1/projects/{projectId}/integrations/switch` | `specify integration switch` | danger, text, async, confirm | Switch active integration |
| `POST` | `/v1/projects/{projectId}/integrations/use` | `specify integration use` | write, text, sync | Set default integration |
| `POST` | `/v1/projects/{projectId}/integrations/upgrade` | `specify integration upgrade` | write, text, async | Upgrade an integration |
| `POST` | `/v1/projects/{projectId}/integrations/scaffold` | `specify integration scaffold` | write, text, sync | Scaffold a new integration |
| `GET` | `/v1/projects/{projectId}/integrations/catalogs` | `specify integration catalog list` | read, text, sync | List integration catalogs |
| `POST` | `/v1/projects/{projectId}/integrations/catalogs` | `specify integration catalog add` | write, text, sync | Add an integration catalog |
| `DELETE` | `/v1/projects/{projectId}/integrations/catalogs/{index}` | `specify integration catalog remove` | write, text, sync | Remove an integration catalog by index |

### Events & Artifacts (4)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `POST` | `/v1/projects/{projectId}/events/run` | `specify event run` | write, text, sync | Run an event-driven command (`command_name`, `event_name`, optional `timeout`) |
| `GET` | `/v1/projects/{projectId}/artifacts` | `specify artifact list` | read, json, sync | List commands, templates, scripts, and hooks |
| `GET` | `/v1/projects/{projectId}/artifacts/{name}` | `specify artifact info` | read, json, sync | Show one artifact and its composition stack (`?kind=`) |
| `GET` | `/v1/projects/{projectId}/artifacts/lookup` | `specify artifact lookup` | read, json, sync | Look up an artifact (`?lookup_id=`) |

### Workflows, Steps, Functions & Overlays (34)

| Method | Path | CLI command | Attributes | Summary |
|---|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/workflows` | `specify workflow list` | read, text, sync | List installed workflows |
| `GET` | `/v1/projects/{projectId}/workflows/search` | `specify workflow search` | read, text, sync | Search workflow catalogs |
| `GET` | `/v1/projects/{projectId}/workflows/{workflow}` | `specify workflow info` | read, text, sync | Show a workflow |
| `POST` | `/v1/projects/{projectId}/workflows` | `specify workflow add` | write, text, async | Install a workflow |
| `DELETE` | `/v1/projects/{projectId}/workflows/{workflow}` | `specify workflow remove` | danger, text, sync, confirm | Remove a workflow |
| `POST` | `/v1/projects/{projectId}/workflows/update` | `specify workflow update` | write, text, async | Update one or all workflows |
| `POST` | `/v1/projects/{projectId}/workflows/{workflow}/enable` | `specify workflow enable` | write, text, sync | Enable a workflow |
| `POST` | `/v1/projects/{projectId}/workflows/{workflow}/disable` | `specify workflow disable` | write, text, sync | Disable a workflow |
| `GET` | `/v1/projects/{projectId}/workflows/{workflow}/resolve` | `specify workflow resolve` | read, text, sync | Resolve a workflow with overlays applied |
| `POST` | `/v1/projects/{projectId}/workflows/runs` | `specify workflow run` | write, json, async | Start a workflow run (`source`, `input`) |
| `POST` | `/v1/projects/{projectId}/workflows/runs/{run}/resume` | `specify workflow resume` | write, json, async | Resume a paused workflow run (`input`) |
| `GET` | `/v1/projects/{projectId}/workflows/runs` | `specify workflow status` | read, json, sync | Status of recent runs |
| `GET` | `/v1/projects/{projectId}/workflows/runs/{run}` | `specify workflow status` | read, json, sync | Status of one run |
| `GET` | `/v1/projects/{projectId}/workflows/runs/{run}/definition` | `specify workflow definition` | read, json, sync | Definition a run was started with |
| `GET` | `/v1/projects/{projectId}/workflows/catalogs` | `specify workflow catalog list` | read, text, sync | List workflow catalogs |
| `POST` | `/v1/projects/{projectId}/workflows/catalogs` | `specify workflow catalog add` | write, text, sync | Add a workflow catalog |
| `DELETE` | `/v1/projects/{projectId}/workflows/catalogs/{index}` | `specify workflow catalog remove` | write, text, sync | Remove a workflow catalog by index |
| `GET` | `/v1/projects/{projectId}/workflows/steps` | `specify workflow step list` | read, text, sync | List custom step types |
| `GET` | `/v1/projects/{projectId}/workflows/steps/search` | `specify workflow step search` | read, text, sync | Search step catalogs |
| `GET` | `/v1/projects/{projectId}/workflows/steps/{step}` | `specify workflow step info` | read, text, sync | Show a step type |
| `POST` | `/v1/projects/{projectId}/workflows/steps` | `specify workflow step add` | write, text, async | Install a step type |
| `DELETE` | `/v1/projects/{projectId}/workflows/steps/{step}` | `specify workflow step remove` | write, text, sync | Remove a step type |
| `GET` | `/v1/projects/{projectId}/workflows/steps/catalogs` | `specify workflow step catalog list` | read, text, sync | List step catalogs |
| `POST` | `/v1/projects/{projectId}/workflows/steps/catalogs` | `specify workflow step catalog add` | write, text, sync | Add a step catalog |
| `DELETE` | `/v1/projects/{projectId}/workflows/steps/catalogs/{index}` | `specify workflow step catalog remove` | write, text, sync | Remove a step catalog by index |
| `GET` | `/v1/projects/{projectId}/workflows/functions` | `specify workflow function list` | read, json, sync | List workflow functions |
| `POST` | `/v1/projects/{projectId}/workflows/functions` | `specify workflow function add` | write, text, async | Install a workflow function |
| `DELETE` | `/v1/projects/{projectId}/workflows/functions/{function}` | `specify workflow function remove` | write, text, sync | Remove a workflow function |
| `GET` | `/v1/projects/{projectId}/workflows/{workflow}/overlays` | `specify workflow overlay list` | read, text, sync | List overlays for a workflow |
| `POST` | `/v1/projects/{projectId}/workflows/overlays` | `specify workflow overlay add` | write, text, sync | Add a workflow overlay |
| `POST` | `/v1/projects/{projectId}/workflows/{workflow}/overlays/{overlay}/enable` | `specify workflow overlay enable` | write, text, sync | Enable an overlay |
| `POST` | `/v1/projects/{projectId}/workflows/{workflow}/overlays/{overlay}/disable` | `specify workflow overlay disable` | write, text, sync | Disable an overlay |
| `DELETE` | `/v1/projects/{projectId}/workflows/{workflow}/overlays/{overlay}` | `specify workflow overlay remove` | write, text, sync | Remove an overlay |
| `PUT` | `/v1/projects/{projectId}/workflows/{workflow}/overlays/{overlay}/priority` | `specify workflow overlay set-priority` | write, text, sync | Set overlay priority |

### Deliberately excluded CLI options

- `init --skip-tls` — disables TLS verification; never exposed remotely.
- `init --debug` — debug tracing may print secrets.
- `init --github-token` — secrets must not travel in `argv`; set `GH_TOKEN`/`GITHUB_TOKEN` in the server environment.
- `init --non-interactive` — always forced automatically because stdin is closed.
- `specify mcp` — exposed via the dedicated JSON-RPC 2.0 bridge at `POST /v1/mcp` rather than as a shell command.

## ERD & Schema Designer (`apps/speckit-erd`, `/v1/erd/*`)

Served by the dedicated NestJS + Drizzle SQLite service (`apps/speckit-erd`, default `http://127.0.0.1:8768`, Swagger/Scalar docs at `/docs`):

| Method | Path | Summary |
|--------|------|---------|
| `GET` | `/healthz` · `/v1/erd/info` | Service liveness probe and authenticated project/conversation counts |
| `GET` / `POST` | `/v1/erd/projects` | List or create isolated standalone Schema Projects |
| `GET` / `PATCH` / `DELETE` | `/v1/erd/projects/{projectId}` | Get project detail, update metadata, or delete (`confirm=true` required) |
| `POST` | `/v1/erd/projects/{projectId}/duplicate` | Duplicate a Schema Project into a new isolated workspace (conversations are not cloned) |
| `GET` | `/v1/erd/projects/{projectId}/deletion-preview` | Preview entity/diagram/snapshot/conversation counts removed by deletion |
| `GET` / `PATCH` / `POST` | `/v1/erd/projects/{projectId}/schema` · `/schema/batch` · `/schema/operations` | Read canonical schema or apply atomic `SchemaMutationOp[]` with `expectedRevision` lock (`409 version_conflict`) |
| `GET` | `/v1/erd/projects/{projectId}/search` | Indexed SQLite search across 1,000+ tables, columns, indexes, relationships, enums, and domains |
| `GET` | `/v1/erd/projects/{projectId}/tables/{tableId}/neighborhood` | Retrieve 1-hop or 2-hop related tables and foreign-key relationships |
| `POST` | `/v1/erd/projects/{projectId}/impact-preview` | Compute blast radius before destructive mutations |
| `GET` | `/v1/erd/projects/{projectId}/diagnostics` | Run 11 production schema quality validation checks (including Tarjan SCC cycles) |
| `GET` / `POST` / `PUT` / `DELETE` | `/v1/erd/projects/{projectId}/diagrams` · `/diagrams/{diagramId}` | Manage independent Sub-Diagrams sharing one canonical schema |
| `GET` / `POST` / `DELETE` | `/v1/erd/projects/{projectId}/snapshots` · `/snapshots/diff` · `/restore` | Named checkpoints, structural + DDL diff, and confirmation-gated restore |
| `POST` / `GET` | `/v1/erd/projects/{projectId}/import/preview` · `/import/apply` · `/export` | Offline DBML, SQL DDL, JSON import and SQL, DBML, Markdown, JSON, `.drawio` XML export |
| `GET` / `POST` | `/v1/erd/projects/{projectId}/proposals` · `/{proposalId}/apply` · `/reject` | Human-reviewed AI Change Proposals (linked to optional `conversationId`) and atomic undoable apply |
| `GET` | `/v1/erd/conversations` | Bulk-list active ERD conversations across projects for sidebar hydration |
| `GET` / `POST` | `/v1/erd/projects/{projectId}/conversations` | List or create/upsert per-project ERD conversations saving `gatewaySessionId` + `harnessSessionId` |
| `PATCH` / `DELETE` | `/v1/erd/projects/{projectId}/conversations/{conversationId}` | Rename, archive, sync harness session ID, or confirm-delete (`confirm=true`) a conversation |

## Agent Composer Voice Dictation (`/v1/dictation/*`)

Local-only speech-to-text for the shared agent chat composer. `speckit-rest` bridges to the user's running Hex desktop app through the Hex TypeScript SDK (`@kitlangton/hex`) for capture and Hex's local `/control` API (same owner-only discovery token) for model catalog/selection; audio is captured and transcribed inside Hex on the local machine and never enters Studio code, logs, telemetry, or disk. All routes require `Authorization: Bearer <api-key>` and existing Origin/CSRF/rate-limit guards; `POST` routes are blocked by `SPECKIT_REST_READONLY=1` (`403 read_only_mode`).

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| `GET` | `/v1/dictation/capabilities` | Bearer | Probe local Hex desktop dictation availability (bounded 2 s). Returns `200 { ok, available, reason?, message?, guidance?, maxDurationMs: 300000, stopTimeoutMs: 55000 }`. Reasons: `hex_not_running`, `hex_incompatible`, `capture_unavailable`, `unavailable`. |
| `GET` | `/v1/dictation/models` | Bearer | Read Hex's model catalog plus current selection and switch availability (bounded 5 s). Returns `200 { ok: true, available, reason?, message?, guidance?, models: [{ id, name, installed, selected, languages, size?, source?, supportsLanguageDetection?, architecture? }], selected: { model, name?, language? } \| null, canSelect, busy, preparing }`. When Hex is unavailable, `available: false` with empty `models` and `selected: null`. Only models with `installed: true` can be selected. |
| `POST` | `/v1/dictation/model` | Bearer, write | Switch Hex's selected dictation model to an installed model (`200 { ok, ...same catalog shape... }`). Body `{ "model": "<Hex model id>" }` validated as `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`; never downloads or installs models. `400 invalid_model` for malformed/unknown ids, `409 model_not_installed` when Hex reports the model is not installed, `409 dictation_busy` while a Studio dictation is active or Hex is busy, `502 model_switch_failed` for other Hex switch failures/timeouts (20 s bound), `503 dictation_unavailable` when Hex is unavailable. |
| `POST` | `/v1/dictation/sessions` | Bearer, write | Start the single active dictation session (`201 { ok, session: { id, state: "recording", startedAt, maxDurationMs, stopTimeoutMs } }`). Second start or Hex busy → `409 dictation_busy`. Hex missing/incompatible/mic unavailable → `503`; start timeout → `504`. |
| `GET` | `/v1/dictation/sessions/{id}/events` | Bearer | Server-Sent Events stream (`text/event-stream`, 15 s keep-alive comments). Emits JSON `data:` events: `{type:"state",state:"recording"|"transcribing",...}`, `{type:"level",rmsDb,peakDb}` (throttled ≤20/s, latest-only), then exactly one terminal `{type:"result",transcript,durationMs,autoStopped}` or `{type:"error",code,message,guidance?}`, or `{type:"state",state:"cancelled"}`. Session id must match `^[0-9a-f]{32}$`. |
| `POST` | `/v1/dictation/sessions/{id}/stop` | Bearer, write | Stop recording and transcribe; `202 { ok, sessionId, state:"transcribing", autoStopped }` while active/transcribing (idempotent, no duplicate finish). Terminal tombstone (≤30 s) returns `200 { ok, sessionId, state, cancelled:false }`. Result/error arrives on the SSE stream. |
| `POST` | `/v1/dictation/sessions/{id}/cancel` | Bearer, write | Cancel active recording/transcribing, discard pending/late results, close subscribers: `200 { ok, sessionId, cancelled, state }`. Idempotent while tombstone exists; unknown/expired id → `404 dictation_session_not_found`. |

**Bounds**: 5-minute recording auto-stop (`autoStopped: true` notice), 55 s stop-to-terminal deadline (`transcription_timeout`), 10 s start timeout (`dictation_timeout`), 2 s SSE disconnect grace cancel, 5 s model catalog read, 20 s model switch, terminal tombstone 30 s (id + terminal state only, never transcript), transcript capped at 256 KiB UTF-8 (`transcript_too_large`). No transcript or level values are written to logs or telemetry; audio never passes through Studio.

**Error codes**: `dictation_busy` (409), `dictation_unavailable` (503 with `details.reason`/`details.guidance`), `microphone_unavailable` (503/SSE), `dictation_timeout` (504), `dictation_failed` (502/SSE), `transcription_timeout` (SSE), `transcript_too_large` (SSE), `dictation_session_not_found` (404), `invalid_model` (400), `model_not_installed` (409), `model_switch_failed` (502), plus standard `unauthorized`, `bad_origin`, `read_only_mode`, `rate_limited`.

## Agent Response Read-Aloud (`/v1/speech/*`)

Local-only text-to-speech for completed agent responses using the open-weight Kokoro-82M model through `kokoro-js` in a `speckit-rest` worker thread. Model files are user-provisioned and loaded with remote model fetching disabled; reply text and generated PCM audio are never logged, telemetered, or persisted. All routes require `Authorization: Bearer <api-key>` and existing Origin/CSRF/rate-limit guards. None of the routes are `@Mutating()`, so read-aloud remains available under `SPECKIT_REST_READONLY=1`.

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| `GET` | `/v1/speech/capabilities` | Bearer | Probe the local Kokoro model directory (bounded 2 s filesystem check, no model load or download). Returns `200 { ok: true, available: true, engine: "kokoro", model: "Kokoro-82M-v1.0-ONNX", voice: "af_heart", speed: 1, sampleRate: 24000, dtype: "q8" }` or `200 { ok: true, available: false, reason: "speech_model_missing" \| "speech_unavailable", guidance }`. |
| `POST` | `/v1/speech/playback` | Bearer | Acquire the single active in-memory playback lease (no body; `201 { ok: true, playback: { id, expiresAt, expiresAtIso } }`; `id` is 32 lowercase hex chars, TTL 30 s). A second acquire while active returns `409 { error: { code: "speech_busy", message, details: { retryAfterMs } } }`. |
| `POST` | `/v1/speech/playback/{id}/renew` | Bearer | Renew an active lease by 30 s (`200 { ok: true, playback: {...} }`). Malformed id → `400 invalid_request`; unknown/expired → `404 speech_session_not_found`. |
| `POST` | `/v1/speech/playback/{id}/release` | Bearer | Release the lease idempotently (`200 { ok: true, released: true \| false }`; malformed/unknown/expired also returns `200` with `released: false`). |
| `POST` | `/v1/speech/synthesize` | Bearer | Synthesize one speech segment locally. Requires header `x-speech-playback-id: <active 32-hex lease id>` and JSON body `{ "text": "<1..2000 chars>", "voice"?: "<Kokoro voice id>", "speed"?: 0.5..2 }` (voice/speed optional; defaults `af_heart`/`1`; unknown voice or out-of-range speed → `400 invalid_request`). Returns `200` with `Content-Type: audio/L16; rate=24000; channels=1`, `Cache-Control: no-store`, `Content-Length`, and raw little-endian signed 16-bit mono PCM at 24 kHz. Errors use the standard envelope: `400 invalid_request` / `speech_text_too_long`, `409 speech_session_not_found` (lease missing/mismatched/expired) or `speech_busy` (queue full), `500 speech_failed`, `503 speech_model_missing` / `speech_unavailable`, `504 speech_timeout`. |

**Configuration**: `SPECKIT_REST_KOKORO_MODEL_DIR` points to the local model snapshot directory (default `$XDG_CACHE_HOME/speckit-studio/kokoro/onnx-community/Kokoro-82M-v1.0-ONNX`, fallback `~/.cache/...`). Required q8 files: `config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/model_quantized.onnx`. When missing, `POST /v1/speech/synthesize` returns `503 speech_model_missing` with `details.guidance` containing the directory and manual `hf download` command.

**Bounds & concurrency**: one synthesis job runs at a time in the worker, queue capped at 4 pending jobs (`409 speech_busy` beyond that), 30 s per-segment synthesis deadline (`speech_timeout`), 2 s capability probe, 30 s lease TTL. One active lease is enforced app-wide across browser tabs. Request close/abort cancels the in-flight job and terminates/respawns the worker; service shutdown clears the lease and disposes the worker within 3 s. VM memory only — no reply text, PCM, or lease history is written to files, logs, or telemetry.

**Error codes**: `speech_busy` (409), `speech_model_missing` (503), `speech_unavailable` (503), `speech_timeout` (504), `speech_failed` (500), `speech_text_too_long` (400), `speech_session_not_found` (404/409), `invalid_request` (400), plus standard `unauthorized`, `bad_origin`, `rate_limited`.
