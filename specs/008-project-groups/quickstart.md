# Quickstart Validation Guide: Project Groups (Virtual Monorepo Workspaces)

**Feature**: `008-project-groups`  
**Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Contracts**: [REST API](./contracts/groups-rest-api.md), [ACP & UI](./contracts/groups-acp-and-ui.md)

Use this guide after implementation to verify Project Groups end-to-end across `speckit-rest`, `speckit-acp`, `speckit-mcp`, and `speckit-web`.

---

## Prerequisites

- Node.js `>= 22` and `pnpm` installed
- Dependencies installed and workspace built:
  ```bash
  pnpm install
  pnpm typecheck
  pnpm build
  ```
- Optional (for live `.specify` initialization smoke test): `specify` CLI installed on `PATH` (`specify version --json`). Automated tests use `apps/speckit-rest/test/fixtures/fake-specify.mjs` and require no live CLI or network access.

---

## 1. Automated Verification Ladder

Run the full deterministic verification suite (Constitution Principle III):

```bash
pnpm typecheck
pnpm build
pnpm test
```

Targeted package suites covering the test matrices in [groups-rest-api.md](./contracts/groups-rest-api.md#5-verification-matrix-speckit-rest--speckit-mcp) and [groups-acp-and-ui.md](./contracts/groups-acp-and-ui.md#3-verification-matrix-speckit-acp--speckit-web):

```bash
pnpm --filter @speckit-studio/rest test        # Includes drift.test.ts + T1–T11
pnpm --filter @speckit-studio/acp test         # Includes Drizzle migration 0004 + A1–A4
pnpm --filter @speckit-studio/mcp test         # Includes group MCP tools (read & readonly)
pnpm --filter @speckit-studio/web test         # Includes routes + sidebar + sandbox toggle (W1–W5)
```

---

## 2. Local End-to-End Smoke Test

### Step 1: Prepare Two Sample Local Repositories

Create two temporary repositories—one with `.specify/` and one plain repository without `.specify/`:

```bash
TMP_REPOS="$(mktemp -d)"
mkdir -p "$TMP_REPOS/api-service/.specify/memory" "$TMP_REPOS/shared-ui/src"
echo "# API Constitution" > "$TMP_REPOS/api-service/.specify/memory/constitution.md"
echo "export const button = 'ok';" > "$TMP_REPOS/shared-ui/src/index.ts"
```

### Step 2: Start Studio Services Locally

Run with isolated local state directories (or start the full stack with `pnpm start` / `pnpm pm2:start`):

```bash
TMP_STATE="$(mktemp -d)"
node apps/speckit-rest/dist/cli.js --state-dir "$TMP_STATE" --audit-log "$TMP_STATE/audit.jsonl" &
REST_PID=$!
node apps/speckit-acp/dist/cli.js --state-dir "$TMP_STATE" &
ACP_PID=$!
TOKEN="$(cat ~/.local/state/speckit-rest/token)"
```

*(Note: when both services point at `--state-dir "$TMP_STATE"`, `sessions.db`, `projects.json`, `groups.json`, and `groups/` live side by side inside `$TMP_STATE`.)*

### Step 3: Validate REST Group Lifecycle, Symlinks & Optional `.specify`

1. **Create a Project Group** (without `.specify` initially):
   ```bash
   curl -sf -X POST http://127.0.0.1:8765/v1/groups \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"name":"Commerce Stack","description":"API + Shared UI"}' | jq .
   ```
   **Expected**: `201 Created`, `group.id === "commerce-stack"`, `group.initialized === false`, and `$TMP_STATE/groups/commerce-stack` exists on disk with mode `0700`.

2. **Link both repositories** (one with `.specify`, one without):
   ```bash
   curl -sf -X POST http://127.0.0.1:8765/v1/groups/commerce-stack/members \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d "{\"path\":\"$TMP_REPOS/api-service\",\"alias\":\"api\"}" | jq .

   curl -sf -X POST http://127.0.0.1:8765/v1/groups/commerce-stack/members \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d "{\"path\":\"$TMP_REPOS/shared-ui\",\"alias\":\"ui\"}" | jq .
   ```
   **Expected**:
   - Symlinks `$TMP_STATE/groups/commerce-stack/api` and `ui` point to the canonical targets.
   - `api` reports `hasSpecify: true`, `health: "healthy"`, non-null `projectId`.
   - `ui` reports `hasSpecify: false`, `health: "healthy"`, `projectId: null`.

3. **Verify cycle/safety rejection**:
   ```bash
   curl -s -X POST http://127.0.0.1:8765/v1/groups/commerce-stack/members \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d "{\"path\":\"$TMP_STATE/groups/commerce-stack\",\"alias\":\"loop\"}" | jq .
   ```
   **Expected**: `400 cyclic_member_target` (zero symlink created).

4. **Initialize group-level `.specify` on demand**:
   ```bash
   curl -sf -X POST http://127.0.0.1:8765/v1/groups/commerce-stack/init \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{}' | jq '.group | {id, initialized}'
   ```
   **Expected**: `initialized: true`; `GET /v1/projects/commerce-stack/sdd/status` succeeds independently of `api-service`'s own `.specify`.

### Step 4: Validate ACP Fail-Closed Sandbox & Host Group Session

1. **Confirm Docker Sandbox fails closed for groups**:
   ```bash
   curl -s -X POST http://127.0.0.1:8766/v1/acp/sessions \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"agentId":"claude","projectId":"commerce-stack","sandbox":{"mode":"shared"}}' | jq .
   ```
   **Expected**: HTTP `422` with `error.code === "sandbox_unsupported_for_group"`.

2. **Start a host-mode agent session on the group** via the Web Dashboard (`pnpm dev:web` -> `http://127.0.0.1:5173/#/groups/commerce-stack`):
   - Verify **Commerce Stack** appears under **Groups** in the sidebar with nested members `api` and `ui`.
   - Verify any already-registered project linked into `Commerce Stack` is hidden from the ungrouped **Projects** list (and reappears if unlinked from its last group).
   - Verify the composer's **Run in sandbox** toggle is visibly disabled with explanation text.
   - Ask the agent to read files under both `api/` and `ui/` and write a small change; confirm edits land directly in `$TMP_REPOS/shared-ui/`.

### Step 5: Validate Broken Link Recovery & Safe Deletion

1. Move `$TMP_REPOS/shared-ui` externally and reload the group page -> verify `ui` displays **Missing target** (`broken_target`) with both icon and text, while `api` stays healthy.
2. Open **Delete group** -> verify preview lists owned entries (including `.specify`) and states external repos will not be deleted. Confirm deletion (`confirm: true`).
3. Verify `$TMP_STATE/groups/commerce-stack` is removed while `$TMP_REPOS/api-service` and `$TMP_REPOS/shared-ui` remain 100% intact.
4. Inspect `$TMP_STATE/audit.jsonl` -> verify structured entries for `group_create`, `group_member_link`, `group_init`, and `group_delete` without secrets.

### Cleanup

```bash
kill "$REST_PID" "$ACP_PID" 2>/dev/null || true
rm -rf "$TMP_REPOS" "$TMP_STATE"
```
