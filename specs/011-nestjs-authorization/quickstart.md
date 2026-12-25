# Quickstart & Validation Guide: `@nestjs/authorization` Rework

**Feature**: `011-nestjs-authorization`

## Prerequisites

- Node.js `>= 20.19` and `pnpm@12`
- From repository root: `pnpm install`

## 1. Policy Unit Tests (No HTTP Server Required)

Run deterministic unit tests exercising `ServerAccessPolicy`, `SessionIsolationPolicy`, and `JobPolicy` across all actor scopes (`null`, `read`, `write`, `admin`, `session` same-project, `session` cross-project) and `readonly` modes:

```bash
pnpm --filter speckit-rest test test/authorization-policies.test.ts
```

**Expected outcome**: 100% pass with zero HTTP/Fastify startup.

## 2. Deny-by-Default & Full REST/MCP Integration Verification

Verify deny-by-default enforcement on undecorated routes, zero startup policy warnings, exact error envelopes (`insufficient_scope`, `read_only_mode`, `forbidden` + `reason: "session_token_route"`, `unauthorized`), and zero regressions across all existing suites:

```bash
pnpm --filter speckit-rest build
pnpm typecheck
pnpm --filter speckit-rest test
pnpm --filter speckit-mcp test
```

**Expected outcomes**:
- `nest build` and `pnpm typecheck` succeed with 0 errors.
- All `apps/speckit-rest` tests (`session-tokens`, `session-token-routes`, `project-settings`, `groups`, `folders`, `server`, `advanced`, `daily-ops`, `audit`, `sandbox-jobs`, `nest-bootstrap`, and new `authorization-policies`) pass with zero weakened assertions.
- All `apps/speckit-mcp` integration tests pass.
- No legacy `ScopeGuard`, `REQUIRE_SCOPE_KEY`, `BLOCK_READONLY_KEY`, `DISALLOW_SESSION_TOKEN_KEY`, or `AuthService.requireScope()` remains in the codebase.

## 3. Reference Artifacts

- Policy & route matrix: [contracts/authorization-policies.md](./contracts/authorization-policies.md)
- Entities & error mappings: [data-model.md](./data-model.md)
- Design rationale: [research.md](./research.md)
