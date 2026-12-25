# Feature Specification: Extract Specify CLI Wrapper Package

**Feature Branch**: `010-specify-cli-package`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "let introduce new package in packages folder of our monorepo for extract every of specify cli wrapper from speckit-rest to its have package."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Reusable Specify CLI Wrapper Package (Priority: P1)

As a maintainer or workspace consumer inside the monorepo, I want all `specify` CLI wrapping capabilities—command catalog, argument validation and building, safe subprocess execution, output parsing, version compatibility verification, workflow invocation helpers, and the stdio MCP bridge—to live in a dedicated standalone workspace package under `packages/`, so that any application or tool in the monorepo can invoke `specify` safely without depending on the HTTP REST server.

**Why this priority**: Decoupling the `specify` CLI wrapper from the REST API is the core goal of this feature. Without a standalone, self-contained wrapper package, no other service or script can reuse `specify` CLI execution, validation, or parsing cleanly.

**Independent Test**: Can be fully tested by importing the new package directly in an isolated test suite (with no HTTP server running), running argument validation, version checks, command execution against a local fake CLI fixture, output parsing, and stdio MCP JSON-RPC forwarding, and verifying every capability succeeds deterministically.

**Acceptance Scenarios**:

1. **Given** a caller imports the new workspace package without loading the REST server, **When** the caller validates parameters and builds arguments for any registered `specify` command, **Then** valid parameters produce exact discrete argument arrays while unknown parameters, path escapes, or disallowed trust flags are rejected with structured errors.
2. **Given** a caller executes a `specify` command through the package against a local fake CLI binary, **When** the command exits normally, fails, times out, or is cancelled, **Then** the package returns a structured execution envelope containing exit status, parsed output, duration, and bounded stream logs, while terminating any timed-out or cancelled child process cleanly.
3. **Given** a caller checks CLI compatibility through the package, **When** the configured `specify` binary reports a version meeting or falling below the minimum required version, **Then** the package resolves with the detected version when compatible and rejects with an actionable error when missing, invalid, or unsupported.
4. **Given** a caller invokes text-only `specify` commands or connects to `specify mcp`, **When** raw table/key-value text output or JSON-RPC 2.0 requests are processed, **Then** the package parses structured data cleanly and forwards JSON-RPC messages over stdio with bounded timeouts and clean process shutdown.

---

### User Story 2 - Seamless REST Server Consumption with Zero API Regression (Priority: P1)

As a user of Spec Kit Studio (web dashboard, MCP server, ACP agent runtime, or direct API clients), I want the REST service to delegate all `specify` CLI wrapping responsibilities to the new shared package while preserving 100% of existing HTTP endpoints, response envelopes, status codes, error codes, security controls, and programmatic exports, so that no downstream client or operator experiences any breaking change.

**Why this priority**: The REST service is the primary production consumer of the `specify` CLI wrapper today. Extracting the package is only complete and safe when the REST service removes its duplicated wrapper code and passes every existing integration and contract test without weakening any assertion.

**Independent Test**: Can be fully tested by running the full REST service and MCP server test suites after switching the REST service to consume the extracted package, verifying every command route, SDD dispatch, group initialization, MCP bridge endpoint, and error envelope behaves identically to before extraction.

**Acceptance Scenarios**:

1. **Given** the REST service delegates command catalog, argument building, subprocess execution, output parsing, version checking, workflow generation, and MCP bridging to the new package, **When** existing REST and MCP integration suites run, **Then** 100% of existing tests pass with zero weakened or removed assertions.
2. **Given** an external or workspace caller imports previously exported CLI helper symbols from the REST package's public entry point, **When** those exports are accessed, **Then** they remain available as backward-compatible re-exports from the new package so existing callers do not break.
3. **Given** a `specify` command is executed through the REST service, **When** the child process starts, **Then** internal REST service secrets and configuration environment variables are scrubbed from the child environment and shell interpolation is never used.

---

### User Story 3 - Self-Contained CLI Drift Detection and Package Verification (Priority: P2)

As a maintainer upgrading the upstream Spec Kit `specify` CLI, I want the CLI command tree snapshot, snapshot-dumping utility, validation tests, and CLI drift verification suite to live with the new wrapper package, so that I can detect upstream CLI additions, removals, or option changes directly inside the wrapper package before updating any consuming application.

**Why this priority**: The CLI command catalog and drift tooling are owned by the wrapper domain, not the REST HTTP layer. Co-locating the snapshot and drift tests with the wrapper keeps ownership clear and prevents drift between the catalog and the upstream CLI.

