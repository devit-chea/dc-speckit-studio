# Interface Contracts: REST API, Client SDK, MCP & UI

**Feature**: `023-group-workspace-skill`  
**Date**: 2026-12-11

## 1. REST API Contract (`apps/speckit-rest`)

All changes are strictly additive on `/v1/groups*` and preserve existing response shapes and error envelopes (`{ error: { code, message, details? } }`).

### 1.1 Extended `GroupInfo` Response Shape

Returned by:
- `GET /v1/groups` (`groups[]`)
- `GET /v1/groups/:groupId` (`group`)
- `POST /v1/groups` (`group`)
- `PATCH /v1/groups/:groupId` (`group`)
- `POST /v1/groups/:groupId/members` (`group`)
- `PATCH /v1/groups/:groupId/members/:alias` (`group`)
- `POST /v1/groups/:groupId/members/:alias/repair` (`group`)
- `DELETE /v1/groups/:groupId/members/:alias` (`group`)
- `POST /v1/groups/:groupId/init` (`group`)
- `POST /v1/groups/:groupId/skill/sync` (`group`)

```json
{
  "id": "commerce-platform",
  "name": "Commerce Platform",
  "path": "/Users/dev/.local/state/speckit-rest/groups/commerce-platform",
  "initialized": false,
  "members": [
    {
      "alias": "api",
      "path": "/Users/dev/repos/commerce-api",
      "projectId": null,
      "isStandaloneRegistered": false,
      "hasSpecify": false,
      "health": "healthy",
      "addedAt": "2026-12-11T06:00:00.000Z"
    }
  ],
  "skill": {
    "name": "project-group-workspace",
    "version": "1.0.0",
    "status": "synced",
    "paths": [
      ".agents/skills/project-group-workspace",
      ".claude/skills/project-group-workspace"
    ],
    "catalogUri": "skill://project-group-workspace/SKILL.md",
    "lastSyncedAt": "2026-12-11T06:00:00.123Z"
  },
  "createdAt": "2026-12-11T06:00:00.000Z",
  "updatedAt": "2026-12-11T06:00:00.123Z"
}
```

### 1.2 Extended `GET /v1/groups/:groupId/deletion-preview`

```json
{
  "ok": true,
  "preview": {
    "groupId": "commerce-platform",
    "groupPath": "/Users/dev/.local/state/speckit-rest/groups/commerce-platform",
    "hasSpecify": false,
    "ownedEntries": [],
    "managedEntries": [
      { "name": ".agents/skills/project-group-workspace", "kind": "directory" },
      { "name": ".claude/skills/project-group-workspace", "kind": "directory" }
    ],
    "linkedMembers": [
      { "alias": "api", "path": "/Users/dev/repos/commerce-api" }
    ]
  }
}
```

- When user-created files exist inside `.agents` or `.claude` (e.g., `.agents/skills/team-guide`), those non-managed entries appear in `ownedEntries`, while the Studio-managed skill directory appears in `managedEntries`.

### 1.3 New Endpoint: `POST /v1/groups/:groupId/skill/sync`

Synchronizes or repairs the Studio-managed Group Workspace Agent Skill and its live `references/members.md` on disk for `:groupId`.

- **Auth & Guards**: Protected by API key auth + `@Mutating()` (blocked in read-only mode with `403 readonly`) + `@TelemetryMeta({ action: "group_skill_sync" })`.
- **Concurrency**: Serialized per group via `KeyedMutex` (`group:${groupId}`).
- **Request Body**: Empty / optional `{}`.
- **Success Response (`200 OK`)**:
  ```json
  {
    "ok": true,
    "group": { "...GroupInfo with skill.status === 'synced'" }
  }
  ```
- **Error Responses**:
  - `403 readonly` — Server is running in read-only mode.
  - `404 not_found` — Unknown `groupId`.
  - `409 unexpected_skill_entry` — A managed skill path component on disk is a symbolic link or unexpected non-directory entry (fail closed; never follows symlinks).
  - `422 skill_sync_failed` — Filesystem permissions or I/O error prevented updating managed skill files.
  - `503 groups_unconfigured` — Groups storage directory is not configured.

### 1.4 OpenAPI Contract (`apps/speckit-rest/src/modules/meta/openapi-paths.ts`)

