# Implementation Plan: Policy-Based Authorization Rework for Spec Kit REST

**Branch**: `011-nestjs-authorization` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-nestjs-authorization/spec.md`

## Summary

Replace `apps/speckit-rest`'s custom `ScopeGuard`, `SetMetadata` keys, and ad-hoc `AuthService.requireScope()` checks with NestJS's official policy-based authorization package **`@nestjs/authorization@^1.0.0`** (`AuthorizationModule`, `@Policy()`, `@Can()`, `@Can.Anyone()`, `AuthorizationService`, global deny-by-default `AuthorizationGuard`, and `AuthorizationErrorInterceptor`). Organize all authorization rules into three pure, unit-testable domain policies (`ServerAccessPolicy`, `SessionIsolationPolicy`, `JobPolicy`), compose clean route decorators built strictly on `@Can()` via `applyDecorators()`, apply them explicitly to 100% of controller routes, unify imperative checks across the 93 dynamic CLI routes and conditional `dry_run` endpoints through `AuthorizationService`, and map `AuthorizationError` centrally in `formatErrorResponse()` to preserve 100% wire parity.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict native ESM, `NodeNext`), Node.js `>= 20.19`  
**Primary Dependencies**: `@nestjs/authorization@^1.0.0` (verified on npm, native ESM, MIT, zero required extra peers beyond existing `@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `rxjs`, `reflect-metadata`), `@nestjs/platform-fastify@^12.6.3`, `@nestjs/config@^12.1.1`, `@nestjs/throttler@^6.8.0`, `zod@^4.6.7`, `@speckit-studio/specify-cli`  
**Storage**: N/A (authorization policies are stateless NestJS providers reading `Config` via `APP_CONFIG_KEY` and evaluating `AuthContext` actors; `SessionTokenStore` remains in-memory)  
**Testing**: Vitest 5 (`vitest run`) — isolated unit tests for all `@Policy()` classes (`test/authorization-policies.test.ts`), deny-by-default undecorated-controller test (`test/nest-bootstrap.test.ts`), plus all 12 existing `apps/speckit-rest` suites and 2 `apps/speckit-mcp` suites  
**Target Platform**: macOS, Linux, Windows (localhost-only NestJS v12 + Fastify 5 server)  
**Project Type**: Backend REST service authorization refactor (`apps/speckit-rest`)  
**Performance Goals**: Zero measurable overhead (pure synchronous in-memory policy predicates)  
**Constraints**: Deny-by-default on all routes; preserve localhost pre-routing perimeter (`Host`, `Origin`, bearer auth, session-token route confinement, rate limit) before `404`; preserve 100% existing HTTP status codes and `{ ok: false, error: { code, message, details? } }` wire envelopes; explicit `@Inject()` on all constructors for `tsx`/Vitest Oxc DI compatibility  
**Scale/Scope**: 3 `@Policy()` classes, 13 controllers (~50 static route handlers), 93 dynamically mounted CLI routes (`CommandExecutorService`), and 1 global exception formatter (`errors.ts`)

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-verified after Phase 1 design.*

| Principle | Status | Verification & Notes |
|---|---|---|
| **I. Spec-First & Contract-Driven Development** | **PASS** | `spec.md` validated (16/16); `contracts/authorization-policies.md` defines the full controller & service policy matrix and `data-model.md` specifies exact `AuthorizationError` → HTTP error envelope mappings before coding. Zero wire regressions. |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | **PASS** | Pre-routing `Host` (`403 bad_host`), `Origin` (`403 bad_origin`), constant-time SHA-256 bearer verification (`401`), session-token deny-by-default route confinement (`403 session_token_route`), and `@nestjs/throttler` (`429`) remain intact before routing. Adding `@nestjs/authorization`'s global deny-by-default `AuthorizationGuard` **strengthens** defense-in-depth by blocking any accidentally undecorated controller route. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | **PASS** | Dedicated policy unit tests (`test/authorization-policies.test.ts`) and deny-by-default route test will be written first; all 12 existing `apps/speckit-rest` suites and 2 `apps/speckit-mcp` suites remain untouched with zero weakened assertions. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | **PASS** | No persistence schema changes; danger-risk `confirm: true` enforcement and session-token `0600` primary token handling remain unchanged. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | **PASS** | Verified `@nestjs/authorization@1.0.0` on npm before installation (official NestJS package, zero bloat). Replaces custom `ScopeGuard` + custom metadata keys with clean ~40-line domain `@Policy()` classes and standard NestJS `applyDecorators()` compositions. |
| **VI. Observability, Auditability & Bounded Execution** | **PASS** | `AuditLifecycleService` continues recording token name, scope, method, URL, status, and duration on both allowed and denied requests without ever logging secrets. `@nestjs/authorization` also exposes `AuthorizationEvents` for structured denial observation. |

