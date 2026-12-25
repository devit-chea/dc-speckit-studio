# Phase 0 Research: Policy-Based Authorization with `@nestjs/authorization`

**Feature**: `011-nestjs-authorization` | **Date**: 2026-12-05

## 1. Official `@nestjs/authorization@1.0.0` Package Verification

- **Decision**: Install `@nestjs/authorization@^1.0.0` directly in `apps/speckit-rest/package.json`.
- **Rationale**: Verified directly from npm (`@nestjs/authorization@1.0.0`, authored by Kamil Mysliwiec, MIT):
  - Native ESM (`"type": "module"`), `engines.node >= 20.19.0`, `peerDependencies: { "@nestjs/core": "^12.0.0", "@nestjs/common": "^12.0.0", "rxjs": "^7.1.0", "reflect-metadata": "^0.1.13 || ^0.2.0" }`.
  - Optional peers (`@nestjs/authentication`, `@nestjs/microservices`, `@nestjs/websockets`) are marked `optional: true` in `peerDependenciesMeta` — no unnecessary packages required.
  - Pre-compiled JS ships with `__metadata("design:paramtypes", ...)` so it works identically under `tsc`, `tsx` (esbuild), and Vitest 5 (Oxc).
  - Tested upstream against `@nestjs/platform-fastify@12.6.3` and `vitest@5.1.2`, matching our exact runtime stack.
- **Alternatives considered**:
  - `@casl/ability` with custom guards: Rejected — the user explicitly requested the official NestJS authorization package documented at `https://docs.nestjs.com/security/authorization`.
  - Keeping custom `ScopeGuard` + `SetMetadata`: Rejected — lacks deny-by-default enforcement, bootstrap route verification, standardized `AuthorizationService` for imperative service checks, and structured `AuthorizationEvents`.

## 2. Subject Propagation (`AuthContext` → `AuthorizationGuard`)

- **Decision**: Keep `SecurityLifecycleService` as the pre-routing localhost security perimeter (`Host`, `Origin`, public `/healthz` + `/docs*` bypass, constant-time bearer verification, pre-routing session-token route confinement, and `@nestjs/throttler`), attach the authenticated `AuthContext` onto `req.user` (and audit WeakMap via `AuthService.setAuth`), and configure `AuthorizationModule.forRoot({ getUser: (ctx) => getRequestAuthOrNull(ctx.switchToHttp().getRequest()) })`.
- **Rationale**:
  - `SecurityLifecycleService` runs in Fastify's `onRequest` hook BEFORE routing so unauthorized callers receive `403 bad_host` / `403 bad_origin` / `401 unauthorized` / `403 session_token_route` / `429 rate_limited` even on unknown `404` URLs (Constitution Principle II).
  - Providing an explicit `getUser` function returning `AuthContext | null` reads from our tamper-proof `WeakMap` (`AUTH_MAP`) rather than mutable request properties (and returning `null` for unauthenticated public routes lets `@nestjs/authorization` classify guests cleanly as `null`).
  - No `@nestjs/authentication` dependency is needed because bearer token verification (primary token, scoped tokens JSON file, and in-memory 24h `SessionTokenStore`) is already handled by `AuthService`.
- **Alternatives considered**:
  - Moving bearer auth into a NestJS Guard instead of Fastify `onRequest`: Rejected — NestJS guards do NOT run on unmatched `404` routes or dynamically mounted `fastify.route(...)` CLI handlers, which would violate the localhost security perimeter tested in `nest-bootstrap.test.ts` and `session-token-routes.test.ts`.

## 3. Pure Boolean `@Policy()` Classes + Canonical Wire Error Mapping

- **Decision**: Author pure boolean `@Policy()` classes (`ServerAccessPolicy`, `SessionIsolationPolicy`, `JobPolicy`) that never throw HTTP exceptions, and translate `AuthorizationError` (both direct `AuthorizationError` from `AuthorizationService.authorize()` in dynamic Fastify routes and `HttpException.cause instanceof AuthorizationError` from `AuthorizationGuard` / `AuthorizationErrorInterceptor` on controllers) into canonical `{ ok: false, error: { code, message, details? } }` responses inside `formatErrorResponse()` (`apps/speckit-rest/src/common/errors.ts`).
- **Rationale**:
  - Verified in `@nestjs/authorization@1.0.0`'s `dist/utils/transport-error.util.js`: `AuthorizationGuard` and `AuthorizationErrorInterceptor` wrap every denial into `UnauthorizedException(undefined, { cause: AuthorizationError })` or `ForbiddenException(undefined, { cause: AuthorizationError })`, preserving `{ reason, policy, ability, status }` on `exception.cause`.
  - Mapping `(policy, ability, reason)` in one central place (`formatErrorResponse`) gives us:
    1. Pure boolean policies that are trivial to unit test without HTTP mocks (`expect(policy.mutate(admin)).toBe(false)`).
    2. Exact existing wire error codes (`insufficient_scope`, `read_only_mode`, `forbidden` + `{ reason: "session_token_route" }`, `unauthorized`) with zero breaking changes to any client or test.
    3. Clean deny-by-default behavior (`policy === null` → `403 forbidden` or `401 unauthorized`).