Add path entry `/v1/groups/{groupId}/skill/sync` (`operationId: "groups.syncSkill"`, `tags: ["groups"]`, `"x-speckit-risk": "write"`) and document `skill` / `managedEntries` in existing group operation summaries.

---

## 2. Typed Client SDK Contract (`packages/client`)

### `packages/client/src/types.ts`

```ts
export type GroupSkillStatus = "synced" | "missing" | "outdated" | "error";

export interface GroupSkillInfo {
  name: string;
  version: string;
  status: GroupSkillStatus;
  message?: string;
  paths: string[];
  catalogUri: string;
  lastSyncedAt?: string;
}

// Additive field on GroupInfo:
//   skill?: GroupSkillInfo; (always populated by updated speckit-rest)
// Additive field on GroupDeletionPreview:
//   managedEntries?: GroupOwnedEntry[]; (always populated by updated speckit-rest)
```

### `packages/client/src/browser.ts` (`BrowserSpecKitRestClient`, inherited by `SpecKitRestClient`)

```ts
syncGroupSkill(groupId: string): Promise<{ ok: true; group: GroupInfo }> {
  return this.request<{ ok: true; group: GroupInfo }>(
    "POST",
    `/v1/groups/${enc(groupId)}/skill/sync`,
  );
}
```

---

## 3. MCP Server Contract (`apps/speckit-mcp`)

### 3.1 Bundled Agent Skill Resources (auto-registered via `registerSkillResources`)

Bundled directory: `apps/speckit-mcp/skills/project-group-workspace/`

- `skill://index.json` includes `project-group-workspace` with frontmatter metadata and resource URIs.
- `skill://project-group-workspace/SKILL.md` (`text/markdown`) — Primary Agent Skill instructions (parity-tested against `speckit-rest` static skill content).
- `skill://project-group-workspace/references/symlink-playbook.md` (`text/markdown`) — Detailed file browsing, search, shell script inspection, and resolved-directory command execution playbook.
- Server `instructions` automatically advertise `skill://project-group-workspace/SKILL.md` via `buildSkillsServerInstructions`.

### 3.2 MCP Group Tools

- Existing `speckit_list_groups` and `speckit_get_group` tool descriptions reference `skill://project-group-workspace/SKILL.md`.
- New write tool (registered only when `!readonly`):
  - **Name**: `speckit_sync_group_skill`
  - **Input Schema**: `{ groupId: z.string().min(1) }`
  - **Annotations**: `WRITE_ANNOTATIONS` (`readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`)
  - **Behavior**: Calls `client.syncGroupSkill(groupId)` and returns `{ ok: true, group }`.

---

## 4. Web UI Contract (`apps/speckit-web`)

All components MUST use Astryx (`@astryxdesign/core`) primitives and design tokens, satisfying WCAG AA accessibility (status never conveyed by color alone).

### 4.1 Group Skill Status & Sync Control (`GroupMembersPanel` & `GroupMembersCanvasTab`)

- Displays the group's managed Agent Skill status (`group.skill`):
  - `synced`: `StatusDot` (`success`) + `Badge` (`"Agent skill synced"`) + concise explanation that agents are taught symlinked browsing, shell script inspection, and resolved-directory command execution + secondary `"Refresh skill"` button (hidden or disabled in read-only mode).
  - `missing` / `outdated`: `StatusDot` (`warning`) + `Badge` (`"Skill missing"` / `"Skill outdated"`) + `group.skill.message` + primary `"Sync skill"` button (disabled in read-only mode).
  - `error`: `StatusDot` (`error`) + `Badge` (`"Skill error"`) + `group.skill.message` + primary `"Retry sync"` button (disabled in read-only mode).

### 4.2 Group Deletion Dialog (`DeleteGroupDialog`)

- Renders the warning `Banner` (`status="warning"`) ONLY when `preview.ownedEntries.length > 0` (user-owned files or `.specify/`).
- When `preview.ownedEntries.length === 0`, renders calm neutral text stating no user-owned files will be lost.
- When `(preview.managedEntries?.length ?? 0) > 0`, renders a calm supporting note explaining that Studio-managed agent skill files inside the group folder will be removed automatically.
