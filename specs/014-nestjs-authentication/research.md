# Phase 0 Research: Official NestJS Authentication Rework for Spec Kit REST

**Feature**: `014-nestjs-authentication` | **Date**: 2026-12-05

## 1. Official Package Verification (`@nestjs/authentication`)

- **Decision**: Install and adopt `@nestjs/authentication` (`^1.0.0`, native ESM `"type": "module"`) as the single authentication engine in `apps/speckit-rest`.
- **Rationale**:
  - Inspected `@nestjs/authentication@1.0.0` directly from the npm registry (`package.json`, `dist/*.d.ts`, `dist/guards/authentication.guard.js`, `dist/utils/auth-state.util.js`, `dist/utils/transport-errors.util.js`).
  - Peer dependencies match our exact workspace runtime (`@nestjs/core: ^12.0.0`, `@nestjs/common: ^12.0.0`, `rxjs: ^7.1.0`, `reflect-metadata: ^0.2.0`, Node `>= 20.19.0`), zero third-party runtime dependencies, and native ESM exports.
  - Built as the first-party companion to our already-installed `@nestjs/authorization@1.0.0`:
    - `AuthenticationGuard` is branded with `AUTHENTICATION_GUARD_BRAND` so `@nestjs/authorization` verifies execution order at startup.
    - `AuthenticationGuard` writes `request.user = result.user`, which `@nestjs/authorization`'s built-in `defaultGetUser(context)` reads natively—eliminating our custom `getUser` telemetry-context bridge.
    - `@Public()` from `@nestjs/authentication` is natively recognized by BOTH `AuthenticationGuard` and `AuthorizationGuard` (replacing custom `@AllowPublic()` / `Can.Anyone()`).
    - `@CurrentUser()` from `@nestjs/authentication` supports TypeScript module augmentation (`declare module "@nestjs/authentication" { interface AuthenticationTypes { user: AuthContext; } }`), giving controllers strongly typed `AuthContext` injection directly (replacing custom `@CurrentAuth()`).
- **Alternatives considered**:
  - `@nestjs/passport` + `passport-http-bearer`: Legacy Passport wrapper, extra transitive dependencies, CJS-oriented ecosystem, and does not integrate natively with NestJS v12 `@nestjs/authorization`'s `@Public()` and guard-brand checks. Rejected.
  - `@nestjs/jwt` standalone recipe: Assumes JWT sign-in/login flows, which would break our localhost opaque Bearer token wire contract (`SPECKIT_REST_TOKEN`, scoped tokens file, and revocable in-memory session tokens) used across `speckit-web`, `speckit-mcp`, `speckit-acp`, `speckit-sandbox`, and `@speckit-studio/client`. Rejected.

## 2. Credential Provider Architecture (`AuthenticationProvider` + `AuthenticationRegistry`)

- **Decision**: Implement two cohesive, single-responsibility `AuthenticationProvider<AuthContext>` subclasses registered in `AuthenticationRegistry` in ascending order:
  1. `StaticBearerTokenProvider` (`order: 0`): Extracts `Authorization: Bearer <token>` (case-insensitive `Bearer` scheme, trimmed token). Returns `null` if no `Authorization` header or non-Bearer scheme; throws `AuthenticationError` if a `Bearer` header is empty/malformed. Evaluates all static tokens (`primary` + configured `scopedTokens`) using constant-time SHA-256 (`crypto.timingSafeEqual`) without short-circuiting. On match, records caller identity into `TelemetryContext` for request-finish JSONL logging and returns `{ user, session }`. On miss, returns `null` so the next provider runs.
  2. `SessionBearerTokenProvider` (`order: 1`): Extracts `Authorization: Bearer <token>`. Returns `null` if no `Authorization` header or non-Bearer scheme. Verifies against `SessionTokenStore.verify(token)` (constant-time SHA-256 across all non-expired session tokens). On match, records caller identity into `TelemetryContext` and returns `{ user: { name: rec.label, scope: "session", projectId: rec.projectId }, session }`. On miss (unknown, expired, or revoked Bearer token), throws `AuthenticationError("Missing or invalid bearer token", { code: "unauthorized", challenge: 'Bearer realm="speckit-rest"' })`.
  - Both providers implement `challenge()` returning `'Bearer realm="speckit-rest"'`, which `AuthenticationGuard` deduplicates via `Set` and writes to `WWW-Authenticate` via `HttpAdapterHost`.
- **Rationale**:
  - Directly leverages `@nestjs/authentication`'s ordered multi-provider registry (`AuthenticationRegistry.registerProvider(this, { order })`) rather than reimplementing provider dispatch in a custom `AuthService`.
  - Separates static file/env credentials from dynamic revocable 24h session credentials cleanly into small (~45-line) unit-testable classes.
  - Preserves constant-time SHA-256 verification across all candidates and guarantees invalid Bearer tokens always throw `AuthenticationError` (even if a route ever uses `@Authenticate({ optional: true })`).
