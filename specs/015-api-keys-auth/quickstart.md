# Quickstart Validation Guide: Simple API-Keys Authentication

**Feature**: `015-api-keys-auth` | **Date**: 2026-12-05

## Prerequisites

- Node.js `>= 20.19.0` (Node `>= 22` for full monorepo including `apps/speckit-acp`)
- `pnpm` installed at workspace root

## 1. Install Dependencies & Verify Monorepo Types/Build

```bash
pnpm install
pnpm typecheck
pnpm build
```

**Expected outcome**: Clean TypeScript compilation and builds across all workspace packages (`packages/specify-cli`, `packages/sandbox-sdk`, `packages/client`, `apps/speckit-rest`, `apps/speckit-mcp`, `apps/speckit-acp`, `apps/speckit-sandbox`, `apps/speckit-web`) with `@nestjs/authorization` removed from `apps/speckit-rest`.

## 2. Run Isolated API-Key Unit Tests

```bash
pnpm --filter speckit-rest test \
  test/bearer-header.test.ts \
  test/auth-error-formatting.test.ts \
  test/api-key.provider.test.ts \
  test/request-security.test.ts
```

**Expected outcome**: Deterministic unit tests pass without starting an HTTP server, covering:
- `generateApiKey()` format (`sk_<16hex>_<43base64url>`), `resolveApiKeys()` env/multi-key/file resolution, and `0600`/`0700` auto-creation + permissive-mode warning
- `ApiKeyAuthProvider` verifying auto-generated and custom API keys in constant time via SHA-256 without retaining raw keys
- Missing header, non-Bearer scheme, malformed Bearer header, and unknown API key rejection (`401` + `WWW-Authenticate`)
- `RequestSecurityService.enforce()` authentication and per-key `429` rate limiting

## 3. Run Full Workspace Test Suites

```bash
pnpm test
```

**Expected outcome**: 100% of test suites pass across `specify-cli` (including `drift.test.ts`), `sandbox-sdk`, `client`, `speckit-rest`, `speckit-mcp`, `speckit-acp`, `speckit-sandbox`, and `speckit-web`.

## 4. Verify Static Architectural Invariants

Confirm all legacy session-token, scoped-token, and `@nestjs/authorization` artifacts are completely removed and HTTP-adapter-agnosticism is preserved:

```bash
# Confirm removed files do not exist
test ! -f apps/speckit-rest/src/modules/auth/session-tokens.store.ts
test ! -f apps/speckit-rest/src/modules/auth/guards/session-route.guard.ts
test ! -f apps/speckit-rest/src/modules/auth/providers/static-bearer.provider.ts
test ! -f apps/speckit-rest/src/modules/auth/providers/session-bearer.provider.ts
test ! -d apps/speckit-rest/src/modules/auth/policies
test ! -f apps/speckit-rest/src/modules/projects/session-tokens.controller.ts
test ! -f apps/speckit-acp/src/rest-tokens.ts

# Confirm zero Fastify imports outside bootstrap.ts and docs.service.ts
grep -rn 'from "fastify"\|from "@nestjs/platform-fastify"\|from "@scalar/fastify-api-reference"' apps/speckit-rest/src/
```

**Expected outcome**: Only `apps/speckit-rest/src/bootstrap.ts` and `apps/speckit-rest/src/modules/meta/docs.service.ts` appear in grep output.

## 5. Live Server Smoke Test (Local & Cloud Modes)

Start `speckit-rest` with a single env API key on `0.0.0.0` (cloud mode) and ephemeral port `0`:

```bash
SPECKIT_REST_HOST=0.0.0.0 SPECKIT_REST_PORT=0 \
SPECKIT_REST_API_KEY="sk_0123456789abcdef_$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')" \
SPECKIT_REST_SKIP_VERSION_CHECK=1 \
  node apps/speckit-rest/dist/main.js
```

Verify against [api-keys-contract.md](contracts/api-keys-contract.md):
1. `GET /healthz` without key → `200 {"ok":true}`
2. `GET /docs/` without key → `200` offline Scalar UI
3. `GET /v1/projects` without key → `401 unauthorized` (`Missing or invalid API key`) + `WWW-Authenticate: Bearer realm="speckit-rest"`
4. `GET /v1/does-not-exist` without key → `401 unauthorized` (before `404`)
5. `GET /v1/server` with `Authorization: Bearer <api-key>` → `200` with `auth: { keyId, name: "default" }` (no `scope` field)
6. `POST /v1/session-tokens` with valid key → `404 not_found` (endpoint removed)
