# Contract: Project Groups REST API, Client SDK & MCP Tools

**Feature**: `008-project-groups`  
**Scope**: `apps/speckit-rest`, `packages/client`, `apps/speckit-mcp`  
**Spec**: [spec.md](../spec.md) | **Data Model**: [data-model.md](../data-model.md)

All responses use standard JSON and Spec Kit Studio's structured error envelope `{ "error": { "code": string, "message": string, "details"?: unknown } }`. All mutating routes require `write` scope (or `admin` where noted), are blocked in `--readonly` mode with `403 read_only_mode`, and are denied to `session`-scoped tokens by default.

---

## 1. `speckit-rest` Endpoints (`/v1/groups`)

### 1.1 `GET /v1/groups`

- **Scope**: `read` (also allowed for `session` tokens only if needed — default: denied to project-scoped `session` tokens; allowed for `read`/`write`/`admin`).
- **Response `200 OK`**:
  ```json
  {
    "groupsDir": "/Users/dev/.local/state/speckit-rest/groups",
    "groups": [
      {
        "id": "commerce-platform",
        "name": "Commerce Platform",
        "description": "Storefront + API + shared UI",
        "path": "/Users/dev/.local/state/speckit-rest/groups/commerce-platform",
        "initialized": true,
        "members": [
          {
            "alias": "web",
            "path": "/Users/dev/repos/commerce-web",
            "projectId": "commerce-web",
            "isStandaloneRegistered": true,
            "hasSpecify": true,
            "health": "healthy",
            "addedAt": "2026-12-03T15:00:00.000Z"
          },
          {
            "alias": "shared-ui",
            "path": "/Users/dev/repos/shared-ui",
            "projectId": null,
            "isStandaloneRegistered": false,
            "hasSpecify": false,
            "health": "healthy",
            "addedAt": "2026-12-03T15:01:00.000Z"
          }
        ],
        "createdAt": "2026-12-03T14:55:00.000Z",
        "updatedAt": "2026-12-03T15:01:00.000Z"
      }
    ]
  }
  ```
- **Notes**: Evaluates live link health (`lstat`/`stat`/`access`) and `.specify` presence on read.

### 1.2 `POST /v1/groups`

- **Scope**: `write` (blocked in `--readonly`).
- **Request Body**:
  ```json
  {
    "name": "Commerce Platform",
    "id": "commerce-platform",
    "description": "Optional description"
  }
  ```
  - `name` (required): `1..120` chars.
  - `id` (optional): validated against `PROJECT_ID_RE`; derived from `name` via `sanitizeId` when omitted.
  - `description` (optional): `<= 500` chars.
- **Response `201 Created`**: `{ "group": GroupInfo }`
- **Errors**:
  - `400 bad_request`: invalid `name`, `id`, `description`, or unknown fields.
  - `409 id_conflict`: `id` collides with an existing group OR an existing root/registered project.
  - `503 groups_unconfigured`: server started without `stateDir` or `groupsDir`.
- **Audit**: `group: id, action: "group_create"`.

### 1.3 `GET /v1/groups/:groupId`

- **Scope**: `read`.
- **Response `200 OK`**: `{ "group": GroupInfo }`
- **Errors**: `404 not_found` if unknown group.

### 1.4 `PATCH /v1/groups/:groupId`

- **Scope**: `write` (blocked in `--readonly`).
- **Request Body**: `{ "name"?: string, "description"?: string | null }` (at least one field required; unknown fields rejected).
- **Response `200 OK`**: `{ "group": GroupInfo }`
- **Errors**: `400 bad_request`, `404 not_found`.
- **Audit**: `group: groupId, action: "group_update"`.

### 1.5 `GET /v1/groups/:groupId/deletion-preview`

- **Scope**: `read`.
- **Response `200 OK`**: `{ "preview": GroupDeletionPreview }`
- **Behavior**: Inspects direct entries of `<groupRoot>` using `readdir({ withFileTypes: true })`; separates non-symlink entries (`ownedEntries`) from symlinks (`linkedMembers`), and flags `hasSpecify`.
- **Errors**: `404 not_found`.