- **Alternatives considered**:
  - `ApiKeyProvider` from `@nestjs/authentication`: Requires strict `<prefix>_<16hex>_<secret>` format (`API_KEY_PATTERN`). Existing `speckit-rest` tokens (user-supplied `SPECKIT_REST_TOKEN`, generated 32-byte base64url primary/session tokens, and scoped tokens `>= 16` chars) do not follow that prefix format. Rejected to avoid breaking wire compatibility.
  - Single monolithic provider combining static and session stores: Works, but misses the clean separation of static vs. revocable session credential sources that `AuthenticationRegistry` is specifically designed for. Rejected.

## 3. Guard Ordering & Localhost Perimeter Separation

- **Decision**:
  - Replace monolithic `SecurityMiddleware` with a focused `LocalhostPerimeterMiddleware` (`NestMiddleware` on `{*path}`) enforcing **only** loopback `Host` (`403 bad_host`, resolving ephemeral port `0` dynamically via `HttpAdapterHost`) and `Origin`/CORS (`403 bad_origin`) on every incoming request (including `/healthz`, `/docs`, and unregistered paths). No bearer token parsing and no hardcoded `/healthz` or `/docs` bypass paths remain in middleware.
  - Configure `AuthenticationModule.forRoot({ isGlobal: true, globalGuard: false })` and `AuthorizationModule.forRoot({ isGlobal: true, globalGuard: false, policies: [ServerAccessPolicy, SessionIsolationPolicy, JobPolicy] })` inside `AuthModule`, and register the 4 global `APP_GUARD` providers in exact, deterministic order:
    1. `{ provide: APP_GUARD, useExisting: AuthenticationGuard }` (`@nestjs/authentication`) — authenticates via `AuthenticationRegistry` providers; skips `@Public()`; populates `request.user`.
    2. `{ provide: APP_GUARD, useClass: SessionRouteGuard }` — enforces `SessionIsolationPolicy.accessRoute` via `AuthorizationService` (denies disallowed session-token routes with `403 forbidden` + `{ reason: "session_token_route" }` before rate limiting and scope checks).
    3. `{ provide: APP_GUARD, useClass: TokenRateLimitGuard }` — enforces per-token `@nestjs/throttler` `ThrottlerStorage` limit (`429 rate_limited` + `Retry-After`) before controller pipes/handlers.
    4. `{ provide: APP_GUARD, useExisting: AuthorizationGuard }` (`@nestjs/authorization`) — reads `request.user` via built-in `defaultGetUser` (no custom `getUser` option needed), respects `@Public()`, enforces `@Can(...)` policies, and denies undecorated routes by default.
- **Rationale**:
  - Preserves exact deterministic security precedence required by Constitution Principle II, `011-nestjs-authorization`, and existing test suites: `Host` (`403`) -> `Origin` (`403`) -> Bearer Auth (`401`) -> Session Route Isolation (`403 session_token_route`) -> Rate Limit (`429`) -> Policy Authorization (`403 insufficient_scope` / `read_only_mode` / `forbidden`) -> Validation (`400`) -> Handler.
  - Eliminates hardcoded public path lists (`/healthz`, `/docs*`) from middleware: `HealthController` uses official `@Public()` from `@nestjs/authentication`, and offline `/docs/*` routes served by `@scalar/fastify-api-reference` bypass controller guards naturally while still being gated by `LocalhostPerimeterMiddleware` (`Host`/`Origin`) and while non-`GET` methods on `/docs/*` hit the `404` anti-enumeration gate (`401`).
- **Alternatives considered**:
  - Leaving `globalGuard: true` on both modules and adding `SessionRouteGuard` + `TokenRateLimitGuard` in `AuthModule.providers`: Would run `AuthorizationGuard` BEFORE `SessionRouteGuard` and `TokenRateLimitGuard`, breaking precedence (`session_token_route` before `insufficient_scope`/`read_only_mode`, and counting requests before `400`/`403` controller errors). Rejected.
  - Keeping authentication inside `NestMiddleware`: Would bypass `AuthenticationGuard` and `@Public()` on controller routes, making `@nestjs/authentication` decorative rather than authoritative. Rejected.

## 4. Dynamic CLI Routes (93 Commands) & Unregistered-Route Anti-Enumeration