**Independent Test**: Can be fully tested by running the new package's test suite and snapshot-dump command independently of the REST service and confirming that argument validation tests and CLI drift checks pass against the bundled command-tree snapshot.

**Acceptance Scenarios**:

1. **Given** the new package owns the command catalog, CLI tree snapshot, and dump utility, **When** a maintainer runs the package's test suite, **Then** both argument-validation tests and CLI drift tests execute and pass without requiring the REST service to be built or started.
2. **Given** an undocumented or removed `specify` command exists in the CLI tree snapshot relative to the registered command catalog, **When** the drift check runs, **Then** it fails clearly identifying the mismatched command or option.
3. **Given** a maintainer wants to refresh the CLI snapshot against a locally installed `specify` CLI, **When** they run the snapshot-dump command from the workspace root or package, **Then** the snapshot inside the new package is updated cleanly.

---

### Edge Cases

- What happens when a caller supplies a path parameter containing null bytes, relative traversal (`..`), or a symlink escaping the permitted project root? The wrapper MUST reject it with a structured path-confinement error before spawning any process.
- What happens when a caller requests a trust-sensitive option (`--trust-*`, `--allow-symlinks`) while trust options are disabled? The wrapper MUST reject the request with a structured forbidden/trust-disabled error before spawning any process.
- What happens when the `specify` executable is missing from the host or fails to spawn? The wrapper MUST return or throw a clear, actionable error identifying the executable path and remediation guidance without crashing the host process.
- What happens when a `specify` subprocess produces output exceeding the configured byte cap or runs past its timeout? The wrapper MUST truncate captured output safely with an explicit truncation indicator and terminate the entire child process group cleanly.
- What happens when a caller aborts an in-flight `specify` execution or shuts down the `specify mcp` stdio bridge while requests are pending? All pending requests MUST reject promptly with explicit cancellation/closed errors and no orphan child processes may remain running.
- What happens when the wrapper package is consumed by a non-REST caller (such as a standalone script or another workspace service)? Environment scrubbing MUST remain configurable so callers can strip sensitive environment prefixes without coupling the package to REST-specific configuration.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The monorepo MUST introduce a new dedicated workspace package under `packages/` dedicated exclusively to wrapping the GitHub Spec Kit `specify` CLI.
- **FR-002**: The new package MUST have zero dependency on any HTTP server framework, REST routing layer, or application inside `apps/`.
- **FR-003**: The new package MUST expose the complete declarative catalog of supported `specify` CLI commands (all 93 wrapped commands, excluded interactive/unsupported commands, excluded options, parameter definitions, risk classifications, confirmation rules, and output formats).
- **FR-004**: The new package MUST expose input validation and argument-building capabilities that strictly reject unknown parameters, invalid types, unsafe/escaping paths, and disallowed trust options while producing discrete argument arrays suitable for shell-free execution.
- **FR-005**: The new package MUST expose safe subprocess execution with no shell invocation, explicit timeouts, bounded stdout/stderr capture with truncation reporting, cancellation via abort signal, full process-group cleanup, environment variable scrubbing, and canonical execution result envelopes.
- **FR-006**: The new package MUST expose structured output parsers for text-only `specify` CLI outputs (including table and key-value output parsing) as well as JSON extraction fallback behavior.
- **FR-007**: The new package MUST expose `specify` CLI version parsing and compatibility verification against a configurable minimum semantic version.
- **FR-008**: The new package MUST expose reusable helpers for `specify`-backed Spec-Driven Development operations, including the core SDD command list, transient workflow YAML generation for `specify workflow run`, task-list markdown parsing, and safe argument/option construction for `specify init`.
- **FR-009**: The new package MUST expose a reusable stdio JSON-RPC 2.0 client/bridge for `specify mcp` with lazy process spawning, request timeout handling, notification support, and clean shutdown/disposal.
- **FR-010**: The new package MUST own the CLI command-tree snapshot, the snapshot-dumping utility, argument validation tests, subprocess runner tests, parser tests, version-check tests, MCP bridge tests, and CLI drift detection tests.
- **FR-011**: The REST service MUST consume the new workspace package for all `specify` CLI wrapping functionality and remove its duplicated local implementations of the command catalog, argument builder, CLI output parsers, version checker, subprocess runner primitives, and standalone CLI tree tooling.
- **FR-012**: The REST service MUST preserve 100% of existing HTTP endpoint paths, HTTP status codes, JSON response shapes, structured error envelopes, security boundaries, and public package re-exports so that all consuming applications (web dashboard, MCP server, ACP runtime) and existing tests remain unbroken.
- **FR-013**: All workspace build, typecheck, test, live-drift, and snapshot-dump commands MUST include the new package cleanly and execute in proper dependency order (building the new package before consuming applications).
- **FR-014**: Errors raised by the new package for validation, policy violations (such as trust-disabled or path-not-allowed), timeouts, or execution failures MUST carry structured machine-readable error codes and messages so consuming applications can map them cleanly onto HTTP status codes or CLI exit codes without string-matching fragile error text.
- **FR-015**: Documentation describing the monorepo architecture, packages, CLI drift workflow, and REST service layout MUST be updated to reflect the extracted package.

