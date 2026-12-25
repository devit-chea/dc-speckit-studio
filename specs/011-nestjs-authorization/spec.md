# Feature Specification: Policy-Based Authorization Rework for Spec Kit REST

**Feature Branch**: `011-nestjs-authorization`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "rework and rewrite clean code of authorization in speckit-rest with official nestjs authorization package. https://docs.nestjs.com/security/authorization"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Deny-by-Default Policy-Driven Route Authorization (Priority: P1)

As a maintainer and security reviewer of the Spec Kit REST service, I want every HTTP endpoint to be protected by explicit, deny-by-default authorization policies powered by the official NestJS authorization system—replacing scattered ad-hoc scope checks, custom metadata guards, and duplicated inline permission conditionals—so that permissions are defined in one clean, auditable place and no endpoint can ever be left unintentionally unprotected.

**Why this priority**: Centralizing authorization into explicit deny-by-default policy rules is the core architectural improvement requested. It eliminates duplicated permission checks, prevents accidental exposure of newly added routes, and makes security review straightforward.

**Independent Test**: Can be fully tested by exercising public routes, read-only routes, write routes, danger routes, and an intentionally undecorated test route against the authorization layer, verifying that explicit policies permit authorized callers, deny unauthorized callers with the right structured errors, and reject undecorated routes by default.

**Acceptance Scenarios**:

1. **Given** a caller authenticates with a `read`-scoped token, **When** they call a read-only endpoint, **Then** the policy permits the request (`200`), and **When** they call any write or danger endpoint, **Then** the policy denies the request with `403` and error code `insufficient_scope`.
2. **Given** a caller authenticates with a `write`-scoped token, **When** they call a write endpoint, **Then** the policy permits the request, and **When** they call a danger-risk operation, **Then** the policy denies the request with `403` and error code `insufficient_scope`.
3. **Given** the server is started in read-only mode, **When** even an `admin`-scoped token calls any mutating endpoint, **Then** the policy denies the request with `403` and error code `read_only_mode`, while read-only operations and explicit dry-run feature preview remain allowed.
4. **Given** a route handler omits an explicit authorization policy declaration, **When** any caller invokes that route, **Then** the authorization layer denies access by default rather than allowing it through.
5. **Given** an unauthenticated caller requests a designated public endpoint (health check or offline API documentation), **When** the request passes localhost host/origin checks, **Then** the public access policy allows it without requiring a bearer token, while every protected API endpoint still requires authentication (`401 unauthorized`).

---

### User Story 2 - Unified Session-Token Project Isolation & Resource-Level Policies (Priority: P1)

As a Studio operator running sandboxed coding-agent sessions with project-scoped session tokens, I want session-token route restrictions, project boundary confinement, and per-resource visibility rules (projects, jobs, project settings, and session token management) to be expressed and enforced through the same centralized policy layer, so that sandboxed agents can never escape their bound project or escalate privileges.

**Why this priority**: Session-token isolation is a non-negotiable security boundary in Spec Kit Studio. Reworking authorization must express these rules cleanly inside domain policies without introducing any privilege escalation or route-bypass regression.

**Independent Test**: Can be fully tested by issuing a project-scoped session token and invoking allowed same-project routes, cross-project routes, disallowed management routes (settings mutation, token issuance/revocation, project registration/unregistration, groups, folders, MCP), and another project's jobs, verifying every boundary is enforced identically to the existing security contract.

**Acceptance Scenarios**:

1. **Given** a caller presents a valid session token bound to project `proj-a`, **When** they call allowed endpoints for `proj-a` (SDD operations, verification, workspaces, project status, and `proj-a` jobs), **Then** the policy permits the request.
2. **Given** a caller presents a session token bound to `proj-a`, **When** they call any endpoint targeting another project `proj-b` or any restricted management route (changing project settings, issuing or revoking session tokens, registering or unregistering projects, managing groups, browsing folders, or calling the MCP bridge), **Then** the policy denies the request with `403 forbidden` including `{ reason: "session_token_route" }`.
3. **Given** a caller presents a session token bound to `proj-a`, **When** they list projects or jobs, **Then** only `proj-a` and jobs belonging to `proj-a` are returned, and **When** they inspect, cancel, or stream a job belonging to `proj-b`, **Then** access is denied (`404 not_found` without revealing cross-project job details).

---

