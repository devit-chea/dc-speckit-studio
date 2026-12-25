# Contract: Group Agent Sessions (`speckit-acp`) & Web Workspace (`speckit-web`)

**Feature**: `008-project-groups`  
**Scope**: `apps/speckit-acp`, `apps/speckit-web`  
**Spec**: [spec.md](../spec.md) | **REST Contract**: [groups-rest-api.md](./groups-rest-api.md)

---

## 1. `apps/speckit-acp` Gateway Contract

### 1.1 Workspace Resolution (`RestProjectResolver`)

`ProjectRef` is extended additively:

```ts
export type WorkspaceKind = "project" | "group";

export interface ProjectRef {
  id: string;
  path: string;
  kind: WorkspaceKind;
  settings?: { sandbox: ProjectSandboxSettings };
}
```

`RestProjectResolver.listVisible(token)` fetches `GET /v1/projects` and `GET /v1/groups` in parallel:
- Every item from `/v1/projects` maps to `{ id, path, kind: "project" }`.
- Every item from `/v1/groups` maps to `{ id, path, kind: "group" }` (regardless of `initialized` status, so groups without `.specify/` can run agent sessions immediately).
- Every healthy member with `hasSpecify === true && projectId !== null && !isStandaloneRegistered` maps to `{ id: member.projectId, path: member.path, kind: "project" }` so users can also open member-specific chats.
- Cache TTL remains 5 seconds per bearer token, with miss-triggered fresh refetch preserved.

### 1.2 Session Creation & Fail-Closed Sandbox Guard (`POST /v1/acp/sessions`)

- Request payload stays unchanged: `{ agentId, projectId, withSpeckitTools?, sandbox?, launchOptions?, initialModeId?, initialConfigOptions? }`.
- When `project = await deps.projects.resolve(token, projectId)` resolves with `project.kind === "group"`:
  1. **Fail-Closed Sandbox Check (FR-010)**: If `body.sandbox !== undefined`, IMMEDIATELY reject with:
     - HTTP `422 Unprocessable Entity`
     - Body:
       ```json
       {
         "error": {
           "code": "sandbox_unsupported_for_group",
           "message": "Docker Sandbox is not supported for Project Groups yet. Start a host session instead."
         }
       }
       ```
     - MUST NEVER ignore `body.sandbox` or silently start a host session.
  2. **Host Session Launch**: Starts the agent with `cwd = project.path` (`<groupsDir>/<groupId>`), `projectId = project.id`, `workspaceKind = "group"`, injecting host `speckit-mcp` when `withSpeckitTools !== false`.
- `SessionSummary` adds `workspaceKind: "project" | "group"` (additive field, default `"project"`).

### 1.3 Session Listing & Reopen

- `GET /v1/acp/sessions?projectId=<groupId>` returns persisted sessions for that group.
- `GET /v1/acp/sessions` (no query param) includes live group sessions alongside live project sessions for sidebar busy indicators.
- `POST /v1/acp/sessions/:id/reopen` resolves the group via `RestProjectResolver`, verifies `project.path === row.cwd && fs.existsSync(row.cwd)` (`409 project_folder_missing` if deleted), and reopens in host mode.

---

## 2. `apps/speckit-web` Routing & UI Contract

### 2.1 Hash Routes (`apps/speckit-web/src/routes.ts`)

```ts
export const GROUP_SECTIONS = ["agent", "members", "specs", "workspaces", "config", "cli"] as const;
export type GroupSection = (typeof GROUP_SECTIONS)[number];

export type AppRoute =
  | { page: "detail"; projectId: string | null; section: ProjectSection; sessionId?: string }
  | { page: "focus"; projectId: string; doc?: WorkspaceDoc }
  | { page: "group"; groupId: string; section: GroupSection; sessionId?: string }
  | { page: "group-focus"; groupId: string; doc?: WorkspaceDoc }
  | { page: "sandbox"; section: SandboxSection };
```

- `#/groups/:groupId` → Group Agent Chat (`section: "agent"`, working directory = group root).
- `#/groups/:groupId/sessions/:sessionId` → Specific persisted group agent session.
- `#/groups/:groupId/members` → Group Members & Settings panel (link/relink/repair/unlink members, link health badges, group `.specify` initialization card, rename, delete).
- `#/groups/:groupId/specs` | `workspaces` | `config` | `cli` →
  - When `group.initialized === true`: reuses the exact existing `SpecsEditorPanel`, `WorkspacesPanel`, `ConfigPanel`, `CliExplorerPanel` scoped to `groupId`.
  - When `group.initialized === false`: displays an Astryx `EmptyState` explaining that group-level `.specify` is optional and not yet initialized, with an accessible 1-click **"Initialize `.specify`"** button (disabled with tooltip in read-only mode).
- `#/groups/:groupId/focus` → Reuses `ProjectFocusPage` scoped to `groupId` when `group.initialized === true`.

### 2.2 Sidebar Navigation (`AppSideNav` & `GroupNavItem`)

Built exclusively with `@astryxdesign/core` components (`SideNavSection`, `SideNavItem`, `Badge`, `StatusDot`, `DropdownMenu`, `IconButton`, `Dialog`, `Banner`, `EmptyState`, `Text`, `Button`) and Astryx tokens (no hardcoded colors/spacing):

