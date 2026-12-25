# Quickstart Validation Guide: Simplify Spec Kit REST Bootstrap & Entry Point

**Feature**: `012-simplify-nestjs-bootstrap`  
**Date**: 2026-12-05

Use these checks to verify end-to-end compliance with the spec ([spec.md](./spec.md)) and bootstrap contract ([contracts/bootstrap-api.md](./contracts/bootstrap-api.md)).

## Prerequisites

- Node.js `>= 20` and `pnpm` installed at repository root.
- Dependencies installed (`pnpm install`).

## 1. Static Verification (No Custom Fastify Wrapper or Casts)

Confirm zero raw `FastifyInstance` casts or proxy facade bindings remain in `main.ts` and `bootstrap.ts`:

```bash
rg -n "FastifyInstance|getHttpAdapter|\\.bind\\(fastify\\)" apps/speckit-rest/src/main.ts apps/speckit-rest/src/bootstrap.ts
```

**Expected**: Exit code `1` (zero matches).

Check entry point conciseness:

```bash
wc -l apps/speckit-rest/src/main.ts apps/speckit-rest/src/bootstrap.ts
```

**Expected**: `main.ts` under ~45 lines; `bootstrap.ts` concise with zero proxy boilerplate.

## 2. Build, Typecheck & Automated Test Suites

Run the full workspace verification ladder from the repository root:

```bash
pnpm build
pnpm typecheck
pnpm test
```

**Expected**:
- All workspace packages build cleanly via `nest build` / `tsc`.
- `pnpm typecheck` passes across all workspace packages with zero errors.
- All test suites pass (`apps/speckit-rest`, `apps/speckit-mcp`, `packages/specify-cli`, and remaining workspace suites), including:
  - Native `NestFastifyApplication` return type and idempotent double `app.close()` checks in `apps/speckit-rest/test/nest-bootstrap.test.ts`.
  - `StartupLifecycleService` unit/integration checks (`standaloneBoot: true` vs `false`).
  - Live ephemeral port `0` binding + `app.getUrl()` checks in `apps/speckit-rest/test/server.test.ts` and `apps/speckit-mcp/test/*.test.ts`.
  - Unlisted future route deny-by-default check in `apps/speckit-rest/test/session-token-routes.test.ts`.

## 3. Live Server Smoke Test (Compiled & Dev Entry Points)

Start the compiled entry point on an ephemeral port (`0`), verify core endpoints and security checks, then terminate cleanly with `SIGTERM`:

```bash
TOKEN="smoke-$(openssl rand -hex 24)"
LOG_FILE="$(mktemp)"
SPECKIT_REST_PORT=0 \
SPECKIT_REST_TOKEN="$TOKEN" \
SPECKIT_REST_SKIP_VERSION_CHECK=1 \
node apps/speckit-rest/dist/main.js >"$LOG_FILE" 2>&1 &
PID=$!

# Wait for listening URL in log
for _ in $(seq 1 30); do
  URL=$(rg -o "http://127\.0\.0\.1:[0-9]+" "$LOG_FILE" | head -n1 || true)
  [ -n "$URL" ] && break
  sleep 0.2
done

echo "Bound URL: $URL"
curl -sf "$URL/healthz"                          # Expect: {"ok":true}
curl -sf "$URL/docs/" | rg -q "scalar.js"        # Expect: 200 offline docs HTML
test "$(curl -s -o /dev/null -w '%{http_code}' "$URL/v1/server")" = "401"
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: evil.example" "$URL/healthz")" = "403"
curl -sf -H "Authorization: Bearer $TOKEN" "$URL/v1/server" | rg -q '"ok":true'
curl -sf -H "Authorization: Bearer $TOKEN" "$URL/v1/commands" | rg -q '"commands"'

kill -TERM "$PID"
wait "$PID" || EXIT_CODE=$?
echo "Shutdown exit code: ${EXIT_CODE:-0}"
rm -f "$LOG_FILE"
```

**Expected**:
- Server prints `speckit-rest <version> listening on http://127.0.0.1:<port> (docs: http://127.0.0.1:<port>/docs)` with zero NestJS startup warnings.
- `/healthz` returns `200`, `/docs/` serves offline Scalar UI, unauthenticated `/v1/server` returns `401`, invalid `Host` header returns `403`, authenticated `/v1/server` and `/v1/commands` return `200`.
- `SIGTERM` triggers clean NestJS shutdown hooks without unhandled rejections.

## 4. Invalid Configuration Failure Path

```bash
SPECKIT_REST_PORT=99999 node apps/speckit-rest/dist/main.js
```

**Expected**: Non-zero exit code (`1`) with a concise single-line `error: ...` message on stderr.