### User Story 3 - Consistent Service-Level Authorization Across Dynamic CLI Routes & Conditional Operations (Priority: P2)

As a maintainer of the dynamically mounted `specify` CLI routes and conditional endpoints (such as dry-run vs. write feature creation), I want service-level authorization checks to invoke the same centralized authorization policies rather than re-implementing manual scope or read-only checks inline, so that statically declared controller routes and dynamically registered CLI routes share one single source of truth for authorization decisions.

**Why this priority**: The REST service mounts 93 dynamic `specify` CLI routes and includes endpoints whose write requirement depends on request parameters (e.g., `dry_run`). Unifying controller-level and service-level checks prevents policy drift between static and dynamic routes.

**Independent Test**: Can be fully tested by invoking dynamic CLI routes across `read`, `write`, and `danger` risk levels (plus read-only mode and session tokens) and conditional endpoints (`dry_run: true` vs. `dry_run: false`) and verifying every decision matches the centralized policies.

**Acceptance Scenarios**:

1. **Given** a dynamically mounted `specify` CLI route with risk `read`, `write`, or `danger`, **When** called by `read`, `write`, `session`, or `admin` tokens or in read-only mode, **Then** authorization is evaluated through the centralized policy engine and returns identical status codes and error codes to static routes.
2. **Given** a feature creation request with `dry_run: true`, **When** called by a `read`-scoped token or while the server is in read-only mode, **Then** the policy permits it; **When** called with `dry_run: false` (or omitted), **Then** the policy enforces `write` scope and read-only mode rejection.
3. **Given** any existing REST or MCP client calls any `/v1/*` endpoint, **When** authorization succeeds or fails, **Then** 100% of HTTP status codes, JSON response shapes, structured error envelopes, and audit log fields remain backward-compatible with zero regressions.

---

### Edge Cases

- What happens when an authenticated caller requests an unknown `/v1/*` route? Localhost perimeter checks (`Host`, `Origin`), bearer token authentication (`401`), session-token route confinement (`403`), and rate limiting (`429`) MUST still run before reporting `404 Route not found` so unauthorized callers cannot enumerate routes.
- What happens when a session token targets a URL-encoded project identifier (such as `%2e%2e` or `%2f` traversal)? Decoding failure or mismatch against the token's bound project MUST fail closed with `403 forbidden` (`reason: "session_token_route"`).
- What happens when a session token has expired or been revoked? Authentication MUST reject it with `401 unauthorized` before any authorization policy is evaluated.
- What happens when a policy denies access due to multiple simultaneous reasons (for example, a session token calling `PATCH /v1/projects/:id/settings` while the server is also in read-only mode)? Denial MUST remain deterministic with the most specific security boundary (`session_token_route` before `insufficient_scope` before `read_only_mode`), matching existing client and test expectations.
- What happens when an authorization policy is invoked programmatically in a unit test? Every policy class MUST be cleanly instantiable and unit-testable in isolation without starting an HTTP server.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The REST service MUST adopt the official NestJS policy-based authorization package (`@nestjs/authorization`) as its single authorization engine, replacing custom ad-hoc scope decorators and manual scope guards.
- **FR-002**: Authorization MUST operate in **deny-by-default** mode: every HTTP route handler MUST explicitly declare its authorization policy (either public access for designated public endpoints or an explicit policy check), and any unconfigured route MUST be denied automatically.
- **FR-003**: Authentication (identifying the caller from primary, scoped, or session bearer tokens and attaching caller context to the request) MUST remain cleanly separated from authorization (evaluating whether the authenticated caller may perform a requested action on a resource).
- **FR-004**: Authorization rules MUST be organized into clean, cohesive, domain-focused policy classes covering:
  - Operation risk / token scope levels (`read`, `write`, `danger`),
  - Server read-only mode enforcement,
  - Session-token isolation (allowed routes, disallowed management endpoints, and bound-project confinement), and
  - Resource-level visibility and mutation rules (projects, project settings, session tokens, groups, folders, jobs, SDD operations, verification, workspaces, and MCP).
