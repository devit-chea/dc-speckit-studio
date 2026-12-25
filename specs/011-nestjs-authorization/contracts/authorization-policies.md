# Contract: Controller & Service Authorization Policy Matrix

**Feature**: `011-nestjs-authorization` | **Service**: `apps/speckit-rest`

## 1. Composed Route Decorators (`src/modules/auth/auth.decorators.ts`)

All route authorization decorators are built exclusively on `@nestjs/authorization`'s `@Can()` and `@Can.Anyone()` via NestJS `applyDecorators()` (zero custom `SetMetadata` keys or custom guards):

| Decorator | Expands To (evaluated top-down) | Use Case |
|---|---|---|
| `@Can.Anyone()` | `@Can.Anyone()` | Public unauthenticated endpoints (`/healthz`) |
| `@AllowRead()` | `@Can(ServerAccessPolicy, "read")` | Authenticated read endpoints accessible to all scopes (including session) |
| `@AllowNonSessionRead()` | `@Can(SessionIsolationPolicy, "nonSession")`, `@Can(ServerAccessPolicy, "read")` | Read endpoints disallowed for session tokens (`groups`, `mcp`, `openapi`, `commands`) |
| `@AllowWrite()` | `@Can(ServerAccessPolicy, "write")`, `@Can(ServerAccessPolicy, "mutate")` | Mutating endpoints allowed for `write`, `session`, `admin` (blocked in `readonly`) |
| `@AllowWriteWhenReadonly()` | `@Can(ServerAccessPolicy, "write")` | Write action permitted even in `readonly` mode (`DELETE /v1/jobs/:id`) |
| `@AllowNonSessionWrite()` | `@Can(SessionIsolationPolicy, "nonSession")`, `@Can(ServerAccessPolicy, "write")`, `@Can(ServerAccessPolicy, "mutate")` | Management write endpoints disallowed for session tokens (blocked in `readonly`) |
| `@AllowProjectRead()` | `@Can(SessionIsolationPolicy, "accessProject", projectIdFromParams)`, `@Can(ServerAccessPolicy, "read")` | Project-scoped read endpoints |
| `@AllowProjectWrite()` | `@Can(SessionIsolationPolicy, "accessProject", projectIdFromParams)`, `@Can(ServerAccessPolicy, "write")`, `@Can(ServerAccessPolicy, "mutate")` | Project-scoped write endpoints |

Where `projectIdFromParams = (ctx: ExecutionContext) => [ctx.switchToHttp().getRequest<FastifyRequest>().params?.projectId ?? ""] as const`.

## 2. Complete Controller Route Matrix (100% Explicit — Deny by Default)

