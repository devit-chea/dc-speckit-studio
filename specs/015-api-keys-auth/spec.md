# Feature Specification: Simple API-Keys Authentication for Spec Kit REST

**Feature Branch**: `015-api-keys-auth`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "rework on authentication again by remove session,static bearer toke things so on. just introduce new authentication call api-keys, keep in simple no such scope needed."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Simple, Unscoped API-Key Authentication (Priority: P1)

As an operator or developer deploying Spec Kit REST locally or in the cloud, I want all protected API endpoints to authenticate callers using simple API keys—with no token scopes, no session-token isolation rules, and no split between static and session bearer credentials—so that authentication is easy to understand, configure, and audit.

**Why this priority**: Replacing the multi-mechanism bearer/scoped/session authentication model with a single, flat API-key model is the core simplification requested. Every valid API key represents an authenticated caller with uniform access to the server's capabilities.

**Independent Test**: Can be fully tested by starting the service with an API key, verifying that protected routes (static endpoints, dynamically mounted CLI endpoints, and unknown paths) reject missing, malformed, or invalid keys with `401 unauthorized`, while requests presenting a valid API key succeed uniformly across read, write, and management endpoints without scope denials, and designated public routes (`GET /healthz` and `GET /docs*`) remain accessible without a key.

**Acceptance Scenarios**:

1. **Given** an unauthenticated caller requests any protected endpoint (including newly added endpoints, dynamically mounted CLI endpoints, or unregistered `/v1/*` paths), **When** the request passes browser origin validation, **Then** the server rejects it with `401 unauthorized`, the canonical structured error envelope, and an authentication challenge header—before returning `404` or body-parsing errors.
2. **Given** a caller presents a valid API key via `Authorization: Bearer <api-key>`, **When** calling any protected endpoint (read, write, administrative, or CLI execution), **Then** the server verifies the key in constant time against its stored cryptographic hash, attaches the authenticated key identity (`keyId`, `name`) to the request, and allows the request without any per-key scope check.
3. **Given** an unauthenticated caller requests a designated public endpoint (`GET /healthz` or `GET /docs*`), **When** the request passes browser origin validation, **Then** the request succeeds without requiring an API key; non-`GET` requests to those paths still require a valid API key.
4. **Given** a caller presents an empty, malformed, non-Bearer, or unrecognized API key, **When** calling any protected endpoint, **Then** the server rejects it with `401 unauthorized` without leaking raw key values or revealing whether the key ID or secret failed.

---

### User Story 2 - Config & File-Based API Key Provisioning (Priority: P1)

As a Spec Kit REST operator, I want API keys to be provisioned strictly through simple environment variables or an owner-only local key file—with no HTTP key-management CRUD endpoints and no scope definitions—so that local startup works automatically out of the box and cloud/container deployments configure one or more API keys declaratively.

**Why this priority**: Operators need a clear, minimal way to provision one or multiple API keys in both local and cloud environments before legacy token configuration and session-token endpoints are removed.

**Independent Test**: Can be fully tested by starting a fresh server instance with no env keys (confirming an initial API key is auto-generated into a `0600` file), starting a server with single or multiple environment-configured API keys, confirming removed keys no longer authenticate after restart, and confirming raw key secrets never appear in server info, error responses, or telemetry logs.

**Acceptance Scenarios**:

1. **Given** a fresh server starts with no API keys configured in the environment, **When** startup completes, **Then** an initial API key is auto-generated and saved to an owner-only (`0600` file / `0700` directory) key file so local operators and clients can authenticate immediately without manual setup.
2. **Given** an operator supplies one or more API keys via environment configuration or a local key file (for local or cloud/container deployments), **When** the server starts, **Then** every configured API key authenticates requests immediately without requiring HTTP key-management endpoints or local state directories.
3. **Given** an operator removes or rotates a key in configuration and restarts the server, **When** a caller presents the old API key on any subsequent request, **Then** the server rejects it with `401 unauthorized`.
4. **Given** an operator inspects server info, error responses, or telemetry logs, **When** reviewing any output, **Then** only non-sensitive key identity metadata (`keyId`, `name`) is visible and zero raw API key secrets ever appear.

---

### User Story 3 - Removal of Legacy Token/Session/Scope Concepts & Client Alignment (Priority: P2)