### 1.6 `DELETE /v1/groups/:groupId`

- **Scope**: `write` (blocked in `--readonly`).
- **Confirmation**: Requires `{ "confirm": true }` in JSON body OR `?confirm=true` query parameter.
- **Response `200 OK`**:
  ```json
  {
    "deleted": true,
    "groupId": "commerce-platform",
    "unlinkedMembers": ["web", "shared-ui"]
  }
  ```
- **Errors**:
  - `400 confirmation_required`: `confirm !== true`.
  - `404 not_found`: unknown group.
- **Safety Guarantee**: Unlinks every direct symlink inside `<groupRoot>` individually before removing `<groupRoot>`. Never modifies or deletes any linked target directory.
- **Audit**: `group: groupId, action: "group_delete"`.

### 1.7 `POST /v1/groups/:groupId/members`

- **Scope**: `write` (blocked in `--readonly`).
- **Request Body**:
  ```json
  {
    "path": "/Users/dev/repos/commerce-web",
    "alias": "web"
  }
  ```
  - `path` (required): absolute local directory path (supports leading `~`). May or may not contain `.specify/`.
  - `alias` (optional): validated against `GROUP_ALIAS_RE` and reserved denylist; derived from `sanitizeId(basename(realPath))` when omitted.
- **Response `201 Created`**: `{ "group": GroupInfo, "member": GroupMemberInfo }`
- **Errors**:
  - `400 bad_request` / `400 invalid_alias`: invalid path or reserved/unsafe alias.
  - `400 cyclic_member_target`: target is self, ancestor of group/groupsDir/stateDir, or another group folder.
  - `403 path_not_allowed`: target unreadable or disallowed.
  - `404 not_found`: unknown group or target path does not exist.
  - `409 alias_conflict`: alias already used in group or an entry already exists at `<groupRoot>/<alias>`.
  - `409 duplicate_member_target`: same canonical target directory is already linked in this group (includes `existingAlias` in `details`).
  - `422 symlink_not_permitted`: host OS refused symlink creation (`EPERM`/`EACCES`).
- **Audit**: `group: groupId, action: "group_member_link"`.

### 1.8 `PATCH /v1/groups/:groupId/members/:alias`

- **Scope**: `write` (blocked in `--readonly`).
- **Request Body**: `{ "alias"?: string, "path"?: string }` (rename symlink alias and/or relink to a new target path).
- **Response `200 OK`**: `{ "group": GroupInfo, "member": GroupMemberInfo }`
- **Errors**: `400`, `403`, `404`, `409`, `422` (same validation & cycle rules as `POST .../members`, plus `409 unexpected_non_symlink` if old path on disk is not a symlink).
- **Audit**: `group: groupId, action: "group_member_update"`.

### 1.9 `POST /v1/groups/:groupId/members/:alias/repair`

- **Scope**: `write` (blocked in `--readonly`).
- **Purpose**: Recreates a missing or drifted symlink on disk for a persisted member whose `targetPath` still exists and passes validation.
- **Response `200 OK`**: `{ "group": GroupInfo, "member": GroupMemberInfo }`
- **Errors**:
  - `404 not_found`: unknown group or member alias.
  - `409 unexpected_non_symlink`: a real non-symlink file/dir exists at `<groupRoot>/<alias>`.
  - `422 target_missing`: persisted `targetPath` no longer exists (user should relink via `PATCH` or unlink via `DELETE`).
  - `422 symlink_not_permitted`: OS refused symlink creation.
- **Audit**: `group: groupId, action: "group_member_repair"`.

### 1.10 `DELETE /v1/groups/:groupId/members/:alias`