**Post-Design Re-Check**: All 6 gates PASS cleanly.

## Project Structure

### Documentation (this feature)

```text
specs/011-nestjs-authorization/
├── spec.md
├── checklists/
│   └── requirements.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── authorization-policies.md
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── package.json                                  # Add @nestjs/authorization@^1.0.0
├── src/
│   ├── common/
│   │   ├── audit.ts                              # Export getRequestAuthOrNull(req) for AuthorizationModule.getUser
│   │   └── errors.ts                             # Map AuthorizationError (direct & HttpException.cause) -> canonical HTTP envelopes
│   └── modules/
│       ├── auth/
│       │   ├── auth.module.ts                    # Register AuthorizationModule.forRoot({ getUser, policies }) & remove ScopeGuard
│       │   ├── auth.service.ts                   # Authentication only (remove requireScope())
│       │   ├── auth.helpers.ts                   # Token resolution, constant-time verify, scope rank, session allow-list helper
│       │   ├── auth.decorators.ts                # Rewritten strictly using @Can() / @Can.Anyone() + applyDecorators()
│       │   ├── security-lifecycle.service.ts     # Uses AuthorizationService.can(SessionIsolationPolicy, "accessRoute", ...)
│       │   ├── session-tokens.store.ts           # Unchanged
│       │   └── policies/
│       │       ├── server-access.policy.ts       # @Policy() read, write, danger, mutate, executeRisk
│       │       ├── session-isolation.policy.ts   # @Policy() nonSession, accessProject, accessRoute
│       │       └── job.policy.ts                 # @Policy() view, cancel
│       │   # DELETED: scope.guard.ts
│       ├── commands/
│       │   └── command-executor.service.ts       # Uses AuthorizationService.authorize(ServerAccessPolicy, "executeRisk" / "mutate")
│       ├── folders/folders.controller.ts         # @AllowNonSessionWrite()
│       ├── groups/groups.controller.ts           # @AllowNonSessionRead() / @AllowNonSessionWrite()
│       ├── jobs/jobs.controller.ts               # @AllowRead() / @AllowWriteWhenReadonly() + AuthorizationService.can(JobPolicy, "view")
│       ├── mcp/mcp.controller.ts                 # @AllowNonSessionRead()
│       ├── meta/
│       │   ├── health.controller.ts              # @Can.Anyone()
│       │   └── meta.controller.ts                # @AllowRead() / @AllowNonSessionRead()
│       ├── projects/
│       │   ├── projects.controller.ts            # @AllowRead() / @AllowNonSessionWrite() + SessionIsolationPolicy filtering
│       │   ├── project-settings.controller.ts    # @AllowProjectRead() / @AllowNonSessionWrite()
│       │   └── session-tokens.controller.ts      # @AllowNonSessionWrite()
│       ├── sdd/
│       │   ├── sdd.controller.ts                 # @AllowProjectRead() / @AllowProjectWrite()
│       │   ├── sdd-commands.service.ts           # ensureWritable() delegates to AuthorizationService.authorize(...)
│       │   └── sdd-files.service.ts              # Conditional !dryRun calls async ensureWritable()
│       ├── verify/verify.controller.ts           # @AllowProjectRead() / @AllowProjectWrite()
│       └── workspaces/
│           ├── bugs.controller.ts                # @AllowProjectRead() / @AllowProjectWrite()
│           ├── assessments.controller.ts         # @AllowProjectRead() / @AllowProjectWrite()
│           └── project-config.controller.ts      # @AllowProjectRead() / @AllowProjectWrite()
└── test/
    ├── authorization-policies.test.ts            # NEW: isolated unit tests for all 3 @Policy() classes
    └── nest-bootstrap.test.ts                    # Add deny-by-default test for undecorated route + AuthorizationService check
```

**Structure Decision**: Keep all authentication & authorization providers cohesive under `apps/speckit-rest/src/modules/auth/`, grouping the 3 `@Policy()` classes under `src/modules/auth/policies/` so each file stays concise (~30–60 lines) and easily discoverable by `@nestjs/authorization`'s `PolicyRegistry`.

## Complexity Tracking

No Constitution violations. Adopting `@nestjs/authorization` reduces custom boilerplate (`ScopeGuard`, manual `SetMetadata` keys, inline `requireScope` / `readonly` conditionals) while strengthening security via deny-by-default route verification.
