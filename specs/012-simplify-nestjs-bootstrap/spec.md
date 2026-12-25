# Feature Specification: Simplify Spec Kit REST Bootstrap & Entry Point to Idiomatic NestJS

**Feature Branch**: `012-simplify-nestjs-bootstrap`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "simplify speckit-rest main.ts and boostrap.ts cuz now I see a lot of custom fastify which is not really look good in nestjs way."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Minimal, Idiomatic NestJS Server Entry Point (Priority: P1)

As a maintainer reading or operating the Spec Kit REST server, I want the server entry point to follow the standard, minimal NestJS application bootstrap pattern—with no raw underlying HTTP engine casts, no duplicated adapter configuration, and no ad-hoc startup maintenance logic stuffed into the entry file—so that startup behavior is clear, concise, and follows standard NestJS lifecycle conventions.

**Why this priority**: The entry point is the first file any NestJS engineer reads. Keeping it concise and free of low-level HTTP-engine escape hatches directly resolves the user's concern and aligns the service with standard NestJS architecture.

**Independent Test**: Can be fully tested by building and launching the compiled server entry point and development entry point, verifying clean startup logging, bound loopback URL reporting, root-directory warnings, orphan sandbox sweep execution, and graceful shutdown via standard NestJS shutdown hooks.

**Acceptance Scenarios**:

1. **Given** a developer inspects the server entry point, **When** reviewing its startup flow, **Then** it creates the application via one shared factory, enables standard shutdown hooks, listens on the configured loopback host and port, and logs startup information without reaching into raw underlying HTTP-server internals.
2. **Given** startup housekeeping tasks exist (such as checking configured roots or sweeping orphaned sandbox containers on server boot), **When** the server starts, **Then** those tasks run through standard NestJS application lifecycle hooks rather than cluttering the entry point file.
3. **Given** the live server receives a termination signal (`SIGTERM` or `SIGINT`), **When** shutting down, **Then** NestJS lifecycle shutdown hooks close all resources cleanly without custom signal boilerplate.

---

### User Story 2 - Native NestJS Application Instance Returned by Programmatic Bootstrap (Priority: P1)

As a developer writing tests or embedding the Spec Kit REST server programmatically inside another workspace package, I want the programmatic bootstrap helper to return the standard NestJS application instance directly—eliminating the custom compatibility wrapper that manually binds and proxies low-level HTTP engine methods—so that callers interact with standard NestJS APIs (`inject`, `listen`, `getUrl`, `get`, `close`) natively.

**Why this priority**: The custom compatibility wrapper in `bootstrap.ts` is the primary source of non-idiomatic low-level HTTP engine plumbing (raw instance casts, manual method bindings, and duplicated adapter configuration). Removing it dramatically simplifies the codebase and ensures one canonical NestJS surface for both production and tests.

**Independent Test**: Can be fully tested by running all REST service and MCP server test suites after updating programmatic callers to use the standard NestJS application instance directly, confirming 100% of existing behavior assertions pass.

**Acceptance Scenarios**:

1. **Given** a caller invokes the programmatic bootstrap helper, **When** the application initializes, **Then** it returns a standard initialized NestJS application instance directly with no custom proxy facade object wrapping raw HTTP engine methods.
2. **Given** both the standalone server entry point and the programmatic bootstrap helper create the NestJS application, **When** configuring the HTTP adapter, **Then** both share a single adapter configuration helper with zero duplicated adapter options.
3. **Given** tests or embedded consumers need to dispatch in-memory requests, bind to an ephemeral port, read the bound server URL, access DI services, or shut down, **When** they use standard NestJS application methods directly, **Then** every operation works reliably across all REST and MCP integration suites with zero behavior regressions.

---

### User Story 3 - Preserved Security, Runtime Behavior & Test Fidelity (Priority: P2)

As a Spec Kit Studio operator and developer, I want simplifying the bootstrap and entry point to preserve 100% of existing localhost security guarantees, HTTP route behavior, dynamic CLI routes, offline API documentation, and test coverage, so that cleaning up the bootstrap layer introduces zero regressions.

**Why this priority**: Refactoring startup and bootstrap touches every test and live boot path; verifying end-to-end runtime parity guarantees the simplification is completely safe.

**Independent Test**: Can be fully tested by executing the full monorepo build, typecheck, automated test suites, and a live server smoke test verifying `/healthz`, `/docs/`, bearer authentication, rate limiting, validation errors, and clean shutdown.

**Acceptance Scenarios**:

1. **Given** the simplified entry point and bootstrap factory are in place, **When** the full monorepo build, typecheck, and test suites run, **Then** every existing REST, MCP, and workspace test suite passes with zero weakened or skipped behavioral assertions.
2. **Given** an integration test needs to verify deny-by-default session-token behavior against an unlisted future route, **When** executed against the standard NestJS application, **Then** the test still proves the exact same security guarantee without relying on raw proxy methods on a custom facade.