1. **Groups Section** (with `+` **New group** button, hidden/disabled in read-only mode):
   - Each group renders a collapsible `GroupNavItem`:
     - Shows group `name`, busy `StatusDot` when a group agent is running, subtle `.specify` badge when `initialized === true`, warning badge/text when any member has `health !== "healthy"`, `+` New group chat button, and `DropdownMenu` (`Manage members`, `Initialize .specify` when uninitialized, `Focus Workspace` when initialized, `Rename group`, `Delete group`).
     - Expanded children:
       - Group's own agent sessions (reusing `ProjectSessionNavItems`).
       - Linked member projects (`GroupMemberNavItem`):
         - Healthy member with `.specify` (`member.projectId !== null`): clicking opens `#/projects/:memberProjectId` (its own independent SDD + Agent workspace), with subtle `.specify` cue.
         - Healthy member without `.specify` (`!member.hasSpecify`): clicking opens `#/groups/:groupId/members` (highlighting that member's path and actions).
         - Unhealthy member (`broken_target`, `missing_link`, `inaccessible`, `drifted_link`, `unexpected_entry`): renders both semantic `StatusDot`/`Badge` AND accessible text label (never color alone) linking straight to recovery actions in `#/groups/:groupId/members`.
2. **Projects Section** (Ungrouped Projects — FR-004 / Q1 Option C):
   - Renders `projects.filter((p) => !p.groupIds || p.groupIds.length === 0)`.
   - Grouped projects disappear from the top-level **Projects** list and live cleanly under their group(s); unlinking a standalone-registered project from its last group restores it automatically to **Projects**.
3. **Workflow / Repository Nav**:
   - When viewing a Group (`route.page === "group"`), Workflow includes `Agent`, `Members`, `Specs & Scripts`, `Bugs & Assessments` (and Repository includes `Config & Hooks`, `CLI Explorer`), keeping navigation consistent with single projects.

### 2.3 Dialogs & User Flows

- **Create Group Dialog (`CreateGroupDialog`)**:
  - Labelled inputs: Group Name (required), Group ID (auto-derived preview, editable), Description (optional), and checkbox/switch **"Initialize `.specify` in group root"** (unchecked by default; when checked, reveals optional Spec Kit integration selector).
  - Submit chains `client.createGroup(...)`, then if toggle checked, `client.initGroupSpecify(...)`. If `init` fails, keeps the newly created group open and surfaces an inline `Banner` with the error and a **Retry initialization** button.
- **Link Member Dialog (`LinkMemberDialog`)**:
  - Reuses existing `useFolderListing`, `FolderBrowser`, and native `client.pickFolder` (without requiring `.specify/`!).
  - Shows `.specify` indicator badge on folders that have `.specify/` as helpful context, plus an editable **Alias** input (defaulting to folder basename) and inline validation errors for collisions/cycles/reserved aliases.
  - Also offers a quick-pick list of existing registered Studio projects so users can link an already-added project in 1 click.
- **Delete Group Dialog (`DeleteGroupDialog`)**:
  - Calls `client.getGroupDeletionPreview(groupId)` on open.
  - Explicitly states: *"Linked project folders on disk will NOT be deleted — only symlinks inside this group folder are removed."*
  - Lists any `ownedEntries` (highlighting `.specify/` if present) that WILL be deleted from the managed group root.
  - Requires explicit confirmation action (confirm button sends `confirm: true`).
- **Composer Sandbox Toggle (`resolveSandboxToggleState`)**:
  - For groups (`isGroup: true`), toggle renders disabled (`isEnabled: false, isDisabled: true`) with accessible helper text: `"Docker Sandbox is not supported for Project Groups yet. Sessions run on the host."`.
- **Command Palette (`⌘K`)**:
  - Includes Project Groups alongside Projects for instant keyboard jumping.
- **Accessibility**:
  - All dialogs, menus, switches, and inputs have explicit labels, inline errors, keyboard operability (`Esc`, `Tab`, `Enter`), and WCAG AA contrast; health/status states always pair iconography with text.

---

## 3. Verification Matrix (`speckit-acp` & `speckit-web`)

| Test ID | Scenario | Expected Result |
| --- | --- | --- |
| **A1** | `POST /v1/acp/sessions` targeting a group without `.specify/` using `fake-agent.mjs` | Session starts (`201`) with `cwd === group.path`, `workspaceKind: "group"`, can read/edit files across symlinked sub-projects |
| **A2** | `POST /v1/acp/sessions` targeting a group WITH `sandbox: { mode: "shared" }` or `"clone"` | Fails closed with `422 sandbox_unsupported_for_group`; zero agent/sandbox processes spawned |
| **A3** | Reopen persisted group session after gateway restart (Drizzle `0004` migration applied) | Session resumes with `workspaceKind: "group"` and verified `cwd` |
| **A4** | Migration `0004_group_sessions.sql` + `0004_group_sessions.down.sql` round-trip | Existing sessions receive `workspace_kind = 'project'`; down script cleanly reverts column |
| **W1** | Route parsing & hash building (`routes.test.ts`) for `#/groups/:id`, `#/groups/:id/members`, `#/groups/:id/sessions/:sid`, `#/groups/:id/focus` | Exact round-trip with URL encoding preserved |
| **W2** | `resolveSandboxToggleState({ ..., isGroup: true })` | Returns `isVisible: true, isEnabled: false, isDisabled: true` with explicit `disabledReason` |
| **W3** | Sidebar filtering (Q1 Option C): project linked to group vs unlinked | Grouped project hidden from ungrouped **Projects**, visible under its **Group**; unlinking from last group restores it to **Projects** |
| **W4** | Group without `.specify` vs with `.specify` | Uninitialized group shows Agent + Members + Initialize `.specify` CTA; initialized group unlocks SDD & Focus Workspace without mixing member specs |
| **W5** | Unhealthy member badges (`broken_target`, `missing_link`, `inaccessible`) & Delete Group confirmation dialog | Displays text + semantic indicator (never color alone); delete preview lists owned entries and reassures external targets are untouched |
