# Implementation Plan: HTTP-Adapter-Agnostic Telemetry & Controller Architecture

**Branch**: `013-agnostic-audit-controllers` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/013-agnostic-audit-controllers/spec.md`

## Summary

Decouple the entire `apps/speckit-rest` application layer from Fastify-specific request, response, and server types—leaving only `src/bootstrap.ts` and `src/modules/meta/docs.service.ts` tied to the configured HTTP adapter—and perform a clean, full rename of `audit` to `telemetry` (`SPECKIT_REST_TELEMETRY_LOG`, `config.telemetryLog`, `GET /v1/server` `telemetryLog`, `@speckit-studio/client`, docs, and tests). Replace `src/common/audit.ts` with a global `TelemetryModule` backed by `AsyncLocalStorage`, `TelemetryMiddleware` (single-writer `res.once("finish")`), `@TelemetryMeta()` decorator, and `TelemetryInterceptor`. Replace `SecurityLifecycleService` with adapter-agnostic `SecurityMiddleware`, introduce `@CurrentAuth()` and `HttpResponse<T>` + `HttpResponseInterceptor`, convert `/v1/jobs/:id/events` to native NestJS `@Sse()`, migrate `CommandsModule` + `CommandExecutorService` and `ApiExceptionFilter` to `HttpAdapterHost`, and strip all `FastifyRequest`/`FastifyReply`/`@Req()`/`@Res()` couplings from every controller and domain service.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict native ESM, `NodeNext`), Node.js `>= 20` (tested on `v24.20.0`)

**Primary Dependencies**: NestJS v12 (`@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/platform-fastify@^12.6.3`, `@nestjs/authorization@^1.0.0`, `@nestjs/throttler@^6.8.0`, `@nestjs/config@^12.1.1`, `@nestjs/testing@^12.6.3`), `rxjs`, Node built-in `node:async_hooks` (`AsyncLocalStorage`) and `node:http` (`IncomingMessage`, `ServerResponse`), `@speckit-studio/specify-cli`, `@speckit-studio/sandbox-sdk`

**Storage**: Append-only JSONL telemetry file (`mode 0600`, dir `0700`) at `Config.telemetryLog`; existing JSON state files unchanged

**Testing**: Vitest 5 (`vitest@^5.1.2`), `@nestjs/testing`, deterministic local fixtures (`fake-specify.mjs`, `fake-sbx.mjs`), concurrency & error-path telemetry tests, live compiled server smoke test

**Target Platform**: Localhost Node.js daemon (portable across NestJS HTTP adapters — Fastify 5, Express 5, etc.)

**Project Type**: Monorepo NestJS web-service (`apps/speckit-rest`) + TypeScript SDK (`packages/client`) + MCP test consumer (`apps/speckit-mcp`)

**Performance Goals**: Zero regression in request throughput or test runtime; `AsyncLocalStorage` context propagation with singleton providers (avoiding `Scope.REQUEST` instantiation overhead)

**Constraints**: Explicit `@Inject(...)` on every NestJS constructor parameter (required by `tsx`/Vitest Oxc runtime); no internal re-exports inside `apps/speckit-rest`; zero `fastify` imports outside `bootstrap.ts` and `docs.service.ts`; pre-routing security checks MUST execute before `404` and record exactly one telemetry entry per request

**Scale/Scope**: 1 new feature module (`src/modules/telemetry/`, 6 small files), 1 new common helper (`src/common/http-response.ts`), 1 new middleware (`src/modules/auth/security.middleware.ts`), 2 deleted legacy files (`src/common/audit.ts`, `src/modules/auth/security-lifecycle.service.ts`), ~20 updated source files across `apps/speckit-rest` and `packages/client`, 6 updated/renamed test files, and 6 updated doc files

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design.*

| Principle | Compliance Check | Status |
|---|---|---|
| **I. Spec-First & Contract-Driven** | Spec ratified and clarified (`specs/013-agnostic-audit-controllers/spec.md`); stakeholder explicitly approved the clean `audit` → `telemetry` breaking rename; `contracts/telemetry-and-http-api.md` documents the exact contract update synced across `speckit-rest`, OpenAPI, and `@speckit-studio/client`. Canonical structured error envelopes preserved. | PASS |
| **II. Localhost Defense-in-Depth (NON-NEGOTIABLE)** | `SecurityMiddleware` executes pre-routing on `"{*path}"` before `404` handling and body parsing, enforcing loopback `Host` (including live ephemeral port `0`), `Origin`/CSRF, constant-time SHA-256 bearer verification, `SessionIsolationPolicy` route confinement, and `@nestjs/throttler` rate limiting. Telemetry never records secrets, bearer tokens, or request bodies. | PASS |
| **III. Test-First Verification (NON-NEGOTIABLE)** | All existing REST, MCP, and client tests preserve 100% of behavioral assertions (updating only `auditLog` → `telemetryLog` config/response names); new deterministic tests added for concurrent `AsyncLocalStorage` telemetry isolation, error-path telemetry, `204` telemetry, out-of-request `setMeta` no-op safety, and static adapter-isolation checks. | PASS |
| **IV. Reversible Persistence & Human-Gated Actions** | Telemetry log preserves atomic `0600` file / `0700` dir permissions; confirmation gates (`confirm: true`) unchanged. | PASS |
| **V. Cohesive, Minimal Architecture** | Feature-grouped `src/modules/telemetry/` (~25–75 lines per file), zero new third-party dependencies, removes `RUNTIME_PORT` token and eliminates `@Req()`/`@Res()` boilerplate across every controller and domain service. | PASS |
| **VI. Observability, Auditability & Bounded Execution** | Single-writer `res.once("finish")` guarantees exactly-once structured JSONL telemetry for every HTTP request; `@Sse()` RxJS teardown guarantees bounded cleanup of job subscriptions and keepalive intervals on client disconnect. | PASS |

**Post-Design Re-Check**: All 6 principles pass with zero violations and zero complexity exceptions.

## Project Structure

### Documentation (this feature)

```text
specs/013-agnostic-audit-controllers/
├── plan.md                                # This file (/speckit-plan output)
├── research.md                            # Phase 0 NestJS v12 & @fastify/middie verification
├── data-model.md                          # Phase 1 types, config changes, request lifecycle flow
├── quickstart.md                          # Phase 1 static checks, test suite & live smoke guide
├── contracts/
│   └── telemetry-and-http-api.md          # Phase 1 contract & strict 2-file adapter boundary
└── tasks.md                               # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── src/
│   ├── app.module.ts                              # Implements NestModule.configure(consumer) -> TelemetryMiddleware, SecurityMiddleware on "{*path}"; imports TelemetryModule; removes RUNTIME_PORT
│   ├── common/
│   │   ├── api-exception.filter.ts                # Adapter-agnostic via HttpAdapterHost.httpAdapter.reply() + Logger
│   │   ├── audit.ts                               # DELETED (replaced by src/modules/telemetry/)
│   │   ├── config.ts                              # SPECKIT_REST_TELEMETRY_LOG + Config.telemetryLog
│   │   ├── core.module.ts                         # Registers HttpResponseInterceptor (APP_INTERCEPTOR); removes Audit*
│   │   ├── http-response.ts                       # NEW: HttpResponse<T>, httpResponse(), HttpResponseInterceptor
│   │   └── tokens.ts                              # Removes obsolete RUNTIME_PORT token
│   └── modules/
│       ├── telemetry/                             # NEW: Global adapter-agnostic telemetry module
│       │   ├── telemetry.types.ts                 # TelemetryEntry, TelemetryMetadata, TelemetryRequestState
│       │   ├── telemetry-context.service.ts       # AsyncLocalStorage + WeakMap<IncomingMessage, State> + getRequestAuth helpers
│       │   ├── telemetry.decorator.ts             # @TelemetryMeta(...) SetMetadata decorator
│       │   ├── telemetry.service.ts               # Append-only 0600 JSONL writer + setMeta()
│       │   ├── telemetry.middleware.ts            # NestMiddleware: creates state, res.once("finish") single-writer, enters ALS
│       │   ├── telemetry.interceptor.ts           # APP_INTERCEPTOR: merges @TelemetryMeta + :projectId/:groupId into state
│       │   └── telemetry.module.ts                # @Global() module wiring & exports
│       ├── auth/
│       │   ├── auth.decorators.ts                 # Zero fastify import; adds @CurrentAuth() param decorator
│       │   ├── auth.module.ts                     # Reads auth via TelemetryContext helper; replaces SecurityLifecycleService with SecurityMiddleware
│       │   ├── auth.service.ts                    # Delegates auth storage to TelemetryContext
│       │   ├── security.middleware.ts             # NEW: Adapter-agnostic NestMiddleware (Host/Origin/Bearer/SessionRoute/Throttler)
│       │   └── security-lifecycle.service.ts      # DELETED
│       ├── commands/
│       │   ├── commands.module.ts                 # Registers 93 CLI routes via HttpAdapterHost verb methods (zero fastify import)
│       │   └── command-executor.service.ts        # Pure execute(spec, input) -> HttpResponse; uses TelemetryService.setMeta()
│       ├── groups/
│       │   └── groups.controller.ts               # Zero @Req / fastify; uses @TelemetryMeta() + telemetry.setMeta()
│       ├── jobs/
│       │   └── jobs.controller.ts                 # Zero @Req / @Res / fastify; uses @CurrentAuth(), httpResponse(), native @Sse()
│       ├── meta/
│       │   └── meta.controller.ts                 # Zero @Req / fastify; uses @CurrentAuth(); reports telemetryLog
│       ├── projects/
│       │   ├── projects.controller.ts             # Zero @Req / @Res / fastify; uses @CurrentAuth(), httpResponse()
│       │   └── session-tokens.controller.ts       # Zero @Req / fastify; uses @TelemetryMeta({ sandboxed: true })
│       ├── sdd/
│       │   ├── sdd.controller.ts                  # Zero @Req / @Res / fastify; passes projectId/body/@CurrentAuth()
│       │   ├── sdd-commands.service.ts            # Zero fastify; uses TelemetryService.setMeta(), returns HttpResponse
│       │   └── sdd-sessions.service.ts            # Zero fastify; returns HttpResponse
│       ├── verify/
│       │   ├── verify.controller.ts               # Zero @Req / @Res / fastify
│       │   └── verify.service.ts                  # Zero fastify; uses TelemetryService.setMeta(), returns HttpResponse
│       └── workspaces/
│           ├── bugs.controller.ts                 # Zero @Req / @Res / fastify
│           └── assessments.controller.ts          # Zero @Req / @Res / fastify
├── test/
│   ├── telemetry.test.ts                          # RENAMED from audit.test.ts + concurrency, error-path, 204 & out-of-request no-op tests
│   ├── advanced.test.ts                           # auditLog -> telemetryLog
│   ├── groups.test.ts                             # auditLog -> telemetryLog
│   ├── nest-bootstrap.test.ts                     # auditLog -> telemetryLog + adapter-agnostic verification
│   ├── sandbox-jobs.test.ts                       # auditLog -> telemetryLog
│   └── session-tokens.test.ts                     # auditLog -> telemetryLog
├── .env.example                                   # SPECKIT_REST_TELEMETRY_LOG
└── README.md                                      # Updated env var & module layout table

packages/client/
└── src/
    └── types.ts                                   # ServerInfo.auditLog -> ServerInfo.telemetryLog

docs/
├── README.md                                      # telemetry.jsonl & telemetry logs
├── api-reference.md                               # GET /v1/server telemetry flag
├── configuration.md                               # SPECKIT_REST_TELEMETRY_LOG
└── security.md                                    # Telemetry logging description
```

**Structure Decision**: Group all telemetry primitives cleanly under `apps/speckit-rest/src/modules/telemetry/` (matching the repo's feature-module convention and ~300-line file guideline), keep `HttpResponse` + `HttpResponseInterceptor` in `apps/speckit-rest/src/common/http-response.ts` (shared across feature modules), and place `SecurityMiddleware` inside `apps/speckit-rest/src/modules/auth/`. Only `src/bootstrap.ts` and `src/modules/meta/docs.service.ts` retain Fastify imports.

## Complexity Tracking

No Constitution Check violations — no entries required.