As a maintainer of the Spec Kit Studio monorepo, I want all superseded static bearer token, scoped token file, and project-scoped session-token code, endpoints, configuration options, and scope-based permission checks completely removed—and all Studio clients aligned to the new API-key model—so that there is zero dead auth code, zero confusing legacy flags, and one consistent authentication mechanism everywhere.

**Why this priority**: Removing obsolete session tokens, scoped-token files, and scope policies eliminates complexity and maintenance burden while ensuring the entire Studio ecosystem speaks the same simplified API-key contract.

**Independent Test**: Can be fully tested by verifying that legacy session-token endpoints (`/v1/session-tokens`) and scoped-token configuration are removed, server-wide safety switches (`--readonly`, `--allow-trust`, destructive confirmation gates) still work independently of authentication, rate limiting and single-entry secret-free telemetry record API key identity cleanly, and all automated test suites across the service and clients pass.

**Acceptance Scenarios**:

1. **Given** legacy static bearer, scoped tokens file, and session-token endpoints have been removed, **When** an authenticated caller calls `/v1/session-tokens`, **Then** the route no longer exists (`404 not_found`), and no scope-denial (`insufficient_scope` / `session_token_route`) paths remain in the service.
2. **Given** the server is started with operational safety mode `--readonly`, **When** a caller with a valid API key attempts a mutating operation, **Then** the server still blocks the mutation with `403 read_only_mode` (server-wide operational switches remain intact even without per-key scopes).
3. **Given** a caller with a valid API key exceeds the configured per-minute request limit, **When** the next request arrives, **Then** the server responds with `429 rate_limited` and a `Retry-After` header keyed on the authenticated API key identity, and telemetry writes exactly one JSONL entry with key identity, status, and duration and zero raw secret content.
4. **Given** Studio clients (SDK, web dashboard, MCP server, and agent gateway) connect to Spec Kit REST, **When** configured with an API key, **Then** all existing workflows authenticate and operate end-to-end without referencing removed session-token endpoints or token scopes.

---

### Edge Cases

- What happens when two API keys share a prefix or differ in length? Constant-time cryptographic hash comparison MUST verify keys without timing-attack short-circuits, doing consistent work even for unknown key identifiers.
- What happens when a request carries a malformed key format, an empty key header, or an unrecognized auth scheme? The server MUST fail closed with `401 unauthorized` and a uniform error envelope that does not disclose whether format parsing or key lookup failed.
- What happens when an unauthenticated request sends malformed JSON or an oversized payload (`> 2 MiB`) to a protected `POST` route, or requests an unregistered `/v1/*` path? Authentication (`401 unauthorized`) MUST reject the request before returning `400`, `413`, or `404`.
- What happens when concurrent requests arrive with different API keys in flight simultaneously? Per-request key identity, rate-limit accounting, and telemetry metadata MUST remain strictly isolated with zero cross-request leakage.
- What happens when the server runs in a cloud/container environment on `0.0.0.0` behind a reverse proxy or custom domain? API-key authentication and browser `Origin` protection MUST work identically without localhost-only restrictions.
- What happens when a key file is auto-created on disk vs. already exists with overly permissive permissions? Auto-created key files MUST use owner-only (`0600` file / `0700` directory) permissions and warn if group/other permissions are detected.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The REST service MUST replace all legacy authentication mechanisms (static primary bearer token, scoped tokens JSON file, and 24-hour project-scoped session tokens) with a single, unified **API-Keys** authentication mechanism operating in fail-closed (authenticated-by-default) mode across all static routes, all 93 dynamically mounted CLI routes, and pre-guard error/404 paths.
- **FR-002**: API-Key authentication MUST be **unscoped**: every valid API key grants uniform authenticated access to the service with no per-key scopes (`read`/`write`/`admin`/`session`), no per-key project confinement, and no scope-hierarchy authorization checks.
- **FR-003**: Server-wide operational safety switches (`--readonly` returning `403 read_only_mode`, `--allow-trust` returning `403 trust_disabled`, confirmation gates returning `428 confirmation_required`, and browser `Origin`/CORS protection returning `403 bad_origin`) MUST remain enforced independently of API-key authentication.
- **FR-004**: API keys MUST be accepted exclusively via the `Authorization: Bearer <api-key>` header (case-insensitive `Bearer` scheme), validated in constant time against cryptographic hashes (never storing or logging raw secrets), and return HTTP `401` with `WWW-Authenticate: Bearer realm="speckit-rest"` and the canonical structured error envelope `{ ok: false, error: { code: "unauthorized", message: "Missing or invalid API key" } }` on any authentication failure.
- **FR-005**: API keys MUST be provisioned strictly via configuration or local key file with **no HTTP key-management CRUD endpoints**:
  - Support environment-variable configuration for one or more API keys (cloud/container friendly, no local disk required),
  - Support a local owner-only (`0600` file / `0700` directory) API key file, auto-generating an initial API key on fresh startup when no environment keys are provided and warning if file permissions are overly permissive, and
  - Require no scope definitions on configured keys.
