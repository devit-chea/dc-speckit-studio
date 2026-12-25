# Feature Specification: Official NestJS Authentication Rework for Spec Kit REST

**Feature Branch**: `014-nestjs-authentication`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "rework on auth in speckit-rest with official nestjs https://docs.nestjs.com/security/authentication"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Unified Official Authentication Engine & Fail-Closed Route Protection (Priority: P1)

As a maintainer and security reviewer of the Spec Kit REST service, I want caller authentication to be powered by the official NestJS authentication package (`@nestjs/authentication`)—with global fail-closed route protection, declarative public-route opt-outs, and registered credential providers replacing manual bearer-token parsing inside custom middleware—so that every endpoint requires verified credentials by default and authentication follows the standard NestJS security model.

**Why this priority**: Replacing bespoke authentication middleware with `@nestjs/authentication` as the single source of truth for caller identity is the core architectural improvement requested. It eliminates duplicated manual token handling, guarantees fail-closed protection on newly added routes, and makes the authentication layer clean and auditable.

**Independent Test**: Can be fully tested by exercising designated public routes (`GET /healthz`, offline `/docs` assets), protected API endpoints with missing, malformed, invalid, primary, and scoped bearer tokens, and an intentionally undecorated test controller route, verifying that unauthenticated requests receive `401 unauthorized` (with `WWW-Authenticate: Bearer realm="speckit-rest"`) while valid credentials resolve the exact caller identity.

**Acceptance Scenarios**:

1. **Given** an unauthenticated caller requests any protected endpoint (including an intentionally undecorated controller route), **When** the request passes localhost host and origin validation, **Then** authentication rejects the request with `401 unauthorized`, the canonical structured error envelope, and `WWW-Authenticate: Bearer realm="speckit-rest"`.
2. **Given** a caller presents a valid primary token (from configuration or `0600` token file) or a valid scoped token (`read`, `write`, or `admin` from the scoped tokens file) via `Authorization: Bearer <token>`, **When** calling a protected endpoint, **Then** the registered credential provider verifies the token in constant time via SHA-256 and attaches the typed caller identity (`name`, `scope`) to the request context.
3. **Given** an unauthenticated caller requests a designated public endpoint (`GET /healthz` or `GET` for offline `/docs` API documentation assets), **When** the request passes localhost host and origin validation, **Then** the public opt-out allows the request without requiring a bearer token.
4. **Given** a caller sends a missing, empty, wrong-scheme (e.g., `Basic`), or invalid `Authorization` header, **When** calling a protected endpoint, **Then** authentication rejects it with `401 unauthorized` without leaking raw credential values or exposing whether a token format or value failed.

---

### User Story 2 - Unified Session-Token Provider & Native Handoff to Policy Authorization (Priority: P1)

As a Studio operator running sandboxed coding-agent sessions with 24-hour project-scoped session tokens, I want session-token verification to participate in the same official `@nestjs/authentication` provider chain and hand off the verified caller directly into `@nestjs/authorization` (with authentication registered strictly ahead of authorization), so that authorization policies and controllers consume the authenticated caller natively without custom request-context bridging glue.

**Why this priority**: `speckit-rest` already uses `@nestjs/authorization` for policy enforcement and depends on revocable, project-scoped session tokens to isolate sandboxed agents. Integrating static tokens and session tokens into `@nestjs/authentication` and feeding the verified caller straight into `@nestjs/authorization` completes the official NestJS security pipeline.

**Independent Test**: Can be fully tested by issuing a project-scoped session token (`POST /v1/session-tokens`), verifying authenticated access to same-project endpoints, verifying policy denial on cross-project and restricted management endpoints, revoking or expiring the session token and confirming immediate `401 unauthorized` rejection before authorization runs, and running isolated unit tests on the credential provider(s) without an HTTP server.

**Acceptance Scenarios**:

