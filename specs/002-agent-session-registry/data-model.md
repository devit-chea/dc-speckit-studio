# Data Model: Agent Session Registry

One table in `<stateDir>/sessions.db`, defined with Drizzle (`sqlite-core`) in `apps/speckit-acp/src/registry/schema.ts`. Message content is never stored (spec FR-003).

## Table `agent_sessions`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | text | no | | Primary key. Studio session id, a gateway-generated UUID. |
| `project_id` | text | no | | speckit-rest project id. Indexed. |
| `agent_id` | text | no | | Agent spec id (`claude`, `agy`, `opencode`, or custom). |
| `agent_session_id` | text | no | | The agent's own ACP `sessionId`. Written in the same step as the row (spec FR-002). |
| `cwd` | text | no | | Absolute project folder the agent runs in. |
| `has_speckit_tools` | integer (boolean) | no | `false` | Whether speckit-mcp was attached. A reopen uses the same setting. |
| `title` | text | yes | `null` | Derived from the first prompt until the user renames. 1–120 characters, no control characters. |
| `is_title_custom` | integer (boolean) | no | `false` | A user rename stops automatic titles. |
| `is_archived` | integer (boolean) | no | `false` | Archiving a live session ends it first. |
| `status` | text | no | `'starting'` | `starting` \| `ready` \| `closed` \| `failed`. |
| `end_reason` | text | yes | `null` | `user` \| `agent_exit` \| `gateway_restart` \| `reopen_failed`. |
| `turn_count` | integer | no | `0` | Prompts sent, across all runs. |
| `can_load` | integer (boolean) | no | | Agent declared `loadSession` (replay). |
| `can_resume` | integer (boolean) | no | | Agent declared `sessionCapabilities.resume`. |
| `can_delete` | integer (boolean) | no | | Agent declared `sessionCapabilities.delete`. |
| `agent_info` | text (JSON) | yes | `null` | `{ name, version? }` from `initialize`. Validated before saving. |
| `created_at` | text (ISO-8601) | no | | |
| `updated_at` | text (ISO-8601) | no | | Every row write. |
| `last_activity_at` | text (ISO-8601) | no | | Turn start/end, permission open/resolve, status change, rename, archive. Lists sort on it. |

**Indexes**
- `agent_sessions_project_activity_idx` on (`project_id`, `last_activity_at` DESC). This is the list query.
- `agent_sessions_agent_conversation_uq`, unique on (`agent_id`, `agent_session_id`). One Studio session per agent conversation.

**Not stored**: `runId`, `isLive`, `isBusy`, `pendingPermissions`, and the event log. These exist only for a live run, in memory.

## Validation rules

- `id` matches the UUID pattern before any query. Route parameters are validated at the controller.
- `title` follows the existing rule (1–120 characters after trimming, no control characters), checked in the controller.
- `agent_info` from the agent is untrusted input: `name` must be a string of at most 200 characters, and `version` an optional string of at most 100. Anything else is stored as `null`.
- `cwd` must be absolute, and must match the project's folder from speckit-rest when the session is created or reopened.

## Derived fields in `SessionSummary` (API)

| Field | Derived from |
|---|---|
| `isLive` | A run is in memory with status `starting` or `ready`. |
| `runId` | The current run's UUID, or `null` when not live. |
| `reopen` | `can_load` → `"replay"`, else `can_resume` → `"resume"`, else `"none"`. |
| `isBusy`, `pendingPermissions` | The live run, or `false` and `0`. |

## State transitions

```text
            create (session/new ok)
                    │
                    ▼
   ┌──────────► starting ──► ready ──┬─► closed (user | agent_exit | gateway_restart)
   │                                  └─► failed (agent_exit)
   │                                            │
   └──── reopen (session/load | resume) ◄───────┘   only when reopen ≠ "none"
                                                    and the project is still accessible
```

- **Create**: the row is inserted only after `session/new` succeeds, so `agent_session_id` is never null. A failed start leaves no row, as in feature 001.
- **Reopen**: `closed` or `failed` → `starting` → `ready`, with a new `runId`. If load/resume fails, the status goes back to `closed`, `end_reason = reopen_failed` is set, and the session stays listed (spec FR-019).
- **Gateway start**: in one transaction, every `starting` or `ready` row → `closed` with `gateway_restart`.
- **Archive** on a live run: end the run (`closed`, `user`), then `is_archived = true`, in one transaction.
- **Delete**: the row is removed (one statement). The agent's own conversation may be deleted afterwards (research R8).

## Migrations

- `apps/speckit-acp/drizzle/0000_agent_sessions.sql` (generated), with `0000_agent_sessions.down.sql` (`DROP TABLE agent_sessions;`, hand-written, never run automatically).
- `drizzle/meta/_journal.json` is used for the "database is newer" check (research R4).
