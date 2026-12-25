# UI, Routing, Accessibility & Documentation Contract: Rename Focus to Spaces

**Feature**: `020-rename-focus-to-spaces` | **Date**: 2026-12-07

No REST HTTP endpoints, ACP gateway protocols, MCP tools, or `@speckit-studio/client` SDK signatures change. This contract specifies the exact user-facing web routes, UI copy, accessible landmarks, keyboard shortcuts, and documentation updates required by `spec.md`.

---

## 1. Web Hash Route Contract (`apps/speckit-web/src/routes.ts`)

| Action / Entry | Canonical Hash | Legacy Input Accepted | Normalized Output |
| -------------- | -------------- | --------------------- | ----------------- |
| Open project Spaces (default doc) | `#/projects/<encodedProjectId>/spaces` | `#/projects/<encodedProjectId>/focus` | `#/projects/<encodedProjectId>/spaces` |
| Open project Spaces (specific doc) | `#/projects/<encodedProjectId>/spaces?kind=...` | `#/projects/<encodedProjectId>/focus?kind=...` | `#/projects/<encodedProjectId>/spaces?kind=...` |
| Open group Spaces (default doc) | `#/groups/<encodedGroupId>/spaces` | `#/groups/<encodedGroupId>/focus` | `#/groups/<encodedGroupId>/spaces` |
| Open group Spaces (specific doc) | `#/groups/<encodedGroupId>/spaces?kind=...` | `#/groups/<encodedGroupId>/focus?kind=...` | `#/groups/<encodedGroupId>/spaces?kind=...` |
| Open shared read-only feature | `#/share/<token>[?file=<file>]` | *(unchanged)* | *(unchanged)* |

### Route Helpers Exported by `apps/speckit-web/src/routes.ts`

- `buildSpacesHash(projectId: string, doc?: WorkspaceDoc): string`
- `buildGroupSpacesHash(groupId: string, doc?: WorkspaceDoc): string`
- `resolveCanonicalHash(hash?: string): string | null`
  - Returns the canonical `#/projects/<id>/spaces[?...]` or `#/groups/<id>/spaces[?...]` string if `hash` uses the legacy `/focus` segment.
  - Returns `null` for canonical `/spaces` hashes and all other routes.
- Normalization MUST use `window.history.replaceState(null, "", canonicalHash)` so browser Back navigation never loops.

---

## 2. User-Facing Copy, Titles & Accessible Labels Contract