- **Decision**: Provide a single adapter-agnostic `RequestSecurityService` inside `AuthModule` that constructs a minimal public-API `ExecutionContext` wrapper (`createHttpExecutionContext(req, res)` using only `@nestjs/common` types—avoiding any private `@nestjs/core/helpers/*` deep import) and executes the exact same `AuthenticationRegistry.providers` chain, `SessionIsolationPolicy.accessRoute`, and `ThrottlerStorage` rate limit for the two non-controller HTTP entry points:
  1. **93 dynamically mounted CLI routes (`CommandsModule`)**: Each `adapter[verb](url, ...)` handler invokes `const actor = await this.requestSecurity.enforce(req, res)` and passes `actor` directly to `CommandExecutorService.execute(...)`.
  2. **Unregistered routes & pre-guard body-parse errors (`ApiExceptionFilter`)**: Verified in `@nestjs/core/exceptions/exceptions-handler.js` that NestJS v12 supports `async catch()` on global `ExceptionFilter`s, **but does not attach `.catch()` to a rejected filter promise**. Therefore `ApiExceptionFilter.catch()` MUST wrap `await this.requestSecurity.enforce(request, response)` in a `try/catch` and pass any caught error through `formatErrorResponse` + `reply`. This gate triggers ONLY when `request.user === undefined` (no guard succeeded) AND the exception is either:
     - an unmatched-route `NotFoundException` from Nest's `registerNotFoundHandler` (`exception instanceof NotFoundException && exception.message.startsWith("Cannot ")`), or
     - a pre-guard HTTP-adapter body-parse / payload-limit error (`exception instanceof HttpException && exception.cause !== undefined && !(exception.cause instanceof AuthorizationError) && !(exception.cause instanceof AuthenticationError) && [400, 413, 415].includes(exception.getStatus())`, as mapped by `FastifyAdapter.mapException`).
     If unauthenticated, it responds `401 unauthorized` + `WWW-Authenticate` (preventing route-existence probing via malformed/oversized `POST` as well as unknown paths); if session-disallowed, `403 forbidden` (`session_token_route`); if throttled, `429 rate_limited` + `Retry-After`; only authenticated, authorized, non-throttled callers proceed to the original `404`/`400`/`413`/`415` error response.
- **Rationale**:
  - Guarantees **zero duplicated token-verification code**: all three surfaces (controllers, 93 dynamic CLI routes, and anti-enumeration 404 gate) run the exact same `AuthenticationRegistry` providers.
  - Preserves 100% HTTP-adapter-agnosticism (zero Fastify imports outside `bootstrap.ts` and `docs.service.ts`).
  - Avoids fragile wildcard `@All("v1/*")` controller hacks that could shadow static controllers or corrupt route matching.
- **Alternatives considered**:
  - Mounting a wildcard catch-all `@Controller("v1")` for 93 dynamic CLI routes: Risks conflicting with static controllers (`ProjectsController`, `SddController`, `GroupsController`, `JobsController`, `WorkspacesController`, `VerifyController`, `FoldersController`, `McpController`) and breaking exact parameter matching. Rejected.
  - Importing `ExecutionContextHost` from `@nestjs/core/helpers/execution-context-host.js`: Relies on an undocumented internal subpath that could move across `@nestjs/core` updates. Rejected in favor of a tiny 12-line public-API `ExecutionContext` adapter in `request-security.service.ts`.

## 5. Error Envelope & `WWW-Authenticate` Compatibility

- **Decision**: Update `formatErrorResponse` in `apps/speckit-rest/src/common/errors.ts` to handle `AuthenticationError` directly and map `HttpException` with `status === 401` to `{ ok: false, error: { code: "unauthorized", message: "Missing or invalid bearer token" } }` (previously all 4xx `HttpException`s except `404`/`429` fell into `code: "invalid_request"`).
- **Rationale**:
  - `@nestjs/authentication`'s `AuthenticationGuard` uses `refusal()` to set `WWW-Authenticate: Bearer realm="speckit-rest"` via `adapterHost.httpAdapter.setHeader(...)` and throws `UnauthorizedException` (`401`).
  - Updating `formatErrorResponse` ensures `ApiExceptionFilter` emits our canonical structured error envelope (`code: "unauthorized"`) while preserving the `WWW-Authenticate` header set by `@nestjs/authentication`.
- **Alternatives considered**:
  - Writing raw JSON inside a custom guard override: Would bypass `ApiExceptionFilter` and break uniform error handling. Rejected.

## 6. Telemetry Context Simplification

- **Decision**: Keep `TelemetryContext.setAuth(auth, req)` exclusively for `TelemetryMiddleware`'s `res.once("finish")` JSONL writer, and remove `getRequestAuth`, `getRequestAuthOrNull`, `TelemetryContext.getAuth`, and `TelemetryContext.getAuthOrNull`.
- **Rationale**:
  - With `@nestjs/authentication` owning request identity (`request.user`, `@CurrentUser()`, `AuthenticationContext`) and `@nestjs/authorization` reading `request.user` natively, `TelemetryContext` no longer serves as an authentication store—eliminating coupling between telemetry and auth/authz.
  - Calling `telemetryContext.setAuth(user, req)` upon successful credential validation in the registered providers ensures telemetry logs capture accurate `tokenName` and `scope` even when downstream guards (`403`, `429`), pipes (`400`), or handlers (`404`, `500`) terminate the request.
