# Contract changes: the speckit-acp gateway (feature 004)

This document lists only what changes from feature 002/003 gateway contracts; everything else stays the same. The consumer is `apps/speckit-web`. Errors use the existing `{ error: { code, message, details? } }` shape.

## A. Agents

### `GET /v1/acp/agents[?refresh=1]` (additive)

```jsonc
{ "agents": [ {
  "id": "sdd-team", "label": "SDD Team (Docker Agent)", "description": "Lead + specify/clarify/plan/tasks/implement/analyze",
  "command": "docker", "args": ["agent","serve","acp","…/teams/sdd-team.yaml","--session-db","…"],
  "isAvailable": true,            // PATH lookup AND probe exit 0 (research R2)
  "canSandbox": true,             // NEW: AgentSpec.sandbox present
  "installHint": "Install Docker Desktop ≥ 4.63 or `brew install docker-agent`"
} ] }
```

`refresh=1` re-runs probes. It needs the read scope.

## B. Sandbox runtime

### `GET /v1/acp/sandbox[?refresh=1]` — NEW

```jsonc
{ "sandbox": {
  "isInstalled": true, "version": "v0.54.1", "isSignedIn": true,
  "globalPreset": "allow-all" | "balanced" | "deny-all" | "uninitialized" | "unknown",
  "installHint": "brew install docker/tap/sbx && sbx login && sbx policy init allow-all"
} }
```

The result is cached for 30 s. It never returns secrets.

## C. Sessions

### `POST /v1/acp/sessions` (additive body)

```jsonc
{ "agentId": "claude", "projectId": "p1", "withSpeckitTools": true,
  "sandbox": { "mode": "shared" | "clone" }   // NEW, optional. Absent means unsandboxed (default, FR-008)
}
```

How it works:
- The deny list comes from project settings at start time. Clients can't send it (no widening or narrowing from the browser).
- Flow:
  1. Preflight
  2. Issue a session token (REST §A)
  3. `sbx create`
  4. `sbx policy allow network --sandbox <name> localhost:<restPort>`
  5. `sbx exec -i`
  6. ACP `initialize` / `session/new`
- On any failure the sandbox is removed, the token revoked, and the request fails. **Never** falls back to running unsandboxed (FR-010).

Errors (new):

| HTTP | code | When |
|---|---|---|
| 409 | `agent_not_sandboxable` | Agent has no `sandbox` block |
| 409 | `sandbox_unavailable` | `sbx` missing |
| 409 | `sandbox_not_signed_in` | `sbx` login missing or expired |
| 409 | `sandbox_policy_uninitialized` | The global policy isn't initialized. `details.hint` = `sbx policy init allow-all` |
| 409 | `clone_requires_git` | Clone mode on a project that isn't a git repo |
| 502 | `sandbox_start_failed` | `sbx create` / `exec` failed or the 60 s start deadline passed. `details.stderrTail` is redacted to ≤ 2,000 characters |

### `SessionSummary` (additive): see data-model §5 (`sandbox?`).

### `POST /v1/acp/sessions/:id/export` — NEW (clone mode)

```jsonc
// request
{ "branch": "feature/004-docker-agent-sandbox" }
// 200
{ "export": { "branch": "...", "commit": "<sha>", "exportedAt": "ISO" }, "session": SessionSummary }
```

The branch is created in the project's repo and the user's checked-out branch is never changed.

| HTTP | code | When |
|---|---|---|
| 400 | `invalid_branch_name` | Fails `git check-ref-format --branch` |
| 409 | `branch_exists` | `refs/heads/<branch>` exists, so pick another name (FR-017) |
| 409 | `not_clone_session` | Session isn't sandboxed in clone mode |
| 409 | `sandbox_removed` | Sandbox already gone |
| 502 | `export_failed` | git or sbx failed. `details.step` is one of `start`, `commit` or `fetch` |

Write scope is required.

### `DELETE /v1/acp/sessions/:id[?discard=true]` (changed)

- **Clone mode with unexported changes and no `discard=true`**: returns 409 `unexported_changes` with `details: { exportedCommit?, headCommit }` (FR-018).
- **Otherwise**: as today, plus `sbx rm --force` and token revoke.

### Stop and close (changed behavior, same endpoints)

- **Shared mode**: the sandbox is removed.
- **Clone mode**: the sandbox is stopped and kept for export.

## D. SSE `event: gateway` (additive)

```jsonc
{ "type": "sandbox_status", "status": "creating|running|stopped|removed|failed", "message": "…" }
{ "type": "notice", "level": "warning", "text": "Sandbox network policy is 'balanced' (stricter than Studio default)" }
```

Status events are in `LIFECYCLE_EVENTS` so they replay on reconnect.

## E. ACP side (gateway → agent): unchanged protocol

- For sandboxed sessions, the `mcpServers[0]` entry becomes `{ name: "speckit", command: "/usr/bin/env", args: ["node", "<mcpBundleDir>/dist/cli.js"], env: [SPECKIT_REST_URL=http://host.docker.internal:<port>, SPECKIT_REST_TOKEN=<session token>] }` (research R8).
- Unsandboxed sessions are unchanged.
