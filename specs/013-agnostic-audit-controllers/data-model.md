# Data Model: HTTP-Adapter-Agnostic Telemetry & Controller Architecture

**Feature**: `013-agnostic-audit-controllers`  
**Date**: 2026-12-05

## 1. Telemetry Types & Context (`apps/speckit-rest/src/modules/telemetry/`)

### `TelemetryMetadata` (`telemetry.types.ts`)
- `project?: string` — Project identifier associated with the request (populated automatically from `:projectId` route param or explicitly by services).
- `group?: string` — Project Group identifier (populated from `:groupId` route param or `setMeta({ group })`).
- `action?: string` — Lifecycle action slug (e.g., `group_create`, `group_update`, `group_delete`, `group_init`, `group_member_link`, `group_member_update`, `group_member_repair`, `group_member_unlink`).
- `command?: string` — Optional command identifier.
- `sandboxed?: boolean` — Whether the operation executed in or manages a sandbox boundary.
- `sandboxMode?: string` — Sandbox mode (e.g., `"shared"`).
- `sandboxPolicy?: { globalPreset: string; denyNetwork: string[] }` — Effective sandbox policy snapshot.

### `TelemetryEntry` (`telemetry.types.ts`)
Append-only JSONL line persisted to `Config.telemetryLog` (file mode `0600`, directory mode `0700`). Never contains bearer tokens, secrets, or request bodies:
- `ts: string` — ISO-8601 UTC timestamp at response completion.
- `tokenName: string` — Verified caller name (`"primary"`, scoped token name, session token label, or `"anonymous"`).
- `scope: string` — Caller scope (`"admin"`, `"write"`, `"read"`, or `"session"`).
- `method: string` — Uppercase HTTP verb.
- `url: string` — Request pathname (query string stripped).
- `status: number` — Final HTTP response status code (`res.statusCode`).
- `durationMs: number` — Elapsed milliseconds from request arrival to `finish`.
- Optional metadata fields flattened from `TelemetryMetadata`: `project?`, `group?`, `action?`, `command?`, `sandboxed?`, `sandboxMode?`, `sandboxPolicy?`.

### `TelemetryRequestState` (`telemetry.types.ts`)
In-memory per-request state isolated via Node `AsyncLocalStorage` and indexed by raw Node `IncomingMessage` (`WeakMap<object, TelemetryRequestState>`):
- `startMs: number` — Request arrival timestamp (`Date.now()`).
- `auth?: AuthContext` — Verified caller identity set by `SecurityMiddleware`.
- `meta: TelemetryMetadata` — Merged static (`@TelemetryMeta`) + route-param + dynamic (`TelemetryService.setMeta`) metadata.

## 2. Platform-Agnostic HTTP Response Wrapper (`apps/speckit-rest/src/common/http-response.ts`)

### `HttpResponse<T>`
- `body: T` — Serializable JSON payload returned to the client.
- `status: number` — Explicit dynamic HTTP status code (e.g., `200`, `201`, `202`, `400`, `404`, `500`).
- `headers?: Record<string, string>` — Optional response headers (e.g., `{ Location: "/v1/jobs/<id>" }`).

## 3. Configuration & API Contract Changes

### `Config` (`apps/speckit-rest/src/common/config.ts`)
- **Removed**: `auditLog?: string` and `SPECKIT_REST_AUDIT_LOG` in `envSchema`.
- **Added**: `telemetryLog?: string` mapped from `SPECKIT_REST_TELEMETRY_LOG` (`optNonEmptyStr()`).

### `ServerInfo` (`apps/speckit-rest/src/modules/meta/meta.controller.ts` & `packages/client/src/types.ts`)
- **Removed**: `auditLog: boolean`.
- **Added**: `telemetryLog: boolean` (`Boolean(this.config.telemetryLog)`).

### Removed Legacy Token (`apps/speckit-rest/src/common/tokens.ts`)
- **Removed**: `RUNTIME_PORT` (replaced by live `HttpAdapterHost.httpAdapter.getHttpServer().address()` lookup in `SecurityMiddleware`).

## 4. Request Lifecycle Flow

```text
Incoming HTTP Request (any NestJS HTTP adapter: Fastify 5, Express 5, etc.)
  │
  ├─ 1. TelemetryMiddleware (NestMiddleware on "{*path}")
  │     • Creates TelemetryRequestState { startMs, meta: {} }
  │     • Registers res.once("finish", () => telemetry.write(entry))  ← single writer
  │     • Enters TelemetryContext.run(req, state, next)               ← AsyncLocalStorage + WeakMap
  │
  ├─ 2. SecurityMiddleware (NestMiddleware on "{*path}")
  │     • Validates Host (reading live bound port from httpAdapter.getHttpServer().address())
  │     • Validates Origin / CSRF
  │     • Allows GET /healthz & /docs* publicly
  │     • Verifies Bearer token (constant-time SHA-256) → TelemetryContext.setAuth(auth, req)
  │     • Enforces SessionIsolationPolicy.accessRoute via AuthorizationService
  │     • Enforces @nestjs/throttler rate limit
  │     • On rejection: writes canonical JSON error to ServerResponse & ends (triggers finish → 1 telemetry entry)
  │
  ├─ 3. Routing
  │     ├── Unmatched route → NestJS NotFoundException → ApiExceptionFilter (HttpAdapterHost.reply 404) → finish (1 entry)
  │     ├── Dynamic CLI route (CommandsModule via HttpAdapterHost) → CommandExecutorService.execute() → TelemetryService.setMeta() → httpAdapter.reply() → finish (1 entry)
  │     └── NestJS Controller route:
  │           • AuthorizationGuard (@Can / @Can.Anyone; reads auth via TelemetryContext)
  │           • TelemetryInterceptor (merges @TelemetryMeta + :projectId / :groupId into state.meta)
  │           • HttpResponseInterceptor (unwraps HttpResponse → httpAdapter.setHeader + httpAdapter.status)
  │           • Controller (@CurrentAuth(), @Param(), @Body(), @Query(); zero @Req/@Res)
  │           • Services (call telemetry.setMeta(...); return plain objects or HttpResponse<T>)
  │           • On error: ApiExceptionFilter (HttpAdapterHost.reply) → finish (1 entry)
  │           • On @Sse(): SseStream emits status/log/done/ping Observable<MessageEvent> → finish (1 entry)
```
