# Data Model: Full Rewrite of `speckit-rest` in NestJS v12 with Native ESM

**Feature**: `009-rewrite-rest-nestjs`  
**Date**: 2026-12-05  
**Spec**: [spec.md](./spec.md)

This rewrite preserves 100% on-disk and in-memory data model compatibility with existing `speckit-rest` state files and HTTP payloads. Every persisted entity uses owner-only permissions (`0600` files, `0700` directories) and atomic temp-file-plus-rename writes.

---

## 1. Service Configuration (`Config`)

Resolved at startup by `loadConfig(env, overrides)` and provided globally in NestJS DI via `APP_CONFIG`.

| Field | Type | Default | Validation / Constraint |
|---|---|---|---|
| `host` | `string` | `"127.0.0.1"` | Must be in `{"127.0.0.1", "::1", "localhost"}` unless `SPECKIT_REST_UNSAFE_BIND=1`. |
| `port` | `number` | `8765` | Integer `0..65535` (`0` = ephemeral OS port). |
| `token` | `string \| undefined` | `undefined` | Optional fixed bearer token from `SPECKIT_REST_TOKEN`. |
| `tokenFile` | `string` | `<XDG_STATE_HOME\|~/.local/state>/speckit-rest/token` | Created mode `0600` (32 random bytes base64url) when absent; warns if group/world readable. |
| `tokensFile` | `string \| undefined` | `undefined` | Optional JSON array of `ScopedToken` (`[{ name, token, scope }]`). |
| `stateDir` | `string \| undefined` | CLI default `<state>/speckit-rest`; programmatic default `undefined` (in-memory) | Persists `projects.json`, `groups.json`, `jobs.json`, `sdd-sessions.json`, and default `groups/`. |
| `groupsDir` | `string \| undefined` | `<stateDir>/groups` | Managed root directory for Project Group workspaces. |
| `auditLog` | `string \| undefined` | `undefined` | Append-only JSONL audit file path (`0600`). |
| `rateLimit` | `number` | `0` | Non-negative integer requests/minute per token (`0` = disabled). |
| `roots` | `string[]` | `[]` | De-duplicated absolute paths scanned for `.specify` projects. |
| `readonly` | `boolean` | `false` | Blocks all write/danger endpoints with `403 read_only_mode`. |
| `allowTrust` | `boolean` | `false` | Gates `--trust-*` CLI parameters (`403` when `false`). |
| `specifyBin` | `string` | `"specify"` | Executable invoked with `shell: false`. |
| `minSpecifyVersion` | `string` | `"1.0.0"` | SemVer `major.minor.patch` minimum verified at startup. |
| `skipVersionCheck` | `boolean` | `false` | Skips `specify version --json` at startup. |
| `timeoutMs` | `number` | `120_000` | Synchronous command timeout (ms). |
| `jobTimeoutMs` | `number` | `1_800_000` | Background job timeout (ms). |
| `maxOutputBytes` | `number` | `4_194_304` | Max captured bytes per output stream. |
| `allowedOrigins` | `string[]` | `[]` | Extra browser origins permitted beyond same-origin. |
| `maxJobs` | `number` | `200` | Max retained job records in memory/disk. |

---

## 2. Authentication, Scoped Tokens & Session Tokens

### `ScopedToken` (from `--tokens-file`)
- `name`: non-empty trimmed string
- `token`: string, `length >= 16`, compared via SHA-256 + `crypto.timingSafeEqual`
- `scope`: `"read" | "write" | "admin"`

### `SessionTokenRecord` (in-memory only via `SessionTokenStore`)
- `id`: `st_<16 hex chars>`
- `tokenHash`: `Buffer` (SHA-256 digest; raw secret never stored or logged)
- `projectId`: registered project ID (validated via `ProjectRegistry.resolve`)
- `label`: `1..100` single-line chars, no ASCII control characters
- `scope`: `"session"` (rank equivalent to `"write"`, strictly constrained by deny-by-default route allow-list)
- `createdAt` / `expiresAt`: ISO-8601 timestamps; `TTL = 24h`
- **Cap**: Max `100` live non-expired tokens (`429 rate_limited` when exceeded)

### `AuthContext` (per-request WeakMap)
- `name`: `"primary"` | scoped token `name` | session token `label`
- `scope`: `"read" | "write" | "admin" | "session"` (ranks: `read=1`, `write=2`, `session=2`, `admin=3`)
- `projectId?`: present iff `scope === "session"`

---

## 3. Project & Project Settings (`projects.json`)

Persisted in `<stateDir>/projects.json` with atomic write (`0600`).

### `ProjectEntry`
- `id`: unique project slug/identifier
- `path`: canonical realpath on disk (must contain `.specify/` at registration)
- `source`: `"registered"` | `"root"` | `"group"` (virtual resolution for group IDs)
- `settings?`: `{ sandbox?: Partial<ProjectSandboxSettings> }`

### `ProjectSandboxSettings`
- `isDefaultEnabled`: `boolean` (default `false`; rejected with `422 sandbox_unsupported_for_group` on Project Groups)
- `defaultMode`: `"shared" | "clone"` (default `"shared"`)
- `denyNetwork`: `string[]` (default `[]`; max 50 unique entries matching `/^[A-Za-z0-9*.-]{1,253}(:\d{1,5})?$/`)
- `isJobsSandboxed`: `boolean` (default `false`; rejected with `422 sandbox_unsupported_for_group` on Project Groups)

