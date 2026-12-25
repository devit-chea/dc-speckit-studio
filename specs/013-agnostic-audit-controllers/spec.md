# Feature Specification: HTTP-Adapter-Agnostic Telemetry & Controller Architecture

**Feature Branch**: `013-agnostic-audit-controllers`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "rework on audit feature and controllers again cuz now fixed fastity req object tight to controller not a nestjs agostic way it would be problem if I need to switch to other adopate platform which is very wrong design in nestjs way."

## Clarifications

### Session 2026-12-05

- Q: When renaming `audit` to `telemetry`, should external configuration and API fields (`SPECKIT_REST_AUDIT_LOG`, `config.auditLog`, and `GET /v1/server`'s `auditLog` flag) be renamed with backward-compatible aliases, cleanly replaced everywhere, or kept unchanged while renaming only internal code? → A: Option B — Full clean rename everywhere (`telemetry` code, `SPECKIT_REST_TELEMETRY_LOG`, `config.telemetryLog`, `GET /v1/server` `telemetryLog`, OpenAPI, `@speckit-studio/client`, docs, and tests) with no legacy `audit` aliases.
- Q: Should this feature keep the remaining low-level HTTP-engine edge integrations (the pre-routing localhost security hook and the 93 dynamic CLI route registrar) at the adapter boundary, or also convert them to HTTP-adapter-agnostic NestJS primitives? → A: Option B — Also convert the pre-routing localhost security perimeter and the 93 dynamic CLI route registrar/executor to adapter-agnostic abstractions, leaving only the top-level bootstrap factory (`bootstrap.ts`) and offline API docs plugin registration (`docs.service.ts`) platform-specific.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - HTTP-Adapter-Agnostic Telemetry Recording & Metadata Attachment (Priority: P1)

As a maintainer of the Spec Kit REST service, I want the request telemetry subsystem (formerly referred to as "audit") to be cleanly renamed to `telemetry` everywhere and to capture request outcomes and accept telemetry metadata (such as action names, group identifiers, and sandboxing policy details) without requiring controllers or business services to accept or pass around a raw, engine-specific HTTP request object, so that telemetry logging works uniformly regardless of which underlying HTTP server platform is configured.

**Why this priority**: Passing raw engine-specific request objects into controllers and services solely to attach telemetry fields is the largest source of platform lock-in across the codebase. Fixing and renaming the telemetry architecture first eliminates the root cause of request-object threading across both controllers and domain services.

**Independent Test**: Can be fully tested by exercising endpoints (project groups, session token issuance/revocation, sandboxed and unsandboxed verify jobs, SDD runs, and rejected unauthenticated/unauthorized requests), inspecting the append-only JSONL telemetry log to verify every field matches expectations, confirming `SPECKIT_REST_TELEMETRY_LOG` and `GET /v1/server`'s `telemetryLog` flag work with zero legacy `audit` aliases, and verifying zero raw HTTP-engine types appear in the telemetry module or any telemetry metadata call site.

**Acceptance Scenarios**:

1. **Given** a route handler performs an observed action with static telemetry attributes (such as a group management action or session-token lifecycle event), **When** the request completes, **Then** the telemetry log records the exact action, entity identifiers, timing, status code, and actor identity without the handler accepting a raw HTTP request parameter.
2. **Given** a business service dynamically determines telemetry metadata during execution (such as whether a verification or workflow job ran inside a sandbox and which sandbox policy applied), **When** the operation completes or fails, **Then** the service attaches that metadata through an adapter-agnostic request-scoped telemetry context with no raw HTTP request parameter passed into the service.
3. **Given** a request is rejected before reaching a route handler (invalid `Host`, invalid `Origin`, missing/invalid bearer token `401`, forbidden session-token route `403`, rate-limited `429`, or unknown route `404`), **When** the response finishes, **Then** the telemetry log still captures the timestamp, actor name, scope, method, path, HTTP status, and duration without leaking bearer secrets or request bodies.
4. **Given** an operator configures `SPECKIT_REST_TELEMETRY_LOG` and queries `GET /v1/server`, **When** the response returns, **Then** the server reports `telemetryLog: true` (and `false` when unset) with matching OpenAPI and `@speckit-studio/client` types and zero legacy `auditLog` / `SPECKIT_REST_AUDIT_LOG` aliases.

---

### User Story 2 - Decoupled, Platform-Agnostic Controllers, Services, Security Perimeter & Dynamic Routes (Priority: P1)

As a maintainer who may swap or test against alternative HTTP adapter platforms in the future, I want every HTTP controller, domain service, authorization parameter accessor, global error handler, pre-routing localhost security perimeter, and dynamic CLI command route registrar to depend solely on platform-agnostic abstractions rather than engine-specific request, response, or server types, so that switching the underlying HTTP engine only touches the top-level adapter bootstrap and the offline docs plugin mount.

**Why this priority**: Currently, nearly every controller, several domain services, the global error filter, the pre-routing security perimeter, and the dynamic CLI route registrar import engine-specific request/response/instance types. Eliminating all engine-specific coupling across the application layer achieves true adapter portability.

**Independent Test**: Can be fully tested by static verification confirming zero engine-specific HTTP imports remain anywhere in `apps/speckit-rest/src/` outside the bootstrap factory and offline docs plugin registration, combined with running all automated REST and MCP test suites to verify identical HTTP status codes, JSON envelopes, pre-routing rejections before `404`, 93 dynamic CLI routes, and SSE event streams.

**Acceptance Scenarios**:

1. **Given** a controller needs the authenticated caller's identity (name, scope, optional session project), **When** handling a request, **Then** it receives the typed authentication context directly via a platform-agnostic parameter accessor rather than reading from a raw engine-specific request object.
2. **Given** a controller or domain service needs to return a dynamic HTTP status code based on outcome (such as `201` on creation vs `200` on idempotent existing registration, or `202` on asynchronous background job dispatch vs `200` on synchronous completion), **When** returning a result, **Then** it expresses the desired status through a platform-agnostic response abstraction rather than mutating an engine-specific reply object.
3. **Given** a client subscribes to the real-time job event stream endpoint, **When** a job replays buffered output, emits live log chunks, changes status, or finishes, **Then** the endpoint streams standard Server-Sent Events (`status`, `log`, `done`) cleanly using a platform-agnostic streaming contract without manually hijacking raw underlying engine sockets.
4. **Given** an unexpected or domain error is thrown during request handling, **When** the global error handler formats the response, **Then** it writes the canonical structured error envelope (`{ ok: false, error: { code, message, details? } }`) and accurate status code through platform-agnostic adapter abstractions.
5. **Given** an unauthenticated or cross-origin/bad-host request arrives for any path (including an unknown route) or an authenticated request calls any of the 93 dynamically mounted CLI command routes, **When** processed through the adapter-agnostic security perimeter and dynamic route executor, **Then** pre-routing `Host`/`Origin`/Bearer/session-route/rate-limit checks run before `404` and all 93 CLI routes execute with identical behavior and zero engine-specific imports.

---

### User Story 3 - Full Security, Telemetry & Behavioral Parity Across All Workspaces (Priority: P2)

As a Spec Kit Studio operator and developer, I want the rework of telemetry, controllers, security perimeter, and dynamic CLI routes to preserve 100% of existing API routes, HTTP status codes, Server-Sent Event framing, append-only telemetry record schema, and localhost security boundaries (aside from the explicitly approved `audit` → `telemetry` contract rename), so that clients (`speckit-web`, `speckit-mcp`, `speckit-acp`, `@speckit-studio/client`) observe zero unexpected regressions.

**Why this priority**: Refactoring the full HTTP application layer and telemetry pipeline touches every endpoint; proving complete end-to-end parity guarantees zero regressions for downstream consumers.

**Independent Test**: Can be fully tested by running the full workspace build, typecheck, automated REST/MCP/client test suites, and a live server smoke test verifying telemetry entries, dynamic status codes, SSE job streaming, dynamic CLI routes, and security rejections.

**Acceptance Scenarios**:

1. **Given** all controllers, services, telemetry hooks, security perimeter, dynamic CLI routes, global error handling, OpenAPI schema, and `@speckit-studio/client` types have been updated, **When** the full monorepo build, typecheck, and automated test suites run, **Then** every existing test suite passes with zero weakened, removed, or skipped behavioral assertions.
2. **Given** concurrent requests arrive on different routes (including overlapping async operations that attach different dynamic telemetry metadata), **When** both requests complete, **Then** each telemetry entry records exclusively its own request's metadata with zero cross-request leakage.

---

### Edge Cases

- What happens when two concurrent asynchronous requests attach telemetry metadata at the same time (e.g., an unsandboxed job and a sandboxed verify job running concurrently)? Request-scoped isolation MUST prevent metadata from one request from ever leaking into another request's telemetry entry.
- What happens when an endpoint throws an exception after attaching dynamic telemetry metadata (for example, a sandboxed job that fails closed with `422` or `503`)? The telemetry entry MUST still be written once with the error HTTP status code and any metadata attached prior to the failure.
- What happens when a request is denied by the pre-routing localhost perimeter (`403 bad_host`, `403 bad_origin`, `401 unauthorized`, `403 session_token_route`, `429 rate_limited`) or hits an unregistered route (`404 not_found`)? The telemetry log MUST still record exactly one entry per request—never zero entries and never duplicate entries when both pre-routing middleware/hooks and interceptors are active—and pre-routing checks MUST still execute before `404` on unknown routes.
- What happens when the server binds to ephemeral port `0` (`SPECKIT_REST_PORT=0`)? The adapter-agnostic localhost security perimeter MUST resolve the actual OS-assigned listening port dynamically so `Host` header validation accepts requests addressed to the assigned port.
- What happens when a client disconnects early from the real-time job event stream (SSE)? The server MUST unsubscribe from the job store and release heartbeat timers cleanly without memory leaks or unhandled stream errors.
- What happens when telemetry metadata attachment is invoked outside an active HTTP request context (e.g., in an isolated unit test calling a service method directly)? It MUST degrade safely as a no-op rather than throwing an error.
- What happens when an endpoint returns `204 No Content` (such as revoking a session token)? The response MUST remain empty with HTTP `204` while still writing the complete telemetry entry (including `sandboxed: true`).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every HTTP controller in `apps/speckit-rest` MUST be completely free of direct underlying HTTP-engine type imports and MUST NOT accept raw engine-specific request or response objects as handler parameters.
- **FR-002**: Domain services invoked by controllers or dynamic command routes (including SDD command/session services, verification service, command executor, and project/group services) MUST NOT accept raw engine-specific request or response objects as method parameters.
- **FR-003**: The telemetry subsystem MUST replace all `audit` naming cleanly across code, configuration (`SPECKIT_REST_TELEMETRY_LOG`, `config.telemetryLog`), `GET /v1/server` (`telemetryLog`), OpenAPI schema, `@speckit-studio/client`, documentation, and tests with zero legacy `audit` aliases, and MUST support both declarative per-route telemetry metadata and an adapter-agnostic, request-scoped context API for attaching dynamic metadata with strict concurrency isolation.
- **FR-004**: The telemetry subsystem MUST emit exactly one append-only JSONL telemetry entry (mode `0600`) for every HTTP request—covering normal controller responses, thrown errors, `204 No Content` responses, `404` unknown routes, and pre-routing perimeter rejections (`401`/`403`/`429`)—without recording bearer tokens, secrets, or request bodies, and preserving the exact telemetry record fields (`ts`, `tokenName`, `scope`, `method`, `url`, `status`, `durationMs`, and optional `project`, `group`, `action`, `command`, `sandboxed`, `sandboxMode`, `sandboxPolicy`).
- **FR-005**: Controllers requiring authenticated caller information MUST retrieve the typed authentication context via a platform-agnostic parameter accessor rather than reading from a raw request object.
- **FR-006**: Controllers and services returning outcome-dependent HTTP status codes (such as `200`/`201`/`202`) MUST express the status code via a platform-agnostic response mechanism rather than mutating an engine-specific response object.
- **FR-007**: The real-time job event stream endpoint (`/v1/jobs/:id/events`) MUST use a platform-agnostic Server-Sent Events streaming contract that preserves existing event types (`status`, `log`, `done`), replay of prior buffered logs, immediate completion for finished jobs, keepalive heartbeats, and clean resource cleanup on client disconnect.
- **FR-008**: The global exception handler, authorization decorators, pre-routing localhost security perimeter, and dynamic 93-command CLI route registrar/executor MUST interact with HTTP requests, responses, and routing solely through platform-agnostic abstractions, with zero direct imports of underlying HTTP-engine types (leaving only the top-level bootstrap factory and offline docs plugin registration platform-specific).
- **FR-009**: All existing REST endpoints, HTTP status codes, JSON response shapes (with `GET /v1/server`'s `auditLog` renamed to `telemetryLog`), error envelopes, security boundaries (including pre-routing checks before `404` and ephemeral port `0` `Host` validation), and automated test assertions across the monorepo MUST remain preserved, supplemented by dedicated tests verifying telemetry isolation under concurrency, error-path telemetry, and no-op safety outside HTTP request contexts.

### Key Entities

- **Request Telemetry Context**: Request-scoped, concurrency-isolated context carrying request start timestamp, optional authenticated actor context, and mutable per-request telemetry metadata (`group`, `action`, `command`, `sandboxed`, `sandboxMode`, `sandboxPolicy`) accessible from any service without passing HTTP request parameters.
- **Telemetry Metadata Specification**: Declarative metadata attached to route handlers specifying static telemetry attributes merged with any dynamic attributes added during execution.
- **HTTP Status Response Wrapper**: Platform-agnostic return value carrying a response payload alongside an explicit dynamic HTTP status code, interpreted centrally so controllers and services never touch raw response objects.
- **Authenticated Actor Accessor**: Platform-agnostic parameter accessor providing the verified caller identity (`name`, `scope`, optional `projectId`) directly to controller methods.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Zero source files in `apps/speckit-rest/src/` outside the top-level bootstrap factory (`bootstrap.ts`) and offline API docs plugin mount (`docs.service.ts`) import underlying HTTP-engine types or inject raw engine request/response parameters (`0` occurrences verified statically).
- **SC-002**: 100% of telemetry log entries (normal routes, dynamic sandboxed/unsandboxed jobs, group operations, session-token operations, error responses, and pre-routing security rejections) are written exactly once per request with complete schema fields and zero secret leakage, and zero legacy `auditLog` / `SPECKIT_REST_AUDIT_LOG` identifiers remain across `apps/speckit-rest`, `packages/client`, and docs.
- **SC-003**: Concurrent overlapping requests with distinct dynamic telemetry metadata produce 100% isolated telemetry records with zero cross-request metadata bleed in automated concurrency tests.
- **SC-004**: 100% of monorepo builds, typechecks, automated test suites (REST, MCP, client, and workspace packages), and live server smoke tests (including SSE job streaming, 93 dynamic CLI routes, pre-routing rejections, and dynamic status codes) pass with zero weakened or removed assertions.

## Assumptions

- **Approved breaking rename (`audit` → `telemetry`)**: Per explicit stakeholder decision, `SPECKIT_REST_AUDIT_LOG` → `SPECKIT_REST_TELEMETRY_LOG`, `config.auditLog` → `config.telemetryLog`, and `GET /v1/server` `auditLog` → `telemetryLog` are cleanly renamed across `apps/speckit-rest`, OpenAPI, `@speckit-studio/client`, docs, and tests with no legacy compatibility aliases.
- **Strict adapter isolation boundary**: Only two files in `apps/speckit-rest/src/` remain intentionally tied to the configured HTTP adapter platform:
  1. The application bootstrap factory (`bootstrap.ts`), which instantiates the chosen HTTP adapter.
  2. Offline API documentation plugin registration (`docs.service.ts`), which mounts the offline docs UI plugin at `/docs`.
  Every other file in `apps/speckit-rest/src/` (telemetry, controllers, domain services, auth decorators, global exception filter, localhost security perimeter, and dynamic CLI command routes) MUST be completely HTTP-adapter-agnostic.
- **Single-writer guarantee for telemetry entries**: Because pre-routing perimeter rejections (`401`/`403`/`429`) and unknown routes (`404`) complete without executing a controller handler, the telemetry pipeline must guarantee exactly-once logging across pre-routing rejections, `404`s, normal responses, and thrown errors.
