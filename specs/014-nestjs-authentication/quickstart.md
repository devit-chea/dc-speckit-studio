# Quickstart Validation Guide: Official NestJS Authentication Rework

**Feature**: `014-nestjs-authentication` | **Date**: 2026-12-05

## Prerequisites

- Node.js `>= 20.19.0` (Node `>= 22` for full workspace including `apps/speckit-acp`)
- `pnpm` installed at workspace root

## 1. Install Dependencies & Verify Types/Build

```bash
pnpm install
pnpm typecheck
pnpm build
```

**Expected outcome**: Clean TypeScript compilation and `nest build` across all workspace packages with zero errors.

## 2. Run Isolated Authentication Provider Unit Tests

```bash
pnpm --filter speckit-rest test \
  test/bearer-header.test.ts \
  test/auth-error-formatting.test.ts \
  test/static-bearer.provider.test.ts \
  test/session-bearer.provider.test.ts \
  test/request-security.test.ts
```

**Expected outcome**: All deterministic provider unit tests pass without starting an HTTP server, covering:
- Primary token (`scope: "admin"`) and scoped tokens (`read`, `write`, `admin`) via `StaticBearerTokenProvider`
- Active, expired, and revoked 24-hour session tokens via `SessionBearerTokenProvider`
- Missing header, non-Bearer scheme (`Basic`), malformed/empty `Bearer` header, mixed-case `bearer` scheme, and unknown token rejection
- Constant-time SHA-256 verification and `Bearer realm="speckit-rest"` challenge output

## 3. Run Full REST & Monorepo Test Suites

```bash
pnpm --filter speckit-rest test
pnpm --filter speckit-mcp test
pnpm test
```

**Expected outcome**: 100% of existing and new tests pass with zero skipped or weakened assertions, confirming:
- Fail-closed default authentication on undecorated routes (`401 unauthorized` + `WWW-Authenticate`)
- `@Public()` exemption on `GET /healthz` and offline `/docs/*` assets
- Pre-routing `Host` (`403 bad_host`), `Origin` (`403 bad_origin`), auth (`401`), session-token route confinement (`403 session_token_route`), and rate limiting (`429 rate_limited`) before `404` on unknown routes
- All 93 dynamically mounted `specify` CLI routes authenticating through `@nestjs/authentication`
- Single-entry JSONL telemetry logging with zero raw secret leakage

## 4. Verify Static Architectural Invariants

Confirm zero legacy auth plumbing and zero HTTP-engine coupling outside `bootstrap.ts` and `docs.service.ts`:

```bash
# Confirm legacy custom auth files are removed
test ! -f apps/speckit-rest/src/modules/auth/auth.service.ts
test ! -f apps/speckit-rest/src/modules/auth/security.middleware.ts

# Confirm zero direct Fastify imports outside bootstrap.ts and docs.service.ts
grep -rn 'from "fastify"\|from "@nestjs/platform-fastify"\|from "@scalar/fastify-api-reference"' apps/speckit-rest/src/
```

**Expected outcome**: Only `apps/speckit-rest/src/bootstrap.ts` and `apps/speckit-rest/src/modules/meta/docs.service.ts` appear in the grep output.

## 5. Optional Live Server Smoke Test

Start `speckit-rest` on an ephemeral loopback port and verify public, unauthenticated, bad-host, and authenticated flows against [authentication-contract.md](contracts/authentication-contract.md):

```bash
SPECKIT_REST_PORT=0 SPECKIT_REST_TOKEN="$(openssl rand -hex 24)" \
  node apps/speckit-rest/dist/main.js
```

Verify against the logged loopback URL:
1. `GET /healthz` without token -> `200 {"ok":true}`
2. `GET /healthz` with `Host: evil.example` -> `403 bad_host`
3. `GET /v1/projects` without token -> `401 unauthorized` + `WWW-Authenticate: Bearer realm="speckit-rest"`
4. `GET /v1/does-not-exist` without token -> `401 unauthorized` (before `404`)
5. `GET /v1/server` with `Authorization: Bearer <token>` -> `200` with `auth: { name: "primary", scope: "admin" }`
6. `GET /docs/` without token -> `200` offline Scalar UI
