# Contract: HTTP API, Security Perimeter, SSE & OpenAPI Parity

**Feature**: `009-rewrite-rest-nestjs`  
**Date**: 2026-12-05

The NestJS v12 rewrite MUST preserve 100% wire-level compatibility with all existing HTTP endpoints, headers, status codes, error envelopes, and streaming protocols consumed by `@speckit-studio/client`, `speckit-web`, `speckit-mcp`, and `speckit-acp`.

---

## 1. Global Transport & Security Perimeter (`onRequest`)

Executed before routing on **every** HTTP request (including unmatched 404 paths, `/docs*`, NestJS controllers, and dynamic CLI routes):

1. **Loopback Host Check**: `req.headers.host` (lowercased) must match `127.0.0.1`, `localhost`, `[::1]` (with or without `:<boundPort>`). Otherwise:
   - `403 Forbidden` — `{ "ok": false, "error": { "code": "bad_host", "message": "Host header not allowed" } }`
2. **Origin / CSRF Check**: If `req.headers.origin` is present, it must equal `http://<host>` or `https://<host>` (case-insensitive) or appear in `config.allowedOrigins`. Otherwise:
   - `403 Forbidden` — `{ "ok": false, "error": { "code": "bad_origin", "message": "Cross-origin requests are not allowed" } }`
3. **Public Unauthenticated Routes** (`GET` only):
   - `/healthz`, `/docs`, `/docs/`, `/docs/js/scalar.js`, `/docs/openapi.json`, `/docs/openapi.yaml`
4. **Bearer Token Authentication**: `Authorization: Bearer <token>` verified via constant-time SHA-256 across `[primary, ...scopedTokens]` and `SessionTokenStore`. Failure:
   - Header: `WWW-Authenticate: Bearer realm="speckit-rest"`
   - `401 Unauthorized` — `{ "ok": false, "error": { "code": "unauthorized", "message": "Missing or invalid bearer token" } }`
5. **Session-Token Deny-by-Default Allow-List** (when `auth.scope === "session"`):
   - Allowed ONLY:
     - `GET /v1/server`, `GET /v1/projects` (filtered to `auth.projectId`; `includeGroups` suppressed)
     - `GET /v1/jobs`, `GET|DELETE /v1/jobs/:id`, `GET /v1/jobs/:id/events` (filtered to `job.project === auth.projectId`)
     - `/v1/projects/:projectId(/*)?` ONLY where `decodeURIComponent(projectId) === auth.projectId`, EXCLUDING `DELETE .../registration` and `PATCH .../settings`
   - All other routes:
     - `403 Forbidden` — `{ "ok": false, "error": { "code": "forbidden", "message": "...", "details": { "reason": "session_token_route" } } }`
6. **Per-Token Rate Limiting** (when `config.rateLimit > 0`):
   - Header: `Retry-After: <seconds>`
   - `429 Too Many Requests` — `{ "ok": false, "error": { "code": "rate_limited", "message": "Rate limit exceeded; retry later" } }`
7. **Global HTTP Constraints**:
   - Body limit: `2 * 1024 * 1024` bytes (2 MiB) -> `413` structured error envelope
   - Trailing slash equivalence: `/v1/projects/` === `/v1/projects`
   - `exposeHeadRoutes: false`
   - Unknown routes (after passing security checks): `404` `{ "ok": false, "error": { "code": "not_found", "message": "Route not found" } }`

---

## 2. Complete Route Inventory (By NestJS Feature Module)