### Key Entities

- **Command Specification**: Declarative metadata describing a single `specify` CLI subcommand, including its command path, parameter definitions, risk level (`read`, `write`, `danger`), confirmation requirements, execution mode (synchronous vs. long-running job), and expected output format.
- **Parameter Specification**: Typed input constraint for a command argument or option, including name, value type, optionality, CLI flag mapping, path-confinement rules, and trust-gate flags.
- **Execution Envelope**: Canonical structured result returned from running a `specify` subprocess, containing success status, command label, exact argument vector, exit code, execution duration, output format, parsed data or raw streams, truncation flag, and optional structured error details.
- **CLI Error**: Structured error with a machine-readable code (such as `invalid_request`, `path_not_allowed`, `trust_disabled`, `timeout`, `spawn_error`, `cancelled`), human-readable message, and optional contextual details.
- **CLI Tree Snapshot**: Versioned snapshot of the upstream `specify` CLI command and option hierarchy used for deterministic offline drift detection.
- **MCP Stdio Bridge**: Stateful client managing a lazily spawned `specify mcp` child process that translates individual JSON-RPC 2.0 messages to and from line-delimited standard I/O.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The new workspace package builds, typechecks, and passes 100% of its own deterministic unit, validation, runner, parser, bridge, and CLI drift tests standalone without running or depending on any service under `apps/`.
- **SC-002**: 100% of the 93 wrapped `specify` CLI commands, excluded-command guards, output parsers, version checks, workflow builders, and `specify mcp` stdio bridge logic reside in the new package, with zero duplicated copies remaining inside the REST service.
- **SC-003**: 100% of existing automated test suites across the entire monorepo (REST service, MCP server, ACP runtime, web dashboard, and existing packages) pass with zero skipped, weakened, or deleted assertions after the REST service switches to the new package.
- **SC-004**: Any workspace consumer can import the new package, validate arguments, execute a command against a local CLI fixture, and receive a structured result in a single clean import with zero HTTP or framework boilerplate.
- **SC-005**: CLI drift detection continues to cover 100% of commands in the bundled CLI snapshot and detects any unmapped or removed command or option in under 2 seconds offline.

## Assumptions

- **Package naming and location**: Following existing monorepo conventions (`packages/client` → `@speckit-studio/client`, `packages/sandbox-sdk` → `@speckit-studio/sandbox-sdk`), the new package will live under `packages/specify-cli` with scoped package name `@speckit-studio/specify-cli`.
- **Single-responsibility boundary**: HTTP-specific concerns—such as REST route registration, HTTP authentication/scopes, rate limiting, audit logging, job-store persistence, SSE streaming, OpenAPI generation, project registration, and Project Group symlink management—remain in `apps/speckit-rest`. Only `specify` CLI wrapping and `specify`-artifact/workflow helpers move to the new package.
- **Backward compatibility for existing imports**: `apps/speckit-rest` will re-export previously exported CLI symbols (`COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, `parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`, `isVersionAtLeast`, `checkSpecifyVersion`, `SDD_COMMANDS`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, and related types) from the new package so external or workspace consumers importing from `speckit-rest` experience zero breaking changes.
- **Deterministic testing**: All tests in the new package will use a local fake `specify` fixture rather than requiring a live global `specify` installation, while preserving an opt-in live drift test against a locally installed `specify` Python environment.
- **Workspace publishing scope**: The package is initially a workspace-internal package matching the structure and conventions of existing packages in `packages/` (parallel to how the Docker Sandboxes CLI wrapper lives in its own dedicated package), designed cleanly enough to be published independently in the future if desired.
