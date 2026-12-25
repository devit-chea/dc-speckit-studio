# Interface Contracts: `apps/speckit-erd`, ACP Additive Contract & MCP Tool Routing

**Feature**: `017-erd-persistence-agent-chat`  
**Service Base URL**: `SPECKIT_ERD_URL` (default `http://127.0.0.1:8768`)  
**Authentication**: `Authorization: Bearer <api-key>` (same Studio API-key model; SHA-256 constant-time check; fail-closed on protected `/v1/erd/*` routes; Origin/CSRF check on browser-facing calls).  
**Error Envelope**: Every non-2xx error returns `{ "error": { "code": string, "message": string, "details"?: unknown } }`.

---

## 1. Service Health & Metadata

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/healthz` | Public | Liveness probe (`{ ok: true, service: "speckit-erd", version, dbLocation }`). |
| `GET` | `/v1/erd/info` | Bearer | Authenticated service metadata (`readonly`, `version`, `projectCount`, `conversationCount`). |
| `GET` | `/docs` | Public | Scalar OpenAPI documentation for `speckit-erd`. |

---

## 2. ERD Projects, Schema, Diagrams, Proposals, Snapshots & I/O

Preserves the complete `/v1/erd/*` HTTP contract established in `016-erd-schema-designer` (now backed by `apps/speckit-erd` Drizzle/SQLite instead of `apps/speckit-rest` JSON files):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/erd/projects` | List all ERD projects with counts (`tableCount`, `relationshipCount`, `diagramCount`, `conversationCount`, `workspaceId: "erd:<id>"`, `workspacePath`). |
| `POST` | `/v1/erd/projects` | Create isolated ERD project (`{ name, description?, id? }`). |
| `GET` | `/v1/erd/projects/:projectId` | Get project metadata + sub-diagram list + conversation summary count. |
| `PATCH` | `/v1/erd/projects/:projectId` | Rename / update project description. |
| `POST` | `/v1/erd/projects/:projectId/duplicate` | Deep-clone project schema & sub-diagrams into a new project (conversations are NOT cloned). |
| `DELETE` | `/v1/erd/projects/:projectId?confirm=true` | Delete project and cascade-delete all child rows (`400 confirmation_required` without `confirm=true`). |
| `GET` | `/v1/erd/projects/:projectId/schema` | Return full `CanonicalSchemaDocument` assembled from normalized SQLite tables. |
| `POST` | `/v1/erd/projects/:projectId/schema/operations` | Transactional batch mutations with `expectedRevision` (`409 version_conflict` on mismatch) and `confirm` gate for destructive ops. |
| `GET` | `/v1/erd/projects/:projectId/search` | Indexed SQL search across tables, columns, enums, domains, and notes (`q`, `domainId`, `namespaceId`, `limit`). |
| `GET` | `/v1/erd/projects/:projectId/tables/:tableIdOrName/neighborhood` | 1-hop or 2-hop graph lookup (`?hops=1|2`). |
| `GET` | `/v1/erd/projects/:projectId/diagnostics` | Deterministic schema quality diagnostics. |
| `GET` | `/v1/erd/projects/:projectId/diagrams` | List sub-diagrams. |
| `POST` | `/v1/erd/projects/:projectId/diagrams` | Create sub-diagram. |
| `GET` | `/v1/erd/projects/:projectId/diagrams/:diagramId` | Get sub-diagram with nodes, frames, notes, viewport. |
| `PUT` | `/v1/erd/projects/:projectId/diagrams/:diagramId` | Save sub-diagram layout atomically. |
| `DELETE` | `/v1/erd/projects/:projectId/diagrams/:diagramId` | Delete sub-diagram. |
| `GET` | `/v1/erd/projects/:projectId/proposals` | List Change Proposals (newest first; includes optional `conversationId` & `sessionId`). |
| `POST` | `/v1/erd/projects/:projectId/proposals` | Stage Change Proposal (`{ title, rationale?, operations, conversationId?, sessionId? }`). Never mutates canonical schema. |
| `POST` | `/v1/erd/projects/:projectId/proposals/:proposalId/apply` | Human-gated atomic apply (`expectedRevision`, `selectedOperationIndexes?`, `confirm?`). Returns `{ schema, proposal, inverseOperations }`. |
| `POST` | `/v1/erd/projects/:projectId/proposals/:proposalId/reject` | Mark proposal rejected. |
| `GET` | `/v1/erd/projects/:projectId/snapshots` | List snapshots. |
| `POST` | `/v1/erd/projects/:projectId/snapshots` | Create revision snapshot. |
| `GET` | `/v1/erd/projects/:projectId/snapshots/:snapshotId/diff` | Structural diff between snapshot and current revision (or `?against=<snapshotId>`). |
| `POST` | `/v1/erd/projects/:projectId/snapshots/:snapshotId/restore` | Restore schema from snapshot (`expectedRevision`, `confirm: true`). |
| `POST` | `/v1/erd/projects/:projectId/import` | Offline import (`dbml`, `sql`, `json`) inside a single revisioned transaction. |
| `POST` | `/v1/erd/projects/:projectId/export` | Offline export (`dbml`, `sql`, `markdown`, `json`, `drawio`). |

---

## 3. NEW: Multi-Conversation & Harness Session Persistence Endpoints

All conversation endpoints are strictly scoped to `:projectId`; referencing a `:conversationId` belonging to another project returns `404 conversation_not_found`.

### `GET /v1/erd/projects/:projectId/conversations`
List persisted conversations for one ERD project (newest `lastActivityAt` first).
- Query params: `includeArchived?: boolean` (default `false`), `limit?: number` (1..100, default `50`).
- Response `200`:
  ```json
  {
    "ok": true,
    "conversations": [
      {
        "id": "conv_abc123",
        "projectId": "connect-agent",
        "gatewaySessionId": "sess_xyz",
        "harnessSessionId": "oc_01J...",
        "agentId": "opencode",
        "agentLabel": "OpenCode",
        "title": "Better-Auth authentication schema",
        "defaultScope": "active_diagram",
        "status": "ready",
        "isArchived": false,
        "lastActivityAt": "2026-12-06T07:00:00.000Z",
        "createdAt": "2026-12-06T06:55:00.000Z",
        "updatedAt": "2026-12-06T07:00:00.000Z"
      }
    ]
  }
  ```

### `GET /v1/erd/conversations`
Bulk-list active conversations grouped/flat across all ERD projects for efficient Studio sidebar hydration (1 request instead of N+1).
- Query params: `includeArchived?: boolean` (default `false`), `limitPerProject?: number` (1..50, default `20`).
- Response `200`: `{ ok: true, conversations: ErdConversationSummary[] }`.

### `POST /v1/erd/projects/:projectId/conversations`
Create (or upsert by `gatewaySessionId`) an ERD conversation record.
- Body:
  ```json
  {
    "title": "New Chat",
    "defaultScope": "active_diagram",
    "gatewaySessionId": "sess_xyz",
    "harnessSessionId": "oc_01J...",
    "agentId": "opencode",
    "agentLabel": "OpenCode",
    "status": "ready"
  }
  ```
  All fields optional; defaults to `title: "New Chat"`, `defaultScope: "active_diagram"`, `status: "draft"`.
- Response `201`: `{ ok: true, conversation: ErdConversationSummary }`.

### `PATCH /v1/erd/projects/:projectId/conversations/:conversationId`
Update title, harness/gateway session bindings, default scope, status, `isArchived`, or `lastActivityAt`.
- Used automatically when:
  - A draft conversation starts a gateway session (`gatewaySessionId`, `harnessSessionId`, `agentId`, `agentLabel`, `status: "ready"`).
  - A harness reports an auto-generated/native title or completes a turn (`title`, `lastActivityAt`).
  - A reopened/restored session receives a new `gatewaySessionId` while keeping the same `harnessSessionId`.
  - A user renames or archives the conversation.
- Response `200`: `{ ok: true, conversation: ErdConversationSummary }`.

### `DELETE /v1/erd/projects/:projectId/conversations/:conversationId?confirm=true`
Delete a persisted ERD conversation record.
- Requires `confirm=true` when the conversation has a bound `gatewaySessionId` or `harnessSessionId` (`400 confirmation_required` otherwise).
- Response `200`: `{ ok: true, deletedId: string }`.

---

## 4. Additive ACP Gateway Contract (`apps/speckit-acp`)

1. **`SessionSummary` additive field**:
   - Add optional `agentSessionId?: string | null` to `SessionSummary` (populated from `SessionRow.agentSessionId` and live `AgentSession.agentSessionId()`).
2. **`POST /v1/acp/sessions` additive field (`restoreAgentSessionId`)**:
   - Optional `restoreAgentSessionId?: string` (1..256 chars): when supplied alongside `agentId` and `projectId`, `speckit-acp` launches the harness in `restore` mode using `session/load` / `session/resume` against that exact harness agent session ID (enabling recovery directly from `erd_conversations.harness_session_id` even if `speckit-acp`'s local SQLite registry was cleared).
3. **Direct ERD Workspace Resolution**:
   - Add `erdUrl: string` (`SPECKIT_ERD_URL`, default `http://127.0.0.1:8768`) to `GatewayConfig`.
   - `RestProjectResolver` fetches ERD project workspaces directly from `GET ${erdUrl}/v1/erd/projects` (non-fatal if `speckit-erd` is offline) and maps each entry to `{ id: "erd:<project.id>", path: project.workspacePath, kind: "erd" }`.
   - When spawning `speckit-mcp` for agent sessions, `speckit-acp` forwards `SPECKIT_ERD_URL` alongside `SPECKIT_REST_URL`.

---

## 5. Typed Client SDK (`packages/client`) & MCP (`apps/speckit-mcp`)

- **`packages/client`**:
  - Export `BrowserErdClient` (browser-safe, accepts `{ baseUrl, apiKey, fetch? }`) and Node `ErdClient` (extends `BrowserErdClient`, adds `apiKeyFile` resolution), covering all `/v1/erd/*` project, schema, diagram, proposal, snapshot, import/export, and conversation endpoints.
  - Keep existing `Erd*` types exported from `@speckit-studio/client` and `@speckit-studio/client/browser`, adding `ErdConversationSummary`, `CreateErdConversationInput`, `UpdateErdConversationInput`, and `ErdServerInfo`.
- **`apps/speckit-mcp`**:
  - Add `erdUrl` (`SPECKIT_ERD_URL`, default `http://127.0.0.1:8768`, CLI flag `--erd-url`) to `loadMcpConfig`.
  - Instantiate `ErdClient` pointed at `cfg.erdUrl` and pass it to `registerErdTools(server, erdClient, cfg.readonly)`.
  - Extend `erd_propose_changes` optional input schema with `conversationId?: string` so agents can tag proposals to the active ERD conversation.