- **Scope**: `write` (blocked in `--readonly`).
- **Response `200 OK`**: `{ "group": GroupInfo, "unlinked": true, "alias": "web" }`
- **Errors**:
  - `404 not_found`: unknown group or member alias.
  - `409 unexpected_non_symlink`: `<groupRoot>/<alias>` is a real directory/file on disk instead of a symlink (refuses to delete user files).
- **Safety Guarantee**: Calls `fs.unlink` strictly on verified symlink; never touches the linked target directory.
- **Audit**: `group: groupId, action: "group_member_unlink"`.

### 1.11 `POST /v1/groups/:groupId/init`

- **Scope**: `write` (blocked in `--readonly`).
- **Request Body** (all optional):
  ```json
  {
    "integration": "agy",
    "script": "sh"
  }
  ```
  - `integration` (optional): `/^[a-z0-9][a-z0-9-]{0,63}$/` (passed via `--integration <slug>`).
  - `script` (optional): `"sh" | "ps" | "py"` (defaults to `"ps"` on win32, `"sh"` otherwise).
- **Execution**: Serialized per `groupId` via `KeyedMutex`; spawns `config.specifyBin` with `["init", "--here", "--force", "--non-interactive", "--ignore-agent-tools", ...]` (`shell: false`, `cwd: groupRootReal`, scrubbed env, `timeoutMs: config.timeoutMs`, `maxOutputBytes: config.maxOutputBytes`).
- **Response `200 OK`**:
  ```json
  {
    "group": GroupInfo,
    "stdout": "...",
    "stderr": ""
  }
  ```
- **Errors**:
  - `400 bad_request`: invalid `integration` or `script`.
  - `404 not_found`: unknown group.
  - `409 already_initialized`: `<groupRoot>/.specify` already exists.
  - `502 init_failed`: `specify init` exited non-zero (includes scrubbed stderr/stdout tail).
  - `503 specify_unavailable`: `specify` binary not found (`ENOENT`).
  - `504 init_timeout`: exceeded `config.timeoutMs`.
- **Audit**: `group: groupId, action: "group_init"`.

---

## 2. Additive Changes to Existing Endpoints

| Endpoint | Change |
| --- | --- |
| `GET /v1/projects` | Additive `groupIds: string[]` on each returned `ProjectInfo` (empty array `[]` when ungrouped). |
| `POST /v1/projects/register` & `POST /v1/projects/validate` | Rejects `id` collision with an existing Project Group (`409 id_conflict`). |
| `GET/PUT/POST /v1/projects/:id/sdd/*`, `/workspaces/*`, `/verify/*`, CLI routes | Automatically resolves initialized groups (`initialized: true`) and healthy `.specify`-bearing group members (`source: "group-member"`). |
| `PATCH /v1/projects/:id/settings` | Rejects `sandbox.isDefaultEnabled: true` or `sandbox.isJobsSandboxed: true` for groups with `422 sandbox_unsupported_for_group`. |
| `GET /v1/openapi.json` | Updated in `apps/speckit-rest/src/openapi.ts` with all `/v1/groups*` paths and schemas. |

---

## 3. Typed Client SDK (`packages/client`)

Add to `BrowserSpecKitRestClient` (and re-export types from `packages/client/src/types.ts` & `browser.ts`):

- `listGroups(): Promise<{ groupsDir: string | null; groups: GroupInfo[] }>`
- `getGroup(groupId: string): Promise<{ group: GroupInfo }>`
- `createGroup(input: { name: string; id?: string; description?: string }): Promise<{ group: GroupInfo }>`
- `updateGroup(groupId: string, patch: { name?: string; description?: string | null }): Promise<{ group: GroupInfo }>`
- `getGroupDeletionPreview(groupId: string): Promise<{ preview: GroupDeletionPreview }>`
- `deleteGroup(groupId: string, opts: { confirm: true }): Promise<{ deleted: true; groupId: string; unlinkedMembers: string[] }>`
- `linkGroupMember(groupId: string, input: { path: string; alias?: string }): Promise<{ group: GroupInfo; member: GroupMemberInfo }>`
- `updateGroupMember(groupId: string, alias: string, patch: { alias?: string; path?: string }): Promise<{ group: GroupInfo; member: GroupMemberInfo }>`
- `repairGroupMember(groupId: string, alias: string): Promise<{ group: GroupInfo; member: GroupMemberInfo }>`
- `unlinkGroupMember(groupId: string, alias: string): Promise<{ group: GroupInfo; unlinked: true; alias: string }>`
- `initGroupSpecify(groupId: string, opts?: { integration?: string; script?: "sh" | "ps" | "py" }): Promise<{ group: GroupInfo; stdout: string; stderr: string }>`

