# Contract: Adapter-Agnostic Telemetry, Controllers & HTTP API

**Feature**: `013-agnostic-audit-controllers`  
**Date**: 2026-12-05

## 1. Approved Breaking Contract Changes (`audit` → `telemetry`)

| Surface | Previous | New (Canonical) |
|---|---|---|
| Environment variable | `SPECKIT_REST_AUDIT_LOG` | `SPECKIT_REST_TELEMETRY_LOG` |
| `Config` property (`speckit-rest`) | `config.auditLog?: string` | `config.telemetryLog?: string` |
| `GET /v1/server` JSON response | `{ ..., auditLog: boolean }` | `{ ..., telemetryLog: boolean }` |
| `@speckit-studio/client` `ServerInfo` | `auditLog: boolean` | `telemetryLog: boolean` |

Zero legacy `auditLog` / `SPECKIT_REST_AUDIT_LOG` aliases are retained.

## 2. Preserved External HTTP & Telemetry Contracts (Unchanged)

- All `/v1/*` routes, `/healthz`, `/docs/`, HTTP status codes (`200`, `201`, `202`, `204`, `400`, `401`, `403`, `404`, `409`, `422`, `428`, `429`, `500`, `502`, `503`, `504`), `Location` headers on `202` async jobs, `WWW-Authenticate` on `401`, and `Retry-After` on `429` remain identical.
- JSONL telemetry line schema remains identical:
  ```json
  {"ts":"...","tokenName":"...","scope":"...","method":"...","url":"...","status":200,"durationMs":3,"project":"...","group":"...","action":"...","sandboxed":true,"sandboxMode":"shared","sandboxPolicy":{"globalPreset":"...","denyNetwork":[]}}
  ```
- `/v1/jobs/:id/events` SSE contract remains identical (`Content-Type: text/event-stream`, event types `status`, `log`, `done`, keepalive comment `: ping`, immediate `done` + close for already-finished jobs, `404` JSON envelope for unknown or unauthorized jobs).

## 3. Internal Adapter-Agnostic NestJS Contracts

### Telemetry API (`apps/speckit-rest/src/modules/telemetry/`)
```ts
@TelemetryMeta({ action: "group_create" })
@TelemetryMeta({ sandboxed: true })

// Inside any injectable service or controller:
this.telemetry.setMeta({ group: group.id });
this.telemetry.setMeta({ sandboxed: true, sandboxMode: "shared", sandboxPolicy });
```
- Safe no-op when invoked outside an active HTTP request context.
- Strictly isolated per request across overlapping async operations via `AsyncLocalStorage`.

### Authenticated Actor Parameter Decorator (`apps/speckit-rest/src/modules/auth/auth.decorators.ts`)
```ts
@Get("server")
@AllowRead()
getServerInfo(@CurrentAuth() auth: AuthContext) { ... }
```

### Dynamic HTTP Status & Header Return Wrapper (`apps/speckit-rest/src/common/http-response.ts`)
```ts
return httpResponse(
  { ok: true, job: view, links: { ... } },
  202,
  { Location: `/v1/jobs/${view.id}` },
);
```

### Strict Platform-Adapter Boundary
- **Allowed to import `fastify` / `@nestjs/platform-fastify`**:
  1. `apps/speckit-rest/src/bootstrap.ts`
  2. `apps/speckit-rest/src/modules/meta/docs.service.ts`
- **MUST have zero `fastify` imports and zero `@Req()` / `@Res()` parameters**:
  - All 10 controllers (`health`, `meta`, `projects`, `project-settings`, `session-tokens`, `groups`, `folders`, `jobs`, `sdd`, `verify`, `bugs`, `assessments`, `project-config`, `mcp`)
  - All domain services (`verify.service`, `sdd-commands.service`, `sdd-sessions.service`, `command-executor.service`, etc.)
  - `src/modules/telemetry/*`
  - `src/modules/auth/*` (`security.middleware.ts`, `auth.decorators.ts`, `auth.service.ts`, `auth.module.ts`, policies)
  - `src/modules/commands/commands.module.ts`
  - `src/common/api-exception.filter.ts`