---

### Edge Cases

- What happens when `close()` is called more than once on a NestJS application instance during test teardown (`afterEach` + explicit `close()`)? Teardown MUST remain safe and idempotent without throwing double-close errors.
- What happens when the server binds to ephemeral port `0` (`SPECKIT_REST_PORT=0`)? Both the logged startup URL and programmatic URL lookup (`getUrl()`) MUST report the actual OS-assigned loopback port, and the localhost `Host` header allow-list MUST accept that assigned port.
- What happens when `bootstrap` runs in test environments vs. standalone server boot? Startup-only side effects (such as sweeping orphaned Docker sandbox containers or checking the host `specify` CLI version) MUST remain opt-in for standalone server boot so deterministic tests do not touch host Docker daemons or external binaries.
- What happens when `bootstrap` starts with an invalid environment configuration or unsupported `specify` version? The entry point MUST exit cleanly with a non-zero exit code and a clear single-line error message on stderr.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The programmatic bootstrap module MUST return the standard NestJS application instance directly rather than a custom compatibility wrapper object that proxies raw underlying HTTP-server methods.
- **FR-002**: Adapter configuration (body size limit, trailing slash behavior, logger configuration) MUST be defined in a single shared helper used by both the server entry point and the programmatic bootstrap helper, with zero duplicated adapter setup.
- **FR-003**: The server entry point MUST avoid direct raw HTTP-engine instance casts or manual socket-address extraction, using standard NestJS application APIs (`listen`, `getUrl`, `enableShutdownHooks`, `get`) instead.
- **FR-004**: Standalone startup housekeeping tasks (warning on missing configured project roots and non-blocking orphan sandbox container cleanup) MUST be encapsulated in standard NestJS application lifecycle hooks (`OnApplicationBootstrap`) gated cleanly by module boot options rather than written inline in the entry point.
- **FR-005**: All programmatic callers across the monorepo (REST test suites and MCP integration tests) MUST be updated to use the standard NestJS application API directly without weakening, removing, or skipping any behavioral test assertions.
- **FR-006**: The simplified bootstrap and entry point MUST preserve 100% of existing HTTP `/v1/*` endpoints, localhost security perimeter checks (`Host`, `Origin`, bearer auth, session-token route confinement, rate limiting), offline Scalar `/docs/`, and graceful shutdown behavior.
- **FR-007**: Documentation referencing the bootstrap module or embedded usage MUST be updated to reflect the standard NestJS application return type and idiomatic usage.

### Key Entities

- **Application Factory (`createApp` / `buildApp`)**: Single canonical NestJS bootstrap factory that configures the HTTP adapter, creates the NestJS application from `AppModule.forRoot(...)`, initializes lifecycle hooks, and returns the standard NestJS application instance.
- **Server Boot Lifecycle Provider**: NestJS provider implementing `OnApplicationBootstrap` to perform standalone startup checks (missing root warnings and non-blocking orphan sandbox cleanup) when standalone boot hooks are enabled.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Zero custom proxy facade wrappers (`server`, `log`, `inject`, `listen`, `get`, `route` manual bindings) and zero raw underlying HTTP-engine casts remain in `main.ts` or `bootstrap.ts`.
- **SC-002**: `main.ts` is concise and idiomatic (under ~40 lines) with a single shared adapter/app creation path shared with `bootstrap.ts`.
- **SC-003**: 100% of monorepo build, typecheck, and automated test suites (REST service, MCP server, and all workspace packages) pass with zero weakened or removed behavioral assertions.
- **SC-004**: Live server smoke testing confirms `/healthz`, `/docs/`, auth (`401`), host check (`403`), `/v1/server`, `/v1/commands` (93 routes), ephemeral port `0` resolution, and clean `SIGTERM` shutdown all work identically.

## Assumptions

- **Underlying HTTP adapter remains Fastify 5 (`@nestjs/platform-fastify`)**: The goal is to eliminate non-idiomatic custom Fastify wrapper plumbing and raw casts in `main.ts` and `bootstrap.ts`—using `NestFastifyApplication`'s native NestJS methods (`inject`, `listen`, `getUrl`, `get`, `close`) instead—not to switch HTTP adapters away from Fastify (which also powers `@scalar/fastify-api-reference` and the 93 dynamic routes).
- **Minimal, clean breaking change for internal workspace callers**: Only our own test suites in `apps/speckit-rest/test/` and `apps/speckit-mcp/test/` call `buildApp()`. Updating those callers to use standard `NestFastifyApplication` directly is cleaner than keeping a legacy proxy object alive indefinitely.
- **`buildApp` name can remain exported**: Keeping `buildApp` (returning `Promise<NestFastifyApplication>`, with `export type App = NestFastifyApplication`) preserves concise naming for tests and embedded consumers while removing the entire custom proxy wrapper.