1. **Given** an operator issues a project-scoped session token bound to `proj-a`, **When** a caller presents that bearer token, **Then** the authentication provider verifies it in constant time against its stored SHA-256 hash and produces a typed caller identity with `scope: "session"`, `projectId: "proj-a"`, and the token's label.
2. **Given** a session token has been revoked (`DELETE /v1/session-tokens/:id`) or has passed its 24-hour TTL, **When** a caller presents it on any protected route, **Then** authentication rejects it with `401 unauthorized` before any authorization policy evaluates.
3. **Given** authentication succeeds for any token type (`primary`, `read`, `write`, `admin`, or `session`), **When** policy authorization evaluates and the controller handler executes, **Then** both receive the verified caller identity directly from the official authentication context rather than a custom telemetry-context bridge.
4. **Given** the credential provider(s) are invoked directly in unit tests without starting an HTTP server, **When** tested against primary, scoped, active session, expired session, revoked session, missing, and invalid bearer tokens, **Then** every case deterministically resolves the exact expected caller identity or unauthenticated rejection.

---

### User Story 3 - Clean Separation of Localhost Perimeter, Dynamic CLI Routes, Rate Limiting & Telemetry (Priority: P2)

As a maintainer and security auditor of the Spec Kit REST service, I want localhost perimeter checks (`Host` and `Origin`), anti-enumeration ordering before `404`, the 93 dynamically mounted `specify` CLI routes, per-token rate limiting, and request telemetry recording to integrate cleanly with the official `@nestjs/authentication` engine—remaining completely HTTP-adapter-agnostic and preserving 100% wire compatibility—so that there is zero duplicated authentication logic and zero regression for `speckit-web`, `speckit-mcp`, `speckit-acp`, `speckit-sandbox`, or `@speckit-studio/client`.

**Why this priority**: Security in `speckit-rest` relies on defense-in-depth ordering (preventing route enumeration via `404`, enforcing `Host`/`Origin` on every path including public ones, authenticating dynamically mounted CLI routes, keying rate limits on verified token names, and logging actor identity on every request). Aligning all of these with `@nestjs/authentication` ensures full behavioral parity while keeping the codebase minimal and adapter-agnostic.

**Independent Test**: Can be fully tested by sending disallowed-host, disallowed-origin, unauthenticated, session-token, and rate-limited requests to static routes, dynamic CLI routes, and unregistered `/v1/*` paths, inspecting HTTP status codes, error envelopes, response headers (`WWW-Authenticate`, `Retry-After`), telemetry JSONL records, and static import checks confirming zero legacy auth plumbing and zero engine-specific HTTP imports outside `bootstrap.ts` and `docs.service.ts`.

**Acceptance Scenarios**:

1. **Given** a request arrives with a disallowed `Host` or `Origin` header for any path (including `/healthz`, `/docs`, or an unregistered `/v1/*` path), **When** processed by the localhost perimeter, **Then** it is rejected with `403 bad_host` or `403 bad_origin` before authentication or routing runs.
2. **Given** an unauthenticated request arrives for an unregistered `/v1/*` path or a session-token request arrives for a disallowed/unregistered path, **When** processed by the server, **Then** authentication (`401 unauthorized`) and session-token route confinement (`403 forbidden` with `{ reason: "session_token_route" }`) still execute before returning `404 Route not found`, preventing route enumeration.
3. **Given** an authenticated caller invokes any of the 93 dynamically mounted `specify` CLI routes, **When** the request executes, **Then** authentication is performed through the exact same `@nestjs/authentication` layer—never a separate manual token-checking path—and feeds the verified caller identity into authorization and execution.
4. **Given** an authenticated caller exceeds the configured per-minute request quota, **When** the next request arrives, **Then** the server responds with `429 rate_limited` and a `Retry-After` header keyed on the verified caller identity, and the telemetry log records exactly one entry with actor name, scope, status, and duration and zero raw secret content.

---

### Edge Cases

