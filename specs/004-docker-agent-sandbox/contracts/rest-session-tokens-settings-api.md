# Contract changes: speckit-rest (feature 004)

These changes are additive. Each new route is added to `openapi.ts` by hand, as existing routes are. Errors use `{ ok: false, error: { code, message, details? } }` (the existing REST envelope).

## A. Session tokens

### `POST /v1/session-tokens` (write scope; session tokens are denied)

```jsonc
// request
{ "projectId": "p1", "label": "acp-session-0f3a…" }
// 201
{ "ok": true, "sessionToken": { "id": "st_…", "token": "<secret, returned once>", "projectId": "p1", "expiresAt": "ISO" } }
```

| HTTP | code | When |
|---|---|---|
| 400 | `invalid_input` | Missing/oversized fields |
| 403 | `forbidden` | Caller scope < write, or caller is itself a session token |
| 404 | `not_found` | Project not registered |
| 429 | `rate_limited` | More than 100 live session tokens |

### `DELETE /v1/session-tokens/:id` (write scope)

- Returns 204 on success, and also when the token is already gone (idempotent).
- A session token can't revoke itself or other tokens (403).

### Session-token route allow-list (enforced in the auth guard, research R9)

| Allowed | Notes |
|---|---|
| `GET /v1/server` | `auth.scope` = `"session"`, `auth.projectId` |
| `GET /v1/projects` | Filtered to the token's project |
| `* /v1/projects/:projectId/**` where `projectId` matches | Except `DELETE …/registration` and `PATCH …/settings` |
| `GET /v1/jobs`, `GET /v1/jobs/:id`, `GET /v1/jobs/:id/events` | Only jobs of the token's project |
| `DELETE /v1/jobs/:id` | Only jobs of the token's project |

All other routes return **403 `forbidden`** with `details.reason = "session_token_route"`. An unknown or new route is denied by default.

## B. Project settings

### `GET /v1/projects/:projectId/settings` (read scope)

```jsonc
{ "ok": true, "settings": { "sandbox": {
  "isDefaultEnabled": false, "defaultMode": "shared", "denyNetwork": [], "isJobsSandboxed": false } } }
```

Defaults are returned when nothing is stored.

### `PATCH /v1/projects/:projectId/settings` (write scope; session tokens are denied)

- The body is a partial `{ sandbox: { … } }` validated per data-model §2. It returns the full settings.
- The write is atomic (the temp-file + rename that `ProjectRegistry` already uses).

## C. Jobs (behavior change when `isJobsSandboxed`)

- Verify (sync and job) and SDD workflow runs execute through `SandboxExecutor` (research R13).
- Job JSON gains `sandboxed: boolean`.
- The envelope's existing `exitCode`, `timedOut`, `stdout` and `stderr` meanings are unchanged.

| HTTP | code | When |
|---|---|---|
| 409 | `sandbox_unavailable` | `isJobsSandboxed` is on but `sbx` is missing, signed out, or its policy is uninitialized (FR-022) |
| 502 | `sandbox_start_failed` | Create failed. The job is marked failed |

## D. Audit log (additive)

Entries for requests that start a job or session-token operation add `"sandboxed": true|false`. Session-token requests log `tokenName` = the token's `label`. Secrets are never logged.