| Surface | Previous Copy / Attribute | New Copy / Attribute | File |
| ------- | ------------------------- | -------------------- | ---- |
| Project sidebar row menu | `Open in Focus Workspace` | `Open in Spaces` | `apps/speckit-web/src/components/shell/project-nav-item.tsx` |
| Group sidebar row menu | `Open in Focus Workspace` | `Open in Spaces` | `apps/speckit-web/src/components/groups/group-nav-item.tsx` |
| Group member sidebar row menu | `Open in Focus Workspace` | `Open in Spaces` | `apps/speckit-web/src/components/groups/group-nav-item.tsx` |
| Command palette launch item | `id: "nav:focus"`, `label: "Open Focus Workspace"` | `id: "nav:spaces"`, `label: "Open Spaces"` | `apps/speckit-web/src/components/command-palette.tsx` |
| Specs & Scripts launch button | `label="Focus"` | `label="Spaces"` | `apps/speckit-web/src/components/specs-editor-panel.tsx` |
| Bugs & Assessments launch button | `label="Open in Focus"` | `label="Open in Spaces"` | `apps/speckit-web/src/components/workspaces/workspace-detail.tsx` |
| Browser tab title (project) | `${route.projectId} · Focus — Spec Kit Studio` | `${route.projectId} · Spaces — Spec Kit Studio` | `apps/speckit-web/src/app.tsx` |
| Browser tab title (group) | `${activeGroup?.name ?? route.groupId} · Focus — Spec Kit Studio` | `${activeGroup?.name ?? route.groupId} · Spaces — Spec Kit Studio` | `apps/speckit-web/src/app.tsx` |
| Spaces visually hidden `h1` | `Focus mode: ${id}` | `Spaces: ${id}` | `apps/speckit-web/src/components/project-spaces-page.tsx` |
| Spaces header landmark | `label="Focus toolbar"` | `label="Spaces toolbar"` | `apps/speckit-web/src/components/spaces/spaces-top-bar.tsx` |
| Spaces toolbar landmark | `label="Focus workspace"` | `label="Spaces workspace"` | `apps/speckit-web/src/components/spaces/spaces-top-bar.tsx` |
| Feature selector label | `label="Feature in focus"` | `label="Feature in Spaces"` | `apps/speckit-web/src/components/spaces/spaces-top-bar.tsx` |
| Shared Spaces header landmark | `label="Shared focus toolbar"` | `label="Shared spaces toolbar"` | `apps/speckit-web/src/components/spaces/shared-spaces-top-bar.tsx` |
| Shared Spaces toolbar landmark | `label="Shared focus workspace"` | `label="Shared spaces workspace"` | `apps/speckit-web/src/components/spaces/shared-spaces-top-bar.tsx` |
| Create Group helper text | `...and Focus Workspace.` | `...and Spaces.` | `apps/speckit-web/src/components/groups/create-group-dialog.tsx` |
| Group Members helper text | `Use Specs & Scripts, Focus Workspace, or Bugs & Assessments...` | `Use Specs & Scripts, Spaces, or Bugs & Assessments...` | `apps/speckit-web/src/components/groups/group-members-panel.tsx` |
| Settings registry description | `Command palette, agent controls, and Focus workspace keys` | `Command palette, agent controls, and Spaces keys` | `apps/speckit-web/src/components/settings/settings-registry.ts` |
| Settings shortcut row 1 | `F` — `Open the Focus workspace for this project` | `S` — `Open Spaces for this project` | `apps/speckit-web/src/components/settings/shortcuts-panel.tsx` |
| Settings shortcut row 2 | `⌘B` — `Show or hide documents in Focus` | `⌘B` — `Show or hide documents in Spaces` | `apps/speckit-web/src/components/settings/shortcuts-panel.tsx` |
| Settings shortcut row 3 | `⌘.` — `Zen mode in Focus` | `⌘.` — `Zen mode in Spaces` | `apps/speckit-web/src/components/settings/shortcuts-panel.tsx` |

---

## 3. Keyboard Shortcut Contract

| Key | Active Context | Behavior | Guardrails |
| --- | -------------- | -------- | ---------- |
| `S` | Project Detail (`detail`) with `selectedProjectId` | Navigate to `#/projects/<selectedProjectId>/spaces` | Ignored if `metaKey`, `ctrlKey`, `altKey`, typing target (`INPUT`/`TEXTAREA`/`SELECT`/`contentEditable`), or `share` route |
| `S` | Project Group (`group`) where `group.initialized === true` | Navigate to `#/groups/<groupId>/spaces` | Same guardrails; inactive if group is not initialized |
| `F` | Project Detail / Project Group | **Retired (no-op)** | No longer opens Spaces; ERD canvas `F` (table Focus Mode) remains unaffected |
| `⌘B` / `Ctrl+B` | Spaces / Shared Spaces | Toggle documents panel | Unchanged |
| `⌘.` / `Ctrl+.` | Spaces / Shared Spaces | Toggle Zen mode | Unchanged |

---

## 4. Documentation Contract

| File | Updates | Preserved Untouched |
| ---- | ------- | ------------------- |
| `usage.md` | Replace `Focus Markdown workspace`, `### Focus Workspace`, `Focus Workspace` copy, and `F` shortcut row with `Spaces` and `S` | All unrelated CLI/agent docs |
| `docs/web-dashboard.md` | Replace `Focus Workspace`, `#/projects/:projectId/focus`, and `F` shortcut row with `Spaces`, `#/projects/:projectId/spaces`, and `S` | `1-/2-hop Focus Mode` inside the ERD Schema Designer section |
| `apps/speckit-web/README.md` | Replace `Focus workspace (F)` and `src/components/focus/` with `Spaces (S)` and `src/components/spaces/` | All other architecture table entries |
