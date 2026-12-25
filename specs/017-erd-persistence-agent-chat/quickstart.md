# Quickstart & Validation Guide: ERD Relational Persistence & Multi-Conversation Agent Composer

**Feature**: `017-erd-persistence-agent-chat`

---

## 1. Prerequisites

- Node.js `>= 22` (`better-sqlite3` native binding used by `apps/speckit-acp` and `apps/speckit-erd`)
- `pnpm` (`12.x`)
- Workspace installed (`pnpm install`)

---

## 2. Running Locally

### Development Mode (All Services)
```bash
pnpm dev
```
Starts:
- `speckit-rest` on `http://127.0.0.1:8765`
- `speckit-acp` on `http://127.0.0.1:8766`
- `speckit-sandbox` on `http://127.0.0.1:8767`
- `speckit-erd` on `http://127.0.0.1:8768` (Swagger/Scalar docs at `http://127.0.0.1:8768/docs`)
- `speckit-web` on `http://127.0.0.1:5173` (proxies `/v1/erd`, `/v1/acp`, `/v1/sandbox`, `/v1`)

### Standalone `speckit-erd` Service
```bash
pnpm dev:erd
# Or production build:
pnpm build && pnpm start:erd
```
Environment variables (all optional with safe defaults):
- `SPECKIT_ERD_HOST` (default `127.0.0.1`)
- `SPECKIT_ERD_PORT` (default `8768`)
- `SPECKIT_ERD_STATE_DIR` (default `$XDG_STATE_HOME/speckit-erd` or `~/.local/state/speckit-erd`; stores `erd.db` and `workspaces/`)
- `SPECKIT_ERD_API_KEY` / `SPECKIT_ERD_API_KEY_FILE` (falls back to `SPECKIT_REST_API_KEY` / `$XDG_STATE_HOME/speckit-rest/api-key`)
- `SPECKIT_ERD_READONLY` (`true` | `false`, default `false`)

---

## 3. Automated Verification Ladder

```bash
# 1. Typecheck across entire monorepo (including new apps/speckit-erd)
pnpm typecheck

# 2. Unit & integration tests (in-memory SQLite + fake ACP harness; zero network)
pnpm --filter speckit-erd test
pnpm --filter @speckit-studio/client test
pnpm --filter speckit-acp test
pnpm --filter speckit-mcp test
pnpm --filter speckit-rest test
pnpm --filter speckit-web test

# 3. Full workspace build
pnpm build
```

---

## 4. End-to-End Validation Scenarios

### Scenario A — Relational Persistence Across Restart (US3)
1. Open Studio Web (`http://127.0.0.1:5173`), navigate to **ERD Designer**, and create project **"Billing Core"**.
2. Add two domains (`Accounts`, `Invoices`), four tables with PK/FK columns, a sticky note, and arrange them on the canvas.
3. Restart `speckit-erd` (`Ctrl+C` and `pnpm dev:erd`) and hard-refresh the browser.
4. **Expected**: All domains, tables, columns, relationships, canvas positions, and notes load identically from `erd.db`.

### Scenario B — Multiple Conversations & Harness Session ID Persistence (US1 + US2)
1. Open **"Billing Core"** → click **AI Agent** tab.
2. Verify Studio's full **Agent Composer** appears (harness picker, model/mode selector, stop button, image button) alongside the ERD Context Scope toggle and Prompt Starters.
3. Start Conversation 1 (`"Design authentication tables like better-auth"`):
   - **Expected**: Rich formatted Markdown tables/headings render (no raw `|---|` or `###`), clickable `Jump: user` / `Jump: session` buttons appear, and a Change Proposal stages automatically.
   - Verify via `GET /v1/erd/projects/billing-core/conversations` that both `gatewaySessionId` and `harnessSessionId` are persisted in SQLite.
4. Click **New Chat** (from either the AI Agent tab header or the left sidebar under **Billing Core**) to start Conversation 2 (`"Audit missing indexes"`).
5. Refresh the browser and restart `speckit-erd`.
6. **Expected**: Both Conversation 1 and Conversation 2 appear nested under **Billing Core** in the left sidebar and in the AI Agent conversation selector. Clicking Conversation 1 reloads/reopens its exact saved harness session.

### Scenario C — Strict Cross-Project Isolation (US2 + US4)
1. Create a second ERD project **"Analytics Warehouse"** and start a conversation there.
2. Switch back to **"Billing Core"**.
3. **Expected**: Only "Billing Core" conversations appear in its sidebar tree and AI Agent tab; querying Conversation 1 under `Analytics Warehouse` via HTTP returns `404`.

### Scenario D — Independent ERD Server URL in Settings (Q3: B)
1. Open **Settings → Connection**.
2. Verify the **ERD Server URL** input is present alongside Server URL, ACP Gateway URL, and Sandbox Server URL.
3. Point it to `http://127.0.0.1:8768` (or leave blank for same-origin proxy), save, and verify ERD projects and conversations load cleanly.