- **FR-005**: The authorization layer MUST support both declarative route-level enforcement (on statically declared endpoints) and imperative service-level enforcement (for the 93 dynamically mounted `specify` CLI routes, conditional dry-run endpoints, and resource ownership/visibility filtering) backed by the exact same policy classes.
- **FR-006**: Every authorization denial MUST preserve the canonical structured error envelope (`{ ok: false, error: { code, message, details? } }`) and exact HTTP status codes and error codes:
  - `401 unauthorized` (with `WWW-Authenticate: Bearer realm="speckit-rest"`) for missing, invalid, expired, or revoked tokens,
  - `403 bad_host` and `403 bad_origin` for localhost perimeter violations,
  - `403 forbidden` with `{ reason: "session_token_route" }` for session-token route or cross-project violations,
  - `403 insufficient_scope` when the caller's token scope is below the required risk tier, and
  - `403 read_only_mode` when a mutating operation is invoked while read-only mode is enabled.
- **FR-007**: Localhost defense-in-depth ordering MUST remain intact: `Host` validation, `Origin`/CORS validation, public-endpoint exemption, constant-time bearer token verification, session-token route confinement, and rate limiting MUST execute before routing so unauthenticated or cross-project callers cannot probe unknown routes.
- **FR-008**: Legacy custom authorization boilerplate superseded by the official authorization package MUST be removed completely so there is only one authorization mechanism in the codebase with no duplicated or dead guard/decorator code.
- **FR-009**: All authorization policies MUST be covered by dedicated deterministic unit tests verifying every actor scope (`read`, `write`, `admin`, `session`, unauthenticated) and server mode (`read-write`, `read-only`), in addition to full HTTP integration verification.
- **FR-010**: Audit logging MUST continue recording caller token name, scope, HTTP method, URL, status, and duration for both permitted and denied requests without ever logging raw bearer token secrets.

### Key Entities

- **Authorization Subject (Actor)**: The authenticated caller identity attached to a request (`name`, `scope` in `{ read, write, admin, session }`, and optional bound `projectId` for session tokens), or `null` for unauthenticated requests to public endpoints.
- **Authorization Policy**: A dedicated domain rule set answering whether a given subject may perform a specific action (optionally against a target resource or request context), returning either an allow decision or a typed denial reason.
- **Operation Risk Tier**: Classification of an action's privilege requirement (`read`, `write`, or `danger`) mapped against subject scope and server read-only mode.
- **Protected Resource Context**: Target resource attributes evaluated by resource-level policies (such as target `projectId`, job ownership `project`, or conditional `dryRun` flag).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of HTTP endpoints in the REST service (both statically declared controller routes and all 93 dynamically mounted CLI routes) enforce authorization through the official policy-based authorization layer with zero legacy custom scope-guard boilerplate remaining.
- **SC-002**: Any route lacking an explicit authorization declaration is rejected by default (100% deny-by-default coverage, verified by automated test).
- **SC-003**: 100% of existing automated test suites across the REST service and MCP server pass with zero weakened, skipped, or deleted assertions, confirming full HTTP wire, status code, error envelope, and security perimeter parity.
- **SC-004**: Dedicated policy unit tests verify 100% of actor-by-action combinations (including `read`, `write`, `admin`, same-project `session`, cross-project `session`, unauthenticated, and `read-only` server mode) in isolation without requiring an HTTP server.
- **SC-005**: Audit logs continue capturing every permitted and denied request with zero raw secret leakage.

## Assumptions

- **Authentication stays in place**: The user specifically requested reworking **authorization** using the official NestJS authorization package (`@nestjs/authorization`). Existing localhost perimeter checks (`Host`, `Origin`), constant-time SHA-256 bearer token verification (primary token, scoped tokens JSON file, and in-memory 24h `SessionTokenStore`), and `@nestjs/throttler` rate limiting remain intact and feed the authenticated subject directly into the authorization layer.
- **Zero breaking wire changes**: All external callers (`apps/speckit-web`, `apps/speckit-mcp`, `apps/speckit-acp`, and direct API users) rely on the existing HTTP status codes (`401`, `403`, `404`, `429`) and structured error codes (`insufficient_scope`, `read_only_mode`, `forbidden` with `reason: "session_token_route"`). Policy denials will preserve these exact wire shapes.
- **Compatibility with NestJS v12 + Fastify 5 + Native ESM**: `@nestjs/authorization` (`1.0.0`, native ESM `"type": "module"`, `@nestjs/core: ^12.0.0`) integrates cleanly with our existing NestJS v12.6.3 + Fastify 5 stack. Exact integration details (such as subject extraction from Fastify requests and custom error code mapping) will be verified against the installed package during `/speckit-plan`.
