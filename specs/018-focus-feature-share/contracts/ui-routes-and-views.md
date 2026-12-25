# Contract: Web Routes, Read-Only Shared Focus UI & Share Dialog

**Feature**: `018-focus-feature-share` | **Date**: 2026-12-07

## 1. Client Hash Routes (`apps/speckit-web/src/routes.ts`)

### Route Type Extension

```ts
export type AppRoute =
  | { page: "detail"; projectId: string | null; section: ProjectSection; sessionId?: string }
  | { page: "focus"; projectId: string; doc?: WorkspaceDoc }
  | { page: "share"; token: string; file?: string }
  | { page: "group"; groupId: string; section: GroupSection; sessionId?: string }
  | { page: "group-focus"; groupId: string; doc?: WorkspaceDoc }
  | { page: "sandbox"; section: SandboxSection }
  | { page: "erd"; ... };
```

### Hash Formats & Builders

| URL Hash | Parsed Route | Behavior |
|---|---|---|
| `#/share/<token>` | `{ page: "share", token }` | Opens read-only Shared Focus Mode on `shared.defaultFile` (`spec.md` or first available file). |
| `#/share/<token>?file=plan.md` | `{ page: "share", token, file: "plan.md" }` | Opens read-only Shared Focus Mode directly on `plan.md`. |
| `#/share/<token>?file=contracts/rest-api.md` | `{ page: "share", token, file: "contracts/rest-api.md" }` | Opens nested feature file directly. |
| `#/share/` (empty token) | `{ page: "share", token: "" }` | Renders uniform `"This shared view is unavailable or has expired"` state immediately without firing network requests. |

Helper functions:
- `buildShareHash(token: string, file?: string): string` → `#/share/${encodeURIComponent(token)}` (+ `?file=...` when `file` is non-empty).
- `buildShareUrl(token: string, file?: string): string` → `${window.location.origin}${window.location.pathname}${buildShareHash(token, file)}`.

---

## 2. Unauthenticated App Shell Bypass (`apps/speckit-web/src/app.tsx`)

When `route.page === "share"`:
1. `isSettingsOpen` MUST NOT auto-open even when no Studio API key is saved in `sessionStorage`.
2. Global authenticated workspace queries (`refreshGlobal`, `useProjectSddStatus`, `useProjectSessions`, `useBusyProjects`) MUST be skipped so no `401` noise or workspace metadata leaks occur.
3. Global authenticated keyboard shortcuts (`⌘K` Command Palette, `f` Focus shortcut) MUST NOT activate.
4. `document.title` updates to `<feature> · Shared View — Spec Kit Studio` once loaded (or `Shared View — Spec Kit Studio` while loading/unavailable).
5. Renders `<SharedFeatureFocusPage />` directly inside `<Theme theme={themes[defaultThemeSlug]} mode={colorMode}>`.

---

## 3. Read-Only Shared Focus View (`SharedFeatureFocusPage`)

Built with `@astryxdesign/core` components (`Layout`, `LayoutHeader`, `LayoutPanel`, `LayoutContent`, `ResizeHandle`, `useResizable`, `Toolbar`, `TabList`, `Badge`, `Button`, `IconButton`, `Outline`, `ProgressBar`, `List`, `EmptyState`, `Banner`, `VisuallyHidden`) and reusing `DocumentCanvas` (`viewMode="render"`, `isReadonly={true}`).

### 3.1 Top Bar (`SharedFocusTopBar`)

- **Start**: Project display name (`shared.projectName`), Feature slug (`shared.feature`), and visible `"Read-only shared view"` `Badge` (using non-color icon + text label for WCAG AA).
- **Center**: Feature artifact tabs ONLY — `Spec` (`spec.md`), `Plan` (`plan.md`), `Tasks` (`tasks.md`).
  - `Constitution` tab is NEVER shown.
  - Tabs whose file does not exist in `shared.files` show the neutral `StatusDot` indicator or are disabled with `"Not created yet"` tooltip (never opening an editable buffer).
- **End**:
  - Reload active document (`RefreshCw`)
  - Toggle Documents panel (`PanelLeft`, `⌘B` / `Ctrl+B`)
  - Toggle Sidebar panel (`PanelRight`)
  - Toggle Zen mode (`Maximize` / `Minimize`, `⌘.` / `Ctrl+.`)
  - Toggle Light / Dark theme (`Sun` / `Moon`)