---

## 4. MCP Tools (`apps/speckit-mcp`)

| Tool | Mode | Delegates To |
| --- | --- | --- |
| `speckit_list_groups` | Read | `client.listGroups()` |
| `speckit_get_group` | Read | `client.getGroup(groupId)` |
| `speckit_create_group` | Write (omitted in readonly) | `client.createGroup(...)` |
| `speckit_delete_group` | Write (omitted in readonly) | `client.deleteGroup(groupId, { confirm: true })` |
| `speckit_link_group_member` | Write (omitted in readonly) | `client.linkGroupMember(...)` |
| `speckit_unlink_group_member` | Write (omitted in readonly) | `client.unlinkGroupMember(...)` |
| `speckit_init_group_specify` | Write (omitted in readonly) | `client.initGroupSpecify(...)` |

---

## 5. Verification Matrix (`speckit-rest` & `speckit-mcp`)

| Test ID | Scenario | Expected Result |
| --- | --- | --- |
| **T1** | Create group, restart server with same `stateDir`, list groups | Group root exists (`0700`), `groups.json` (`0600`), persists across restart |
| **T2** | Link registered `.specify` project AND plain non-`.specify` folder into group | Symlinks created inside `<groupRoot>`, `GET /v1/projects` sets `groupIds` on registered project, plain folder appears only inside group with `hasSpecify: false, projectId: null` |
| **T3** | Link unregistered folder that HAS `.specify` into group | `member.hasSpecify: true`, `member.projectId` resolves SDD routes, NOT listed in standalone `GET /v1/projects` |
| **T4** | Link same project into two different groups; unlink from Group A | Both symlinks independent; unlinking from A leaves B and target folder untouched |
| **T5** | Unsafe link attempts: self-link, ancestor dir, another group dir, duplicate target, reserved alias (`.specify`, `specs`, `..`, `.hidden`), colliding alias | Every attempt rejected (`400`/`403`/`409`) with zero symlinks created |
| **T6** | Unlink member; delete group with `confirm: false` vs `confirm: true` (containing `.specify` + owned note + member symlinks) | `confirm: false` -> `400 confirmation_required`; `confirm: true` deletes group root & symlinks while 100% of external member files remain intact |
| **T7** | External drift: delete target dir -> `broken_target`; delete symlink -> `missing_link` -> `POST .../repair` -> `healthy`; replace symlink with real dir -> `unexpected_entry` & `DELETE` refuses (`409`) | Health reported accurately; repair restores link; real directory never destroyed |
| **T8** | `POST /v1/groups/:id/init` using `fake-specify.mjs` (success, already initialized `409`, non-zero exit `502`, timeout `504`) | Success enables SDD routes on group root without disturbing member `.specify`; failures leave group and member symlinks intact |
| **T9** | Read-only mode & scoped tokens (`read`, `write`, `session`) | `read` sees groups; `readonly` blocks all mutations (`403`); `session` token denied `/v1/groups*` |
| **T10** | Audit log JSONL | Records `group_create`, `group_member_link`, `group_init`, `group_member_unlink`, `group_delete` with `group` & `action`, zero secrets |
| **T11** | `apps/speckit-rest/test/drift.test.ts` | Continues passing (`init` remains in `EXCLUDED_COMMANDS`) |
