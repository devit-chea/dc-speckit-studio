# Implementation Plan: Simplify Spec Kit REST Bootstrap & Entry Point to Idiomatic NestJS

**Branch**: `012-simplify-nestjs-bootstrap` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/012-simplify-nestjs-bootstrap/spec.md`

## Summary

Eliminate the legacy custom Fastify compatibility wrapper (`App` facade object) and raw `FastifyInstance` casts from `apps/speckit-rest/src/bootstrap.ts` and `apps/speckit-rest/src/main.ts`. Unify `FastifyAdapter` configuration into a single shared `createFastifyAdapter()` + `createApp()` factory returning `NestFastifyApplication` directly (`export type App = NestFastifyApplication`), move standalone startup housekeeping (missing root warnings and non-blocking orphan sandbox container sweep) into a NestJS `OnApplicationBootstrap` provider (`StartupLifecycleService`) gated by `AppModuleOptions.standaloneBoot`, simplify `main.ts` to ~38 idiomatic lines using `app.enableShutdownHooks()`, `app.listen(port, host)`, and `app.getUrl()`, and migrate all monorepo test callers and docs to standard NestJS application APIs with zero weakened assertions.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict native ESM, `NodeNext`), Node.js `>= 20` (tested on `v24.20.0`)

**Primary Dependencies**: NestJS v12 (`@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/platform-fastify@^12.6.3`, `@nestjs/config@^12.1.1`, `@nestjs/testing@^12.6.3`), Fastify 5 (`fastify`), `@speckit-studio/sandbox-sdk`, `@speckit-studio/specify-cli`

**Storage**: N/A (preserves existing JSON/JSONL file stores in `stateDir` and `auditLog` unchanged)

**Testing**: Vitest 5 (`vitest@^5.1.2`), `@nestjs/testing`, deterministic local fixtures (`fake-specify.mjs`, `fake-sbx.mjs`, mocked `SbxCli`), live compiled server smoke test

**Target Platform**: Localhost Node.js daemon on macOS / Linux / Windows

**Project Type**: Monorepo NestJS web-service (`apps/speckit-rest`) with workspace test consumers (`apps/speckit-mcp`)

**Performance Goals**: Zero regression in cold boot latency or in-memory `inject()` test throughput; orphan sandbox sweep remains non-blocking on standalone boot

**Constraints**: Loopback-only binding by default, zero raw `FastifyInstance` casts in `main.ts`/`bootstrap.ts`, explicit `@Inject(...)` on every NestJS constructor parameter (required by `tsx`/Vitest Oxc runtime), no internal re-exports inside `apps/speckit-rest`

**Scale/Scope**: 6 source files in `apps/speckit-rest/src/` (1 new lifecycle service, 5 edited), 6 test files across `apps/speckit-rest/test/` and `apps/speckit-mcp/test/`, and 2 doc files (`apps/speckit-rest/README.md`, `docs/development.md`)

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design.*

| Principle | Compliance Check | Status |
|---|---|---|
| **I. Spec-First & Contract-Driven** | Feature spec ratified (`specs/012-simplify-nestjs-bootstrap/spec.md`), bootstrap/API contract documented in `contracts/bootstrap-api.md`; zero breaking HTTP changes; canonical error envelopes preserved. | PASS |
| **II. Localhost Defense-in-Depth (NON-NEGOTIABLE)** | Loopback binding (`config.host`), `Host` allow-list (including ephemeral port `0` via `SecurityLifecycleService` `onListen`), `Origin` checks, constant-time SHA-256 bearer verification, `@nestjs/authorization` deny-by-default policies, `SessionIsolationPolicy` route confinement, and secret redaction (`req.headers.authorization`) are 100% preserved. | PASS |
| **III. Test-First Verification (NON-NEGOTIABLE)** | All existing REST and MCP tests migrate mechanically to native `NestFastifyApplication` APIs with zero weakened or removed assertions; new tests added first for native return type, double `close()` idempotency, ephemeral port `0` + `getUrl()`, and `StartupLifecycleService` (`standaloneBoot: true` vs `false`) using deterministic mocks. | PASS |
| **IV. Reversible Persistence & Human-Gated Actions** | No database or file-persistence format changes. | PASS |
| **V. Cohesive, Minimal Architecture** | Deletes custom facade boilerplate (~60 lines removed from `bootstrap.ts`/`main.ts`), adds one small (~35-line) `StartupLifecycleService`, eliminates duplicated `FastifyAdapter` setup, and removes internal `VERSION` re-export from `bootstrap.ts`. Zero new third-party dependencies. | PASS |
| **VI. Observability, Auditability & Bounded Execution** | Missing-root warnings and orphan sandbox reap results log cleanly via NestJS `Logger`; Fastify request logger redacts `req.headers.authorization`; `OnApplicationShutdown` hooks cancel active jobs and close MCP bridges cleanly on `SIGTERM`/`SIGINT`. | PASS |

**Post-Design Re-Check**: All 6 principles pass with zero violations and zero complexity exceptions.

## Project Structure

### Documentation (this feature)

```text
specs/012-simplify-nestjs-bootstrap/
├── plan.md                      # This file (/speckit-plan output)
├── research.md                  # Phase 0 research & NestJS v12 API verification
├── data-model.md                # Phase 1 types, DI tokens, lifecycle state transitions
├── quickstart.md                # Phase 1 end-to-end validation guide
├── contracts/
│   └── bootstrap-api.md         # Phase 1 programmatic API & migration contract
└── tasks.md                     # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── src/
│   ├── main.ts                                  # Simplified ~38-line idiomatic NestJS entry point
│   ├── bootstrap.ts                             # createFastifyAdapter(), createApp(), buildApp() -> NestFastifyApplication
│   ├── app.module.ts                            # AppModuleOptions.standaloneBoot + StartupLifecycleService wiring
│   ├── index.ts                                 # Package root exports (VERSION direct from ./common/version.js)
│   └── common/
│       ├── tokens.ts                            # Add STANDALONE_BOOT DI token
│       └── startup-lifecycle.service.ts         # NEW: OnApplicationBootstrap (root warnings + non-blocking orphan sweep)
├── test/
│   ├── nest-bootstrap.test.ts                   # Native NestFastifyApplication assertions + lifecycle/close/port-0 tests
│   ├── server.test.ts                           # app.listen(0, "127.0.0.1") + app.getUrl()
│   ├── session-tokens.test.ts                   # app.get(SessionTokenStore)
│   └── session-token-routes.test.ts             # Idiomatic @Controller test module + app.get(JobStore)
└── README.md                                    # Update Layout table for main.ts, bootstrap.ts, common/

apps/speckit-mcp/
└── test/
    ├── mcp.test.ts                              # restApp.listen(0, "127.0.0.1") + restApp.getUrl()
    └── groups-mcp.test.ts                       # restApp.listen(0, "127.0.0.1") + restApp.getUrl()

docs/
└── development.md                               # Update programmatic usage snippet to idiomatic app.listen(port, host)
```

**Structure Decision**: Reuse the existing NestJS modular monolith layout in `apps/speckit-rest`. Placing `StartupLifecycleService` in `apps/speckit-rest/src/common/startup-lifecycle.service.ts` aligns with existing cross-cutting lifecycle providers (`AuditLifecycleService` in `src/common/audit.ts`, `SecurityLifecycleService` in `src/modules/auth/security-lifecycle.service.ts`) while keeping `AppModule` as the single composition root.

## Complexity Tracking

No Constitution Check violations — no entries required.