| Module | Controller / Registrar | Routes | Auth / Readonly Rules |
|---|---|---|---|
| **MetaModule** | `HealthController`, `MetaController`, `DocsService` | `GET /healthz`, `GET /docs*`, `GET /v1/server`, `GET /v1/commands`, `GET /v1/openapi.json` | `/healthz` & `/docs*` public; others `read` |
| **ProjectsModule** | `ProjectsController`, `ProjectSettingsController`, `SessionTokensController` | `GET /v1/projects`, `POST /v1/projects/register`, `POST /v1/projects/validate`, `DELETE /v1/projects/:projectId/registration`, `GET /v1/projects/:projectId/settings`, `PATCH /v1/projects/:projectId/settings`, `POST /v1/session-tokens` (`201`), `DELETE /v1/session-tokens/:id` (`204`) | Writes require `write` + `!readonly`; `PATCH settings`, `DELETE registration`, and session-token routes reject session tokens; group sandbox enable returns `422 sandbox_unsupported_for_group` |
| **GroupsModule** | `GroupsController` | `GET /v1/groups`, `POST /v1/groups` (`201`), `GET /v1/groups/:groupId`, `PATCH /v1/groups/:groupId`, `GET /v1/groups/:groupId/deletion-preview`, `DELETE /v1/groups/:groupId` (`?confirm=true`), `POST /v1/groups/:groupId/init`, `POST /v1/groups/:groupId/members` (`201`), `PATCH /v1/groups/:groupId/members/:alias`, `POST /v1/groups/:groupId/members/:alias/repair`, `DELETE /v1/groups/:groupId/members/:alias` | Mutations require `write` + `!readonly`; all blocked for session tokens |
| **JobsModule** | `JobsController` | `GET /v1/jobs`, `GET /v1/jobs/:id`, `DELETE /v1/jobs/:id` (`202` if cancelled, `200` otherwise), `GET /v1/jobs/:id/events` (SSE) | `DELETE` requires `write`; session tokens see only own project jobs |
| **CommandsModule** | Dynamic Fastify registrar via `HttpAdapterHost` | All **93** `COMMANDS` entries from `cli-registry.ts` under `/v1/...` and `/v1/projects/:projectId/...` | Enforces `spec.risk` (`read`/`write`/`danger`), `!readonly`, `confirm: true` (`428`), `--allow-trust` (`403`), per-project mutex, `202` + `Location` for `long`/`async` |
| **SddModule** | `SddController` | `GET .../sdd/status`, `GET\|PUT .../sdd/constitution`, `GET\|POST .../sdd/features`, `GET .../sdd/features/:feature`, `PUT .../sdd/active-feature`, `GET\|PUT .../sdd/features/:feature/files/*`, `GET .../sdd/templates/:name`, `POST .../sdd/features/:feature/setup-plan`, `POST .../sdd/features/:feature/setup-tasks`, `GET .../sdd/features/:feature/prerequisites`, `POST .../sdd/<phase>`, `POST .../sdd/commands/:command`, `POST .../sdd/prompt`, `GET\|POST .../sdd/sessions`, `GET\|DELETE .../sdd/sessions/:sessionId`, `POST .../sdd/sessions/:sessionId/reply` | Writes require `write` + `!readonly`; path confinement enforced on all file routes |
| **WorkspacesModule** | `BugsController`, `AssessmentsController`, `ProjectConfigController` | `GET .../bugs`, `GET .../bugs/:slug`, `GET\|PUT .../bugs/:slug/files/*`, `POST .../bugs/:slug/<assess\|fix\|test>`, `GET .../assessments`, `GET .../assessments/:slug`, `GET\|PUT .../assessments/:slug/files/*`, `POST .../assessments/:slug/<intake\|research\|define\|shape\|decide>`, `GET .../config/project`, `GET\|PUT .../config/hooks`, `GET\|PUT .../config/extensions/:extensionId` | Writes/dispatches require `write` + `!readonly`; path confinement enforced |
| **VerifyModule** | `VerifyController` | `GET /v1/projects/:projectId/verify/targets`, `POST /v1/projects/:projectId/verify/:target` | `POST` requires `write` + `!readonly`; supports host & fail-closed Docker Sandbox modes |
| **FoldersModule** | `FoldersController` | `GET /v1/folders`, `POST /v1/folders/pick` | Both require `write` + `!readonly`; picker returns `501 picker_unavailable` / `409 picker_busy` / `504 picker_timeout` |
| **McpModule** | `McpController` | `POST /v1/mcp` | Requires valid non-session token; validates JSON-RPC 2.0 (`400`), timeout (`504 mcp_timeout`), disconnect (`502 mcp_disconnected`) |

---

## 3. SSE Job Streaming Contract (`GET /v1/jobs/:id/events`)

- Response headers:
  - `content-type: text/event-stream`
  - `cache-control: no-cache`
  - `connection: keep-alive`
  - `x-accel-buffering: no`
- Event sequence:
  1. Immediately emits `event: status\ndata: <JobView without log>\n\n`
  2. If buffered log exists, emits `event: log\ndata: {"stream":"stdout","text":"...","replay":true}\n\n`
  3. If job is already finished, emits `event: done\ndata: <JobView without log>\n\n` and ends response.
  4. Otherwise subscribes to live `log`, `status`, and `done` events, sends `: ping\n\n` every 15s (`.unref()` timer), and cleans up timer + listeners on `done` or client socket `close`.

---

## 4. Audit Hook Contract (`onResponse`)

Every completed HTTP response appends one JSON line to `config.auditLog` (when configured) with:
`{ ts, tokenName, scope, method, url, status, durationMs, project?, group?, action?, sandboxed?, sandboxMode?, sandboxPolicy? }`.