---

## 4. Project Group & Member Symlink (`groups.json` + `<groupsDir>/<groupId>/`)

Persisted in `<stateDir>/groups.json` (`0600`); managed directories created under `<groupsDir>` (`0700`).

### `ProjectGroupRecord`
- `id`: unique group identifier (slug)
- `name`: display name
- `description?`: optional description
- `rootPath`: `<groupsDir>/<id>`
- `hasSpecify`: live-checked boolean (`<rootPath>/.specify` exists)
- `members`: `GroupMemberRecord[]`
- `createdAt`, `updatedAt`: ISO-8601 timestamps

### `GroupMemberRecord`
- `alias`: validated subdirectory symlink name (rejects `/`, `\`, `..`, `.`, `.specify`, `specs`, leading dots, OS-illegal characters)
- `targetPath`: canonical absolute path of linked external directory (no self/ancestor/nested-group cycles, no duplicate canonical target within the same group)
- `health`: live-computed `"valid" | "missing_target" | "missing_symlink" | "inaccessible"`

**State Invariants**:
- Unlinking a member removes ONLY `<rootPath>/<alias>` symlink, never the external target directory.
- Deleting a group requires `confirm=true` (after optional `/deletion-preview`) and removes ONLY `<rootPath>`, never external linked targets.

---

## 5. Declarative CLI Command Specification (`CommandSpec`)

Defined in `src/modules/commands/cli-registry.ts` (93 entries) and cross-checked against `tools/cli-tree.json` by `test/drift.test.ts`.

- `id`: unique dot-separated command ID (e.g., `"self.upgrade"`, `"extension.add"`)
- `method`: `"GET" | "POST" | "DELETE"`
- `scope`: `"global" | "project"` (maps to `/v1/...` or `/v1/projects/:projectId/...`)
- `route`: Fastify route pattern (e.g., `"/extensions/:name"`)
- `cli`: `string[]` subcommand tokens passed to `specify`
- `risk`: `"read" | "write" | "danger"` (maps to min token scope `read` / `write` / `admin`)
- `json`: `boolean` (appends `--json` when supported)
- `long?`: `boolean` (forces `202 Accepted` background job)
- `confirm?`, `confirmUnless?`, `confirmWhen?`: confirmation gate rules (`428 confirmation_required`)
- `params`: `ParamSpec[]` (coercion, path confinement, `trust` flag gating)

---

## 6. Background Job (`jobs.json`)

Persisted in `<stateDir>/jobs.json` (last `maxJobs` entries, last 64 KiB log per job on disk, up to 1 MiB in memory).

### `JobView`
- `id`: UUID v4
- `command`: human-readable command label
- `project?`: owning project ID (used for session-token isolation)
- `status`: `"queued" | "running" | "succeeded" | "failed" | "cancelled" | "timeout" | "interrupted"`
- `createdAt`, `startedAt?`, `finishedAt?`: ISO-8601 timestamps
- `exitCode?`: `number | null`
- `result?`: `Envelope`
- `log?`: combined stdout/stderr text
- `sandboxed?`: `boolean`
- `sandboxName?`: throwaway Docker Sandbox name (`speckit-job-<shortId>`)

### State Transitions
```text
queued ──► running ──► succeeded | failed | cancelled | timeout
   │          │
   │          └──► (service restart) ──► interrupted
   └──► cancelled | (service restart) ──► interrupted
```

---

## 7. SDD Session (`sdd-sessions.json`) & Workspace Artifacts

- **`SddSession`**: Persisted in `<stateDir>/sdd-sessions.json` (`0600`), storing `id`, `projectId`, `command`, `feature?`, `integration?`, `model?`, `createdAt`, `updatedAt`, and ordered `turns[]` (`role`, `content`, `createdAt`, `jobId?`, `status?`).
- **Path-Confined Workspace Files**:
  - Constitution: `<project>/.specify/memory/constitution.md`
  - Feature artifacts: `<project>/specs/<feature>/**`
  - Bug workspaces: `<project>/.specify/bugs/<slug>/**`
  - Idea assessments: `<project>/.specify/assessments/<slug>/**`
  - Config files: `<project>/.specify/extensions.yml`, `<project>/.specify/extensions/<extensionId>/*-config.yml`
  - All relative paths validated against null bytes, `..` traversal, and symlink escape outside the confined root.

---

## 8. Structured Envelopes & Audit Entry

### Error Envelope
```json
{
  "ok": false,
  "error": {
    "code": "string",
    "message": "string",
    "details": {}
  }
}
```

### Command Execution Envelope (`Envelope`)
- `ok`: `boolean`
- `command`: `string`
- `argv`: `string[]`
- `exitCode`: `number | null`
- `format`: `"json" | "text"`
- `durationMs`: `number`
- `data?` / `text?` / `stderr?` / `error?`

### Audit Entry (`AuditEntry`, JSONL mode `0600`)
- `ts`, `tokenName`, `scope`, `method`, `url` (query stripped), `status`, `durationMs`
- Optional metadata: `project`, `group`, `action`, `command`, `sandboxed`, `sandboxMode`, `sandboxPolicy`
- **Invariant**: Raw tokens, `Authorization` headers, and request bodies are NEVER recorded.