| Controller | Route | Decorator | Service-Level Policy Checks |
|---|---|---|---|
| `HealthController` | `GET /healthz` | `@Can.Anyone()` | None (public) |
| `MetaController` | `GET /v1/server` | `@AllowRead()` | None |
| `MetaController` | `GET /v1/openapi.json` | `@AllowNonSessionRead()` | None |
| `MetaController` | `GET /v1/commands` | `@AllowNonSessionRead()` | None |
| `ProjectsController` | `GET /v1/projects` | `@AllowRead()` | Filters projects with `AuthorizationService.can(SessionIsolationPolicy, "accessProject", actor, p.id)`; suppresses `includeGroups` when `!can(SessionIsolationPolicy, "nonSession", actor)` |
| `ProjectsController` | `POST /v1/projects/register` | `@AllowNonSessionWrite()` | None |
| `ProjectsController` | `POST /v1/projects/validate` | `@AllowNonSessionWrite()` | None |
| `ProjectsController` | `DELETE /v1/projects/:projectId/registration` | `@AllowNonSessionWrite()` | None |
| `ProjectSettingsController` | `GET /v1/projects/:projectId/settings` | `@AllowProjectRead()` | None |
| `ProjectSettingsController` | `PATCH /v1/projects/:projectId/settings` | `@AllowNonSessionWrite()` | None |
| `SessionTokensController` | `POST /v1/session-tokens` | `@AllowNonSessionWrite()` | None |
| `SessionTokensController` | `DELETE /v1/session-tokens/:id` | `@AllowNonSessionWrite()` | None |
| `GroupsController` | `GET /v1/groups`, `GET /v1/groups/:groupId`, `GET /v1/groups/:groupId/deletion-preview` | `@AllowNonSessionRead()` | None |
| `GroupsController` | `POST /v1/groups`, `PATCH /v1/groups/:groupId`, `DELETE /v1/groups/:groupId`, `POST /v1/groups/:groupId/init`, `POST /v1/groups/:groupId/members`, `PATCH /v1/groups/:groupId/members/:alias`, `POST /v1/groups/:groupId/members/:alias/repair`, `DELETE /v1/groups/:groupId/members/:alias` | `@AllowNonSessionWrite()` | None |
| `FoldersController` | `GET /v1/folders`, `POST /v1/folders/pick` | `@AllowNonSessionWrite()` (class-level) | None |
| `JobsController` | `GET /v1/jobs` | `@AllowRead()` | Filters jobs with `AuthorizationService.can(JobPolicy, "view", actor, j.project)` |
| `JobsController` | `GET /v1/jobs/:id`, `GET /v1/jobs/:id/events` | `@AllowRead()` | Checks `AuthorizationService.can(JobPolicy, "view", actor, job.project)` → `404` if false |
| `JobsController` | `DELETE /v1/jobs/:id` | `@AllowWriteWhenReadonly()` | Checks `AuthorizationService.can(JobPolicy, "view", actor, job.project)` → `404` if false |
| `SddController` | `GET status`, `GET constitution`, `GET features`, `GET features/:feature`, `GET features/:feature/files/*`, `GET templates/:name`, `GET features/:feature/prerequisites`, `GET sessions`, `GET sessions/:sessionId` | `@AllowProjectRead()` | None |
| `SddController` | `POST constitution..converge`, `POST commands/:command`, `POST prompt`, `POST sessions`, `POST sessions/:sessionId/reply`, `DELETE sessions/:sessionId`, `PUT constitution`, `PUT active-feature`, `PUT features/:feature/files/*`, `POST features/:feature/setup-plan`, `POST features/:feature/setup-tasks` | `@AllowProjectWrite()` | None |
| `SddController` | `POST features` | `@AllowProjectRead()` | When `!dryRun`, service calls `AuthorizationService.authorize(ServerAccessPolicy, "write", actor)` + `authorize(ServerAccessPolicy, "mutate", actor)` |
| `BugsController` | `GET`, `GET :slug`, `GET :slug/files/*` | `@AllowProjectRead()` | None |
| `BugsController` | `PUT :slug/files/*`, `POST :slug/assess`, `POST :slug/fix`, `POST :slug/test` | `@AllowProjectWrite()` | None |
| `AssessmentsController` | `GET`, `GET :slug`, `GET :slug/files/*` | `@AllowProjectRead()` | None |
| `AssessmentsController` | `PUT :slug/files/*`, `POST :slug/intake..decide` | `@AllowProjectWrite()` | None |
| `ProjectConfigController` | `GET project`, `GET hooks`, `GET extensions/:extensionId` | `@AllowProjectRead()` | None |
| `ProjectConfigController` | `PUT hooks`, `PUT extensions/:extensionId` | `@AllowProjectWrite()` | None |
| `VerifyController` | `GET targets` | `@AllowProjectRead()` | None |
| `VerifyController` | `POST :target` | `@AllowProjectWrite()` | None |
| `McpController` | `POST /v1/mcp` | `@AllowNonSessionRead()` | None |

## 3. Pre-Routing & Dynamic Route Service Checks

1. **`SecurityLifecycleService` (`onRequest` hook)**:
   - Runs `Host` (`403 bad_host`), `Origin` (`403 bad_origin`), public `/healthz` + `/docs*` bypass, constant-time bearer token check (`401 unauthorized`), attaches `AuthContext` (`AuthService.setAuth`), checks `await this.authorization.can(SessionIsolationPolicy, "accessRoute", authCtx, req.method, pathname)` (`403 forbidden`, `{ reason: "session_token_route" }`), and enforces `@nestjs/throttler` (`429 rate_limited`).
2. **`CommandExecutorService` (93 dynamic CLI routes)**:
   - Calls `await this.authorization.authorize(ServerAccessPolicy, "executeRisk", actor, spec.risk)`.
   - When `spec.risk !== "read"`, calls `await this.authorization.authorize(ServerAccessPolicy, "mutate", actor)`.
   - Both throw `AuthorizationError` mapped identically by `ApiExceptionFilter`.
