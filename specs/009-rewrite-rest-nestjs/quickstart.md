# Quickstart Validation Guide: `speckit-rest` NestJS v12 ESM Rewrite

**Feature**: `009-rewrite-rest-nestjs`  
**Date**: 2026-12-05

Use these verification steps after implementation to prove full parity across NestJS v12 ESM execution, HTTP/SSE contracts, security boundaries, and monorepo integration.

---

## Prerequisites

- Node.js `>= 20.19` (`>= 22` recommended; verified on `v24.20.0`)
- `pnpm` (`pnpm@12.x`)
- Workspace dependencies installed from repo root (`pnpm install`)

---

## 1. Static Checks, Build & Full Deterministic Test Suite

Run from repository root:

```bash
# 1. Verify TypeScript strict ESM compilation across the entire monorepo
pnpm typecheck

# 2. Verify production ESM build (including speckit-rest dist/ and speckit-mcp sandbox bundle)
pnpm build

# 3. Verify all deterministic tests across speckit-rest (including drift.test.ts),
#    speckit-mcp (imports buildApp/loadConfig from speckit-rest), and sibling packages
pnpm test
```

**Expected outcomes**:
- `pnpm typecheck` exits `0` with zero errors.
- `pnpm build` produces native ESM output in `apps/speckit-rest/dist/` with zero CommonJS artifacts.
- `pnpm test` passes 100% of existing and newly added NestJS module/DI tests without skipped or weakened assertions.

---

## 2. Live CLI & Runtime Smoke Verification

Verify both compiled production execution (`node dist/cli.js`) and dev runner (`tsx src/cli.ts`):

```bash
# Help & token-path flags
node apps/speckit-rest/dist/cli.js --help
pnpm --filter speckit-rest dev -- --help

# Start on an isolated ephemeral port & temp state dir (no real specify required with --skip-version-check)
TMP_STATE=$(mktemp -d)
node apps/speckit-rest/dist/cli.js \
  --port 18765 \
  --state-dir "$TMP_STATE" \
  --skip-version-check &
SERVER_PID=$!
sleep 1

TOKEN=$(cat "$TMP_STATE/token")

# Public endpoints (no bearer token required)
curl -sf http://127.0.0.1:18765/healthz
curl -sf -I http://127.0.0.1:18765/docs/
curl -sf http://127.0.0.1:18765/docs/js/scalar.js | head -c 64

# Security checks (expect 401 without token, 403 with bad Host / Origin)
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:18765/v1/server                     # -> 401
curl -s -o /dev/null -w "%{http_code}\n" -H "Host: evil.example" http://127.0.0.1:18765/healthz  # -> 403
curl -s -o /dev/null -w "%{http_code}\n" -H "Origin: https://evil.example" http://127.0.0.1:18765/v1/server # -> 403

# Authenticated endpoints
curl -sf -H "Authorization: Bearer $TOKEN" http://127.0.0.1:18765/v1/server
curl -sf -H "Authorization: Bearer $TOKEN" http://127.0.0.1:18765/v1/commands | head -c 200
curl -sf -H "Authorization: Bearer $TOKEN" http://127.0.0.1:18765/v1/openapi.json | head -c 200

# Graceful shutdown
kill -TERM "$SERVER_PID"
wait "$SERVER_PID"
rm -rf "$TMP_STATE"
```

**Expected outcomes**:
- `/healthz` returns `{"ok":true}`; `/docs/` and `/docs/js/scalar.js` serve locally with HTTP `200`.
- Unauthenticated `/v1/server` returns `401`; bad `Host` and bad `Origin` return `403`.
- Authenticated `/v1/server`, `/v1/commands` (93 CLI entries), and `/v1/openapi.json` return `200`.
- `SIGTERM` shuts down cleanly with exit code `0` and zero orphaned processes.

---

## 3. Process-Manager (`pm2`) Compatibility Check

```bash
pnpm pm2:start
pnpm pm2:status
curl -sf http://127.0.0.1:8765/healthz
pnpm pm2:stop
```

**Expected outcome**: `speckit-rest` stays `online` under `ecosystem.config.cjs`, responds `{"ok":true}` on `/healthz`, and stops cleanly without restart loops.

---

## References

- [HTTP API, Security, SSE & OpenAPI Parity Contract](./contracts/http-api-parity.md)
- [Programmatic Exports & CLI Contract](./contracts/programmatic-and-cli-contract.md)
- [Data Model](./data-model.md)