- **Alternatives considered**:
  - Throwing `ApiError` from inside `@Policy()` methods: Rejected — breaks `AuthorizationService.can()` (which expects non-throwing boolean evaluation for response shaping and filtering) and couples domain policies to HTTP status codes.

## 4. Stacked `@Can()` Evaluation Order & Composed Route Decorators

- **Decision**: Use `@nestjs/authorization`'s native `@Can(Policy, ability)` and `@Can.Anyone()`, plus thin NestJS `applyDecorators(...)` shorthand compositions where convenient (`AllowRead`, `AllowWrite`, `AllowNonSessionWrite`, `AllowProjectRead`, `AllowProjectWrite`, `AllowNonSessionRead`) so controllers stay concise and readable while every decorator expands purely to `@Can(...)` metadata understood natively by `AuthorizationGuard` and `PolicyRegistry`.
- **Rationale**:
  - Verified in `@nestjs/authorization@1.0.0`'s `dist/decorators/can.decorator.js`: stacked `@Can()` decorators prepend into `CAN_METADATA` so they execute **top-down in source order**, and class-level `@Can()` executes before method-level `@Can()`.
  - Ordering `@Can(SessionIsolationPolicy, "nonSession")` BEFORE `@Can(ServerAccessPolicy, "write")` BEFORE `@Can(ServerAccessPolicy, "mutate")` guarantees deterministic denial precedence:
    1. `session_token_route` (`403 forbidden`)
    2. `insufficient_scope` (`403 insufficient_scope`)
    3. `read_only_mode` (`403 read_only_mode`)
  - Every route on every controller carries explicit `@Can(...)` or `@Can.Anyone()`, so `PolicyRegistry`'s startup check emits zero "missing authorization" warnings AND any accidentally undecorated route is denied by default.
- **Alternatives considered**:
  - Repeating 3 separate `@Can(...)` lines on 40+ controller methods: Rejected — noisy and easy to mis-order; composing them with NestJS's built-in `applyDecorators()` guarantees consistent precedence while keeping 100% native `@nestjs/authorization` metadata.

## 5. Unifying Static Controllers, Dynamic CLI Routes & Conditional Operations

- **Decision**:
  - **Static NestJS controllers**: Protected declaratively via `@Can(...)` / `@Can.Anyone()` enforced by `@nestjs/authorization`'s global `AuthorizationGuard`.
  - **Dynamic Fastify CLI routes (93 routes in `CommandExecutorService`)**: Enforced imperatively via `await this.authorization.authorize(ServerAccessPolicy, "executeRisk", actor, spec.risk)` and (when `spec.risk !== "read"`) `await this.authorization.authorize(ServerAccessPolicy, "mutate", actor)` — throwing `AuthorizationError` mapped identically by `ApiExceptionFilter`.
  - **Pre-routing session-token route allow-list (`SecurityLifecycleService`)**: Delegates to `await this.authorization.can(SessionIsolationPolicy, "accessRoute", authCtx, req.method, pathname)` so the allow-list rule lives inside `SessionIsolationPolicy` as a single source of truth.
  - **Conditional `dry_run` (`POST /v1/projects/:projectId/sdd/features`)**: Route carries `@Can(ServerAccessPolicy, "read")` (plus project session check); when `!dryRun`, service calls `await this.authorization.authorize(ServerAccessPolicy, "write", actor)` and `await this.authorization.authorize(ServerAccessPolicy, "mutate", actor)`.
  - **Resource visibility (`JobsController`, `ProjectsController`)**: Uses `await this.authorization.can(JobPolicy, "view", actor, job.project)` and `await this.authorization.can(SessionIsolationPolicy, "accessProject", actor, project.id)` for clean filtering and `404` concealment of cross-project jobs.
- **Rationale**: Zero duplicated scope or read-only checks remain in `AuthService`, `ScopeGuard`, `CommandExecutorService`, or `SddCommandsService`; `ScopeGuard`, `auth.decorators.ts` legacy metadata keys, and `AuthService.requireScope()` are removed completely.
