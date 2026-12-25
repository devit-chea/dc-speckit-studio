# Quickstart Validation Guide: HTTP-Adapter-Agnostic Telemetry & Controller Architecture

**Feature**: `013-agnostic-audit-controllers`  
**Date**: 2026-12-05

Use these checks to verify end-to-end compliance with [spec.md](./spec.md) and [contracts/telemetry-and-http-api.md](./contracts/telemetry-and-http-api.md).

## 1. Static Adapter-Isolation & Rename Verification

Confirm ONLY `bootstrap.ts` and `docs.service.ts` import `fastify` in `apps/speckit-rest/src/`:

```bash
rg -l 'from "fastify"' apps/speckit-rest/src/ | sort
```

**Expected**: Exactly two files:
- `apps/speckit-rest/src/bootstrap.ts`
- `apps/speckit-rest/src/modules/meta/docs.service.ts`

Confirm zero `@Req(` or `@Res(` parameter decorators remain in any controller:

```bash
rg -n "@Req\(|@Res\(" apps/speckit-rest/src/
```

**Expected**: Exit code `1` (zero matches).

Confirm zero legacy `audit` identifiers remain in `speckit-rest`, `@speckit-studio/client`, and docs:

```bash
rg -n -i "auditLog|SPECKIT_REST_AUDIT_LOG|setAuditMeta|AuditService|AuditLifecycleService|common/audit" apps/speckit-rest/ packages/client/ docs/
```

**Expected**: Exit code `1` (zero matches).

## 2. Full Monorepo Build, Typecheck & Deterministic Tests

```bash
pnpm build
pnpm typecheck
pnpm test
```

**Expected**:
- All workspace packages build cleanly (`packages/client`, `apps/speckit-rest`, `apps/speckit-mcp`, `apps/speckit-acp`, `apps/speckit-web`, etc.).
- `pnpm typecheck` passes across the entire monorepo.
- All automated test suites pass, including `apps/speckit-rest/test/telemetry.test.ts` (sandboxed/unsandboxed telemetry, concurrent request isolation, error-path telemetry, `204` telemetry, and out-of-request no-op safety), `test/server.test.ts` (live `@Sse()` streaming + dynamic CLI routes), `test/nest-bootstrap.test.ts` (pre-routing security before `404` + telemetry), and `apps/speckit-mcp/test/*.test.ts`.

## 3. Live Server Smoke Test (Telemetry + SSE + Dynamic CLI + Perimeter)

```bash
TOKEN="smoke-$(openssl rand -hex 24)"
LOG_FILE="$(mktemp)"
TELEM_FILE="$(mktemp)"
rm -f "$TELEM_FILE"

SPECKIT_REST_PORT=0 \
SPECKIT_REST_TOKEN="$TOKEN" \
SPECKIT_REST_TELEMETRY_LOG="$TELEM_FILE" \
SPECKIT_REST_SKIP_VERSION_CHECK=1 \
node apps/speckit-rest/dist/main.js >"$LOG_FILE" 2>&1 &
PID=$!

for _ in $(seq 1 40); do
  URL=$(rg -o "http://127\.0\.0\.1:[0-9]+" "$LOG_FILE" | head -n1 || true)
  [ -n "$URL" ] && break
  sleep 0.2
done

curl -sf "$URL/healthz"                                              # 200 {"ok":true}
curl -sf "$URL/docs/" | rg -q "scalar.js"                            # 200 offline docs
test "$(curl -s -o /dev/null -w '%{http_code}' "$URL/v1/server")" = "401"
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: evil.example" "$URL/v1/nope")" = "403"
curl -sf -H "Authorization: Bearer $TOKEN" "$URL/v1/server" | rg -q '"telemetryLog":true'
curl -sf -H "Authorization: Bearer $TOKEN" "$URL/v1/commands" | rg -q '"commands"'

kill -TERM "$PID"
wait "$PID" || EXIT_CODE=$?

# Verify telemetry JSONL wrote entries (401, 403, 200s) and zero secrets
wc -l "$TELEM_FILE"
! rg -q "$TOKEN" "$TELEM_FILE"
rm -f "$LOG_FILE" "$TELEM_FILE"
```

**Expected**:
- Zero NestJS startup warnings (`WARN`).
- `GET /v1/server` returns `"telemetryLog":true`.
- Telemetry JSONL records each request once (including pre-routing `401` and `403`) with zero token leakage and file mode `0600`.
- Clean `SIGTERM` shutdown.