- What happens when the `Authorization` header uses mixed casing in the `Bearer` scheme (`bearer <token>`, `BEARER <token>`) or leading/trailing spaces around the token? Valid case-insensitive `Bearer` headers with a valid token MUST authenticate cleanly; non-Bearer schemes (such as `Basic`), empty tokens, or missing headers MUST fail closed with `401 unauthorized`.
- What happens when two candidate tokens share prefixes or differ in length? Constant-time SHA-256 digest comparison MUST evaluate candidates without timing-attack short-circuits.
- What happens when the configured primary token file does not yet exist vs. exists with group/other read permissions? Startup token resolution MUST preserve automatic creation with `0700` directory / `0600` file permissions and warning on overly permissive file modes.
- What happens when a caller sends a non-`GET` request (such as `POST` or `DELETE`) to `/healthz` or `/docs/*`? Only `GET` requests to designated public endpoints (`/healthz` and offline `/docs` assets) are exempt from authentication; non-`GET` requests MUST require authentication.
- What happens when the server binds to ephemeral port `0` (`SPECKIT_REST_PORT=0`)? The localhost `Host` header validator MUST dynamically resolve the actual OS-assigned listening port so valid loopback requests succeed while foreign hosts are rejected.
- What happens when an authentication failure (`401`) occurs on a controller route, a dynamic CLI route, or an unregistered `/v1/*` route? Every path MUST produce the exact same structured error envelope (`{ ok: false, error: { code: "unauthorized", message: "Missing or invalid bearer token" } }`), include `WWW-Authenticate: Bearer realm="speckit-rest"`, and write exactly one telemetry record with anonymous actor metadata and zero raw token content.
- What happens when concurrent requests arrive with different bearer tokens (e.g., an `admin` token and a `session` token in flight simultaneously)? Per-request authentication and telemetry state MUST remain strictly isolated with zero cross-request identity leakage.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The REST service MUST adopt the official NestJS authentication package (`@nestjs/authentication`) as its single authentication engine, configuring authentication globally and registering it strictly before authorization (`@nestjs/authorization`) so caller identity is always resolved prior to policy evaluation.
- **FR-002**: Authentication MUST operate in **fail-closed (authenticated-by-default)** mode across the service: every route requires verified caller credentials unless explicitly exempted (declarative `@Public()` opt-out on public controller routes and `GET`-only offline `/docs` plugin routes, with non-`GET` methods on `/docs` failing closed through authentication).
- **FR-003**: All existing bearer credential sources MUST be verified through credential provider(s) registered with `@nestjs/authentication`, preserving constant-time SHA-256 verification and zero raw secret exposure:
  - Primary admin bearer token (configured via environment or `0600` token file),
  - Optional scoped bearer tokens (`read`, `write`, `admin` loaded from the scoped tokens JSON file), and
  - In-memory 24-hour revocable project-scoped session tokens (`scope: "session"`, `projectId`, `label`, capped at 100 live tokens) issued via `POST /v1/session-tokens` and revoked via `DELETE /v1/session-tokens/:id`.
- **FR-004**: Policy authorization (`@nestjs/authorization`) MUST obtain the authenticated caller directly from `@nestjs/authentication`'s resolved user context (removing the custom telemetry-context authentication bridge), and controllers MUST receive the typed caller identity through the official NestJS authentication user accessor.
- **FR-005**: Localhost perimeter checks (`Host` header validation returning `403 bad_host` with dynamic ephemeral-port resolution, and `Origin`/CORS validation returning `403 bad_origin`) MUST remain cleanly separated from bearer authentication and execute ahead of authentication and routing on every incoming request (including `/healthz`, `/docs`, and unregistered routes).
- **FR-006**: Anti-enumeration ordering, dynamic CLI route protection, and per-token rate limiting MUST rely on the single `@nestjs/authentication` engine with zero duplicated token verification:
  - Unauthenticated requests to unregistered `/v1/*` routes MUST return `401 unauthorized` before `404`,
  - Disallowed session-token requests MUST return `403 forbidden` (`{ reason: "session_token_route" }`) before `404`,
  - All 93 dynamically mounted `specify` CLI routes MUST authenticate via the same `@nestjs/authentication` layer, and
  - Per-token rate limiting (`429 rate_limited` with `Retry-After`) MUST be keyed on the verified caller identity.
