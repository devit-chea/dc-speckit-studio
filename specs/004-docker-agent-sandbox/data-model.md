# Data Model: Docker Agent Teams & Sandboxed Agent Sessions

All changes are **additive**. Missing fields or columns mean today's behavior (no sandbox, no team).

## 1. AgentSpec (gateway, `apps/speckit-acp/src/agents.ts`)

These fields extend the existing `{ id, label, description, command, args, installHint? }`.

| Field | Type | Rules |
|---|---|---|
| `probe` | `{ command: string; args: string[] }?` | Optional extra availability check. It must exit 0 within 5 s (R2). |
| `sandbox` | `{ kit: string; command: string; args: string[]; kitMixins?: string[] }?` | Present means the agent can run in a sandbox (R7). `kit` is a non-empty built-in name or a kit reference. `command` is resolved inside the VM. |

**AgentListing** gains `canSandbox: boolean` (`sandbox` is present). `isAvailable` now includes the probe.

The agents file accepts the same new fields. Validation lives in `validateSpec`. Invalid entries are rejected with the source file named, as today.

## 2. ProjectSandboxSettings (speckit-rest, stored in `projects.json`)

```
ProjectRecord { id, path, settings?: { sandbox?: ProjectSandboxSettings } }
```

| Field | Type | Default | Rules |
|---|---|---|---|
| `isDefaultEnabled` | boolean | `false` | Pre-fills the per-session toggle (FR-009) |
| `defaultMode` | `"shared" \| "clone"` | `"shared"` | `"clone"` is only offered when the project is a git repo |
| `denyNetwork` | string[] | `[]` | ≤ 50 entries. Each is a hostname or `host:port`, matching `^[A-Za-z0-9*.-]{1,253}(:\d{1,5})?$`. Duplicates are removed |
| `isJobsSandboxed` | boolean | `false` | FR-020 |

A PATCH changes only these fields. Unknown fields are rejected with 400 `invalid_input`.

## 3. SessionToken (speckit-rest, in memory only)

| Field | Type | Notes |
|---|---|---|
| `id` | string | `st_` + 16 random hex characters. This is the public handle used for revoke |
| `tokenHash` | string | SHA-256 of the secret. The secret itself is never stored or logged |
| `projectId` | string | Must be a registered project |
| `label` | string | ≤ 100 characters, e.g. `acp-session-<sessionId>`. Appears in the audit log as `tokenName` |
| `scope` | `"session"` | A new scope. Route access is decided by the allow-list (R9), not by risk level |
| `createdAt` / `expiresAt` | ISO string | TTL 24 h. Checked on every request |

**Lifecycle**: issued → (revoked or expired) → removed. A REST restart clears them all.

## 4. Agent session row (gateway SQLite, `agent_sessions`): migration `0001_session_sandbox`

| Column | Type | Null | Notes |
|---|---|---|---|
| `sandbox_name` | text | yes | Null means the session isn't sandboxed |
| `sandbox_mode` | text | yes | `shared` or `clone` |
| `sandbox_status` | text | yes | See the state machine below |
| `sandbox_policy` | text (json) | yes | `{ globalPreset, denyNetwork[] }`, recorded at start (FR-023) |
| `export_branch` | text | yes | The last exported branch (clone mode) |
| `export_commit` | text | yes | The commit SHA last exported |
| `exported_at` | integer (ms) | yes | |

Index: `(sandbox_name)` for the reaper lookup.

The migration is generated with drizzle-kit (`pnpm db:generate`), with a hand-written `0001_session_sandbox.down.sql` that drops these columns (SQLite ≥ 3.35 `ALTER TABLE … DROP COLUMN`). **A human reviews and runs the migration** (§11).

### Sandbox status state machine (sessions)

```
creating ──ok──► running ──turn ends / user stop──► (shared) removed
   │                       └──────────────────────► (clone)  stopped ──export──► stopped (exported)
   │                                                          │
   └──fail──► failed (session start fails, no row)            └──delete──► removed
running ──gateway restart──► orphaned ──reaper──► removed (shared) | stopped (clone)
```

## 5. SessionSummary (gateway `protocol.ts`, mirrored in web `acp/types.ts`)

New optional field:

```
sandbox?: {
  mode: "shared" | "clone";
  status: "creating" | "running" | "stopped" | "removed" | "failed";
  policy: { globalPreset: "allow-all" | "balanced" | "deny-all" | "unknown"; denyNetwork: string[] };
  export?: { branch: string; commit: string; exportedAt: string };
  hasUnexportedChanges?: boolean;   // clone mode only; computed on request, never cached
}
```

## 6. Team member attribution (web only, derived)

The transcript item gains `memberName?: string`. It's set by the reducer after a `transfer_task` tool call, or when an `_meta` agent name is present (R5). Nothing is persisted.

## 7. Job record (speckit-rest `jobs.json`)

Job metadata gains `sandboxed?: boolean` and `sandboxName?: string`. The audit entry gains `sandboxed?: boolean` (FR-023).

## 8. Sandbox runtime status (gateway, derived; never stored)

```
SandboxRuntime { isInstalled, version?, isSignedIn, globalPreset: "allow-all"|"balanced"|"deny-all"|"uninitialized"|"unknown", installHint }
```

This is cached for 30 s and refreshed with `?refresh=1`.