- **Explicitly Excluded**: Back to Project List, Feature Selector, Write/Split mode toggle, Save indicator/button, Command Palette (`⌘K`), Create Feature, Create File, Settings, Share button.

### 3.2 Left Panel (`SharedDocumentNavigator`)

- Header `"Documents"` + Refresh button (refetches `GET /v1/shared/feature` and reloads current file).
- Filter input (`TextInput`, labelled `"Filter documents"`).
- Single group titled with `shared.feature` listing ONLY files from `shared.files`.
- Explicitly excluded: Project section (`constitution.md`, `extensions.yml`), Bugs section, Ideas section, Create Feature/File buttons.

### 3.3 Center Canvas (`DocumentCanvas`)

- Always `viewMode="render"` and `isReadonly={true}` (no edit mode switching).
- Selecting a document updates the URL hash via `window.history.replaceState` to `buildShareHash(token, relPath)` so copying the browser address bar deep-links directly to that file (US4 / FR-015).
- **Empty feature (`files.length === 0`)**: Clean `EmptyState` ("This feature has no documents yet").
- **Deep-linked file missing or rejected (`404 not_found` or `400 bad_request` on file fetch)**: Inline `Banner` warning ("The requested document could not be found in this shared feature") with a quick button to open the default document (`shared.defaultFile`), never leaking outside paths.
- **Unavailable / Expired / Revoked / Invalid (`404 share_unavailable` or empty token)**: Full-page centered `EmptyState` ("This shared view is unavailable or has expired" with neutral explanation: "The link may be invalid, expired, or revoked by its owner.").

### 3.4 Right Sidebar (`SharedFocusSidebar`)

- Two tabs ONLY:
  1. `Outline` — live Markdown heading outline via `useOutlineFromMarkdown` with scroll-on-click (gracefully shows "Outline is available for Markdown documents" for non-Markdown contracts).
  2. `Tasks` — parsed task progress bar (`doneCount / total`) and read-only checklist with `Open tasks.md` shortcut when `tasks.md` exists.
- `Agent` tab is NEVER rendered and no ACP gateway client is instantiated.

---

## 4. Authenticated Owner Share Management (`FeatureShareDialog`)

### 4.1 Entry Point (`FocusTopBar` in `ProjectFocusPage`)

- Add a `"Share"` button (`Share2` icon) in `FocusTopBar` for regular project Focus Mode (`route.page === "focus"` — not rendered in `group-focus` since Project Group sharing is out of scope per Assumptions).
- When no feature is selected (`!feature`), the button is disabled with tooltip `"Select a feature to share"`.
- Clicking opens `<FeatureShareDialog />`.

### 4.2 Dialog Sections & Interactions

- Uses `@astryxdesign/core/Dialog` with accessible heading `"Share feature"` and subtitle showing `projectId / featureId`.
- **Create Share Link section** (disabled with explanatory banner when `isReadonly === true`):
  - Optional label `TextInput` (labelled `"Label (optional)"`, placeholder `"e.g. PM review"`, maxLength `100`).
  - Expiration `Selector` (labelled `"Expires"`, options: `"Never"` (`null`), `"24 hours"` (`24`), `"7 days"` (`168`), `"30 days"` (`720`), default `"Never"`).
  - Primary button `"Create share link"` (`isLoading` while submitting).
  - Immediately upon creation, displays a highlighted banner/box containing the newly generated share URL (`buildShareUrl(share.token)`) with a `"Copy link"` button that copies to clipboard and updates its label to `"Copied"` for 2 seconds.
- **Existing Share Links list** (always readable, including under `isReadonly === true`):
  - Displays each share link returned by `listFeatureShares(projectId, featureId)`:
    - Label (or `"Untitled share link"`), status `Badge` (`Active` / `Expired` / `Revoked` — conveyed via text + variant, never color alone), created timestamp, and expiration/revocation timestamp.
    - For `active` links:
      - `"Copy link"` button (`buildShareUrl(share.token)`) with `"Copied"` feedback.
      - `"Revoke"` button (disabled under `isReadonly`), which transitions into an inline two-step confirmation (`"Confirm revoke"` danger button + `"Cancel"` button) before calling `revokeFeatureShare(..., { confirm: true })`.
  - Empty state when no links have been created yet for this feature.
- **Accessibility**: All inputs have visible or screen-reader labels, inline error `Banner` on API/clipboard failures, keyboard focus management via Astryx `Dialog`, and WCAG AA contrast using Astryx semantic tokens exclusively.
