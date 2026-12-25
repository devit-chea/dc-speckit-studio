# Data Model: Rename Focus to Spaces

**Feature**: `020-rename-focus-to-spaces` | **Date**: 2026-12-07

This feature is purely a client-side routing, presentation, keyboard-shortcut, and documentation rename inside `apps/speckit-web` and repository docs. No relational database tables, backend REST payloads, or OpenAPI schemas change. The client-side route state model and transitions are defined below.

## Client Route Entities (`apps/speckit-web/src/routes.ts`)

### `AppRoute` (Updated Discriminated Union)

| Variant | Fields | Canonical Hash Format | Legacy Alias Input | Auth Bypass |
| ------- | ------ | --------------------- | ------------------ | ----------- |
| `spaces` | `page: "spaces"`, `projectId: string`, `doc?: WorkspaceDoc` | `#/projects/<projectId>/spaces[?<docQuery>]` | `#/projects/<projectId>/focus[?<docQuery>]` | `false` |
| `group-spaces` | `page: "group-spaces"`, `groupId: string`, `doc?: WorkspaceDoc` | `#/groups/<groupId>/spaces[?<docQuery>]` | `#/groups/<groupId>/focus[?<docQuery>]` | `false` |
| `share` | `page: "share"`, `token: string`, `file?: string` | `#/share/<token>[?file=<file>]` | *(none — unchanged)* | `true` |
| `detail` | `page: "detail"`, `projectId: string \| null`, `section: ProjectSection`, `sessionId?: string` | `#/projects/<projectId>[/<section>\|/sessions/<id>]` | *(unchanged)* | `false` |
| `group` | `page: "group"`, `groupId: string`, `section: GroupSection`, `sessionId?: string` | `#/groups/<groupId>[/<section>\|/sessions/<id>]` | *(unchanged)* | `false` |
| `sandbox` | `page: "sandbox"`, `section: SandboxSection` | `#/sandbox[/<section>]` | *(unchanged)* | `false` |
| `erd` | `page: "erd"`, `projectId: string \| null`, ... | `#/erd[/<projectId>[?...]]` | *(unchanged)* | `false` |

### `WorkspaceDoc` (Unchanged Query Schema)

Preserved identically across both canonical `/spaces` and legacy `/focus` URLs:

- `{ kind: "constitution" }` → `?kind=constitution`
- `{ kind: "hooks" }` → `?kind=hooks`
- `{ kind: "feature"; feature: string; file: string }` → `?kind=feature&feature=<feature>&file=<file>`
- `{ kind: "bug"; slug: string; file: string }` → `?kind=bug&slug=<slug>&file=<file>`
- `{ kind: "assessment"; slug: string; file: string }` → `?kind=assessment&slug=<slug>&file=<file>`

### `CommandPaletteProps.page`

- Updated union: `"detail" | "spaces" | "sandbox"` (replacing `"focus"`).
- Navigation command ID: `"nav:spaces"` (replacing `"nav:focus"`).

## State Transitions

### Legacy Bookmark Normalization Transition

```text
Incoming Hash: #/projects/<id>/focus[?<query>]
   │
   ├─► parseHashRoute(hash)          ──► { page: "spaces", projectId: <id>, doc?: <parsedDoc> }
   └─► resolveCanonicalHash(hash)    ──► "#/projects/<id>/spaces[?<docQuery>]"
                                          │
                                          └─► history.replaceState(null, "", canonicalHash)
                                              (replaces current history entry; no Back-button loop)

Incoming Hash: #/groups/<id>/focus[?<query>]
   │
   ├─► parseHashRoute(hash)          ──► { page: "group-spaces", groupId: <id>, doc?: <parsedDoc> }
   └─► resolveCanonicalHash(hash)    ──► "#/groups/<id>/spaces[?<docQuery>]"
                                          │
                                          └─► history.replaceState(null, "", canonicalHash)
```

### Keyboard Launch Transition (`S` Shortcut)

- **Trigger**: `keydown` with `key.toLowerCase() === "s"`, `!metaKey`, `!ctrlKey`, `!altKey`, target is not an editable input (`INPUT`, `TEXTAREA`, `SELECT`, `contentEditable`), and `!isShareRoute`.
- **Transitions**:
  - `route.page === "detail"` with non-null `selectedProjectId` → navigate to `#/projects/<selectedProjectId>/spaces`.
  - `route.page === "group"` where matching group has `initialized === true` → navigate to `#/groups/<groupId>/spaces`.
  - All other routes / uninitialized groups / retired `F` key → no-op (`null`).

## Persisted Client State

- **Assistant panel width**: Continues using `autoSaveId: "focus-assistant-panel"` in `@astryxdesign/core/Resizable` so existing users retain their previously saved panel width without reset or brittle storage key migration.