- **FR-007**: Every authentication failure MUST return HTTP `401`, response header `WWW-Authenticate: Bearer realm="speckit-rest"`, and the canonical structured error envelope `{ ok: false, error: { code: "unauthorized", message: "Missing or invalid bearer token" } }`.
- **FR-008**: Telemetry logging MUST continue recording exactly one append-only JSONL entry per request—capturing verified `tokenName` and `scope` (or anonymous metadata when unauthenticated), HTTP method, URL, status code, and duration—across permitted responses, `401`/`403`/`429` rejections, and `404` responses without ever writing raw bearer secrets.
- **FR-009**: Legacy custom authentication boilerplate superseded by `@nestjs/authentication` (manual bearer-token verification in middleware, custom telemetry-to-authorization user bridging, and redundant auth wrappers) MUST be removed completely while preserving strict HTTP-adapter-agnosticism (zero direct HTTP-engine imports outside `bootstrap.ts` and `docs.service.ts`).
- **FR-010**: All authentication providers and credential flows MUST be covered by dedicated deterministic unit tests (verifying primary, scoped, active session, expired session, revoked session, malformed, and missing credentials without starting an HTTP server) in addition to full HTTP integration and workspace test suites.

### Key Entities

- **Authenticated Caller (`AuthContext`)**: The verified principal attached to an authenticated request, carrying `name`, `scope` (`read`, `write`, `admin`, or `session`), and optional bound `projectId` for session tokens.
- **Bearer Credential Provider**: Registered authentication provider responsible for extracting `Authorization: Bearer <token>` credentials and validating them in constant time against configured static tokens and active session tokens.
- **Session Token Record**: Short-lived (24-hour TTL), in-memory, revocable credential bound to a single `projectId` and `label`, stored exclusively as a SHA-256 digest with the raw secret returned once upon issuance.
- **Localhost Perimeter Validator**: Pre-routing loopback host and origin gate enforcing DNS-rebinding and cross-origin rules ahead of authentication and routing.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of HTTP endpoints in the REST service (both statically declared routes and all 93 dynamically mounted CLI routes) authenticate callers through one unified authentication mechanism with zero duplicated manual token-verification paths remaining.
- **SC-002**: 100% of protected endpoints—including newly added undecorated routes and unregistered `/v1/*` paths—reject unauthenticated requests by default with HTTP `401` and a `Bearer` authentication challenge, while designated public endpoints remain accessible without credentials.
- **SC-003**: 100% of credential scenarios (primary token, `read`/`write`/`admin` scoped tokens, active session token, expired session token, revoked session token, malformed header, and missing header) are verified deterministically in isolated unit tests without starting an HTTP server.
- **SC-004**: 100% of existing automated test suites across the REST service, MCP server, client package, and monorepo build/typecheck checks pass with zero weakened, skipped, or deleted assertions, confirming full wire-level and security-perimeter parity for all Studio clients.
- **SC-005**: 100% of permitted and denied HTTP requests emit exactly one telemetry log entry with accurate caller identity metadata and zero raw credential leakage.

## Assumptions

- **Zero breaking wire changes for existing clients**: All Studio clients (`apps/speckit-web`, `apps/speckit-mcp`, `apps/speckit-acp`, `apps/speckit-sandbox`, `@speckit-studio/client`, and direct API users) authenticate using opaque `Authorization: Bearer <token>` credentials (primary env/file token, optional scoped tokens JSON file, and revocable 24-hour session tokens via `POST/DELETE /v1/session-tokens`). Reworking authentication onto `@nestjs/authentication` preserves this exact wire protocol rather than introducing user accounts, password sign-in, or JWT login flows.
- **Official package compatibility**: `@nestjs/authentication` (`1.0.0`, peer dependencies `@nestjs/core: ^12.0.0`, `@nestjs/common: ^12.0.0`) is the official first-party NestJS v12 authentication package documented at `https://docs.nestjs.com/security/authentication` and pairs directly with the already-installed `@nestjs/authorization` (`1.0.0`). Exact package exports (provider base classes, guard options, decorators, and error classes) will be verified against the installed package during `/speckit-plan`.
- **HTTP-adapter-agnosticism preserved**: Consistent with `013-agnostic-audit-controllers`, all authentication, localhost perimeter, telemetry, controller, and dynamic CLI route files remain completely HTTP-adapter-agnostic, leaving only `bootstrap.ts` and `docs.service.ts` coupled to the configured HTTP adapter.
- **Existing authorization policies remain intact**: The policy-based authorization layer introduced in `011-nestjs-authorization` (`ServerAccessPolicy`, `SessionIsolationPolicy`, `JobPolicy`) remains in place and consumes the verified caller identity produced by `@nestjs/authentication`.
