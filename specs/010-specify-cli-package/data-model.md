# Data Model: `@speckit-studio/specify-cli`

**Feature**: `010-specify-cli-package` | **Date**: 2026-12-05

This package has no database or persistent storage; its domain model consists of immutable declarative command metadata, typed execution inputs/envelopes, structured errors, and stateful stdio bridge sessions.

## Entities

### 1. `CommandSpec`
Declarative metadata for a single wrapped `specify` CLI command.

| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `string` | Unique dot-delimited identifier (e.g., `"extension.list"`, `"workflow.run"`). |
| `cli` | `string[]` | Non-empty CLI subcommand words (e.g., `["extension", "list"]`). |
| `method` | `"GET" \| "POST" \| "PUT" \| "DELETE"` | HTTP verb hint used by REST route generators and OpenAPI. |
| `route` | `string` | Relative route template (e.g., `"/extensions/:extension"`). Every `:segment` MUST match a positional `ParamSpec`. |
| `scope` | `"project" \| "global"` | Whether command runs against a project directory (`cwd`) or globally. |
| `risk` | `"read" \| "write" \| "danger"` | Minimum privilege required to execute. |
| `json` | `boolean` | When `true`, `--json` is automatically appended and stdout JSON parsing is attempted. |
| `long` | `boolean?` | Hint that the command is long-running and suited for background job execution. |
| `confirm` | `boolean?` | Whether execution requires explicit confirmation (`confirm: true`). |
| `confirmUnless` | `string?` | Boolean param name that waives confirmation (e.g., `"dry_run"`). |
| `confirmWhen` | `string?` | Boolean param name that triggers confirmation (e.g., `"force"`). |
| `fixedArgs` | `string[]?` | Always-appended non-interactive flags (e.g., `["--force"]`). |
| `summary` | `string` | Human-readable summary. |
| `params` | `ParamSpec[]` | Ordered parameter definitions. |

**Invariants**:
- `id` MUST be globally unique across `COMMANDS`.
- `(method, scope, route)` MUST be globally unique across `COMMANDS`.
- Every command and option in `tools/cli-tree.json` MUST be accounted for in either `COMMANDS` or `EXCLUDED_COMMANDS` / `EXCLUDED_OPTIONS`.

---

### 2. `ParamSpec`
Typed validation and CLI rendering rule for a single parameter.

| Field | Type | Validation Rules |
|---|---|---|
| `name` | `string` | Input field name. Cannot collide with `RESERVED_KEYS` (`confirm`, `async`). |
| `flag` | `string?` | CLI option flag (e.g., `"--from"`). Rendered as `--flag=value` (never space-separated) so values starting with `-` cannot be parsed as options. Absent = positional (placed after `--`). |
| `type` | `"id" \| "str" \| "int" \| "bool" \| "url" \| "path" \| "source" \| "kvmap"` | Strict conversion rules: `id` matches `^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,127}$` without `..`; `str` rejects NUL and >2048 chars; `int` safe integer; `url` http/https only without credentials; `path` resolved and checked via `isPathAllowed`; `source` classified as url/path/id; `kvmap` validates keys `^[A-Za-z_][A-Za-z0-9_.-]{0,63}$` and renders `key=value`. |
| `required` | `boolean?` | Missing/null value throws `SpecifyCliError("invalid_request", 400)`. |
| `multiple` | `boolean?` | Repeats flag once per element. |
| `trust` | `boolean?` | When `true` and `BuildContext.allowTrust` is `false`, throws `SpecifyCliError("trust_disabled", 403)`. |
| `description` | `string?` | Optional human-readable description. |

---

### 3. `SpecifyCliError`
Structured error class thrown for validation, security policy, version check, and MCP bridge failures.

| Field | Type | Description |
|---|---|---|
| `code` | `SpecifyCliErrorCode` | Machine-readable code: `"invalid_request"`, `"path_not_allowed"`, `"trust_disabled"`, `"spawn_failed"`, `"version_unsupported"`, `"mcp_disconnected"`, `"mcp_timeout"`, `"mcp_write_failed"`. |
| `statusHint` | `number` | Suggested HTTP status mapping (`400`, `403`, `502`, `504`) for HTTP consumers. |
| `message` | `string` | Actionable, secret-free error message. |
| `details` | `unknown?` | Optional structured context (e.g., `{ allowed: [...] }`). |

---

### 4. `RunOptions`, `RunResult`, and `Envelope`
Bounded, shell-free subprocess execution contract.

- **`RunOptions`**: `{ bin, args, cwd, timeoutMs, maxOutputBytes, env?, signal?, onChunk? }`
- **`RunResult`**: `{ exitCode, signal, stdout, stderr, timedOut, aborted, truncated, spawnError?, durationMs }`
- **`Envelope`**: `{ ok, command, argv, exitCode, format: "json" | "text", data?, parsed?, stdout?, stderr?, error?: { code, message, details? }, durationMs, truncated? }`

**State transitions during execution**:
```
PENDING ──(spawn)──► RUNNING
                       ├──(exit 0)──────────► SUCCEEDED (ok: true, format: json|text)
                       ├──(exit != 0)───────► FAILED (ok: false, code: not_a_project|command_failed)
                       ├──(spawn error)─────► SPAWN_FAILED (ok: false, code: spawn_failed)
                       ├──(timeoutMs)───────► TIMED_OUT (SIGTERM → 2s → SIGKILL tree, code: timeout)
                       └──(AbortSignal)─────► CANCELLED (SIGTERM → 2s → SIGKILL tree, code: cancelled)
```

---

### 5. `TaskItem` & `TasksSummary`
Parsed representation of Spec Kit `tasks.md` checkbox items.
- `TaskItem`: `{ line: number, done: boolean, id?: string, text: string }`
- `TasksSummary`: `{ total: number, completed: number, remaining: number, items: TaskItem[] }`

---

### 6. `SpecifyMcpBridge` Session State
Stateful stdio JSON-RPC 2.0 client managing a single lazily spawned `specify mcp` child process.

**State transitions**:
```
IDLE ──(first send)──► RUNNING (child process active, pending Map<id, Pending>)
                          ├──(JSON-RPC request with id)──► waits up to timeoutMs → resolves or rejects(mcp_timeout)
                          ├──(JSON-RPC notification)─────► writes line, returns { ok: true, notification: true }
                          ├──(child error / close)───────► fails all pending (mcp_disconnected) → IDLE
                          └──(close())───────────────────► SIGTERM child, clears pending → IDLE
```