- **FR-006**: Designated public endpoints (`GET /healthz` and `GET /docs*`) MUST remain accessible without an API key, while all non-`GET` methods on those paths and every other route MUST fail closed with `401 unauthorized`.
- **FR-007**: Legacy authentication artifacts MUST be completely removed from the REST service:
  - Project-scoped session-token store, provider, route guard, isolation policy, and `/v1/session-tokens` endpoints,
  - Static primary/scoped bearer token providers and scoped-tokens JSON file loading, and
  - Scope-based authorization checks and scope fields (`scope`, `projectId` on caller identity, `insufficient_scope`, `session_token_route`).
- **FR-008**: Per-key rate limiting (`429 rate_limited` + `Retry-After`) MUST be keyed on the authenticated API key identity, and append-only JSONL telemetry logging MUST emit exactly one entry per request recording API key identity (`keyId`/`keyName` or anonymous metadata), HTTP method, URL, status code, and duration with zero raw key secrets.
- **FR-009**: Client packages and apps in the workspace (`@speckit-studio/client`, `apps/speckit-mcp`, `apps/speckit-web`, `apps/speckit-acp`) MUST be updated to authenticate using the new API-key model and remove references to deleted session-token endpoints and token scopes.
- **FR-010**: All API-key authentication, provisioning/lifecycle, fail-closed protection, rate-limiting, telemetry, and client integration flows MUST be verified by deterministic automated unit and HTTP integration tests.

### Key Entities

- **API Key Record**: A configured authentication credential loaded at startup carrying an opaque unique `id`, a human-readable `name`, and a cryptographic hash of the key secret (raw secret is never stored in memory beyond startup hashing or logged).
- **Authenticated Caller**: The simplified verified principal attached to every authenticated request, carrying only `keyId` and `name` (with no `scope` or `projectId`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of protected endpoints (static routes, all 93 dynamically mounted CLI routes, pre-guard body-parse errors, and unregistered `/v1/*` paths) authenticate callers through one single API-keys mechanism and reject unauthenticated requests with `401 unauthorized`, while `GET /healthz` and `GET /docs*` remain publicly accessible.
- **SC-002**: Zero legacy authentication concepts—session tokens, static/scoped bearer token providers, scoped token files, or per-token scope checks—remain anywhere in the REST service API surface or runtime code.
- **SC-003**: A new user can start the server locally (zero manual config) or in a cloud container (single env var) and complete an authenticated API call in under 1 minute with no scope configuration required.
- **SC-004**: 100% of permitted and denied requests produce exactly one telemetry record with accurate key identity (or anonymous) and zero raw API key leakage across logs, errors, and API responses.
- **SC-005**: 100% of workspace typechecks, builds, and deterministic automated test suites (REST service, client SDK, MCP server, web dashboard, and agent gateway) pass cleanly after migrating to API keys.

## Assumptions

- **Breaking auth rework is intentional**: Removing session tokens, static/scoped bearer tokens, and token scopes is an explicit user-requested breaking simplification across `speckit-rest` and its first-party Studio clients.
- **Cloud-ready networking preserved**: The recent removal of localhost-only `Host` restrictions and non-loopback bind refusals in `speckit-rest` remains in place so the API-keys server deploys seamlessly both locally and in the cloud.
- **Operational safety switches remain**: Removing per-key scopes does not remove server-wide operational protections (`SPECKIT_REST_READONLY`, `SPECKIT_REST_ALLOW_TRUST`, destructive confirmation gates, path/symlink confinement, subprocess environment scrubbing, or browser `Origin` validation).
- **Constitution v2.0.0 alignment**: Spec Kit Studio's constitution (`v2.0.0`, Principle II) supports cloud-deployable `speckit-rest` and flat unscoped API-key authentication while preserving constant-time SHA-256 verification, `0600` key files, `Origin` CSRF validation, path confinement, env scrubbing, and zero secret logging.
