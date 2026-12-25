# Phase 0 Research: Rename Focus to Spaces

**Feature**: `020-rename-focus-to-spaces` | **Date**: 2026-12-07

## Research Findings & Technical Decisions

### 1. Canonical Hash Routing & Legacy `/focus` Normalization

- **Decision**: Rename route page discriminators in `apps/speckit-web/src/routes.ts` from `"focus"` / `"group-focus"` to `"spaces"` / `"group-spaces"`, replace `buildFocusHash` / `buildGroupFocusHash` with `buildSpacesHash` / `buildGroupSpacesHash`, and parse both `spaces` and legacy `focus` segments into the canonical `"spaces"` / `"group-spaces"` route objects. Add a pure helper `resolveCanonicalHash(rawHash: string): string | null` that returns the canonical `#/.../spaces` hash (preserving any `?kind=...` document query parameters) whenever the raw hash uses the legacy `/focus` segment, and returns `null` otherwise. On initial mount and on `hashchange` in `apps/speckit-web/src/app.tsx`, when `resolveCanonicalHash(window.location.hash)` is non-null, call `window.history.replaceState(null, "", canonicalHash)`.
- **Rationale**:
  - `window.history.replaceState` updates the visible browser URL in place without pushing an extra entry onto the browser history stack and without firing a recursive `hashchange` event. Pressing Back immediately returns to the page the user came from instead of bouncing into a redirect loop (FR-005).
  - Keeping a pure `resolveCanonicalHash` function makes legacy alias normalization 100% deterministically unit-testable in Vitest without needing a full browser environment (Constitution Principle III).
  - `shouldBypassWorkspaceAuth(route)` remains `route.page === "share"`, so `"spaces"`, `"group-spaces"`, and legacy `/focus` aliases all stay protected behind workspace authentication (FR-007, Constitution Principle II).
- **Alternatives considered**:
  - *Assigning `window.location.hash = canonicalHash`*: Rejected because it pushes a new history entry, causing the browser Back button to land on `#/.../focus` and bounce forward again into a redirect loop.
  - *Keeping a separate `"legacy-focus"` page variant in `AppRoute`*: Rejected as unnecessary branching; parsing directly into `"spaces"` / `"group-spaces"` keeps downstream rendering, title, and auth checks single-path.

### 2. Internal Module, File, and Symbol Renaming Strategy

- **Decision**: Rename the web feature directory and Focus-named symbols cleanly to match the product name across `apps/speckit-web`:
  - `apps/speckit-web/src/components/focus/` → `apps/speckit-web/src/components/spaces/`
  - `apps/speckit-web/src/components/project-focus-page.tsx` → `apps/speckit-web/src/components/project-spaces-page.tsx` (`ProjectSpacesPage`)
  - `focus-assistant.tsx` → `spaces-assistant.tsx` (`SpacesAssistant`)
  - `focus-docs.ts` → `spaces-docs.ts`
  - `focus-top-bar.tsx` → `spaces-top-bar.tsx` (`SpacesTopBar`)
  - `use-focus-workspace.ts` → `use-spaces-workspace.ts` (`useSpacesWorkspace`)
  - `shared-feature-focus-page.tsx` → `shared-feature-spaces-page.tsx` (`SharedFeatureSpacesPage`)
  - `shared-focus-sidebar.tsx` → `shared-spaces-sidebar.tsx` (`SharedSpacesSidebar`)
  - `shared-focus-top-bar.tsx` → `shared-spaces-top-bar.tsx` (`SharedSpacesTopBar`)
  - `__tests__/shared-feature-focus-page.test.tsx` → `__tests__/shared-feature-spaces-page.test.tsx`
  - Callback props and handlers: `onOpenFocus` → `onOpenSpaces`, `onOpenGroupFocus` → `onOpenGroupSpaces`, `onOpenMemberFocus` → `onOpenMemberSpaces`, `openFocus` → `openSpaces`, `openGroupFocus` → `openGroupSpaces`, `isFocusPage` → `isSpacesPage`, CommandPalette `page: "detail" | "spaces" | "sandbox"` and item ID `"nav:spaces"`.
- **Rationale**:
  - `apps/speckit-web` is a private leaf application (`"private": true`), with zero external package consumers importing its component paths.
  - Keeping internal folder, file, and prop names aligned with the product name eliminates split vocabulary and keeps codebase search/retrieval accurate (Constitution Principle V).
  - No backend (`apps/speckit-rest`, `apps/speckit-acp`, `apps/speckit-mcp`) or SDK (`packages/client`) files reference Focus routes or labels; API contracts remain untouched.
- **Alternatives considered**:
  - *UI-copy-only rename leaving `components/focus/` and `FocusTopBar` in place*: Rejected because permanent terminology drift between UI ("Spaces") and code ("Focus") degrades maintainability and confuses future contributors and agents.

### 3. Keyboard Shortcut Transition (`F` → `S`)

- **Decision**: Extract a pure helper `resolveSpacesShortcutHash(input)` in `apps/speckit-web/src/app.tsx` (or a small companion helper) that checks `!metaKey && !ctrlKey && !altKey && key.toLowerCase() === "s"`, guards against typing targets (`INPUT`, `TEXTAREA`, `SELECT`, `contentEditable`) and share routes, and returns `buildSpacesHash(selectedProjectId)` on `"detail"` routes or `buildGroupSpacesHash(group.id)` on initialized `"group"` routes (and `null` otherwise). Remove the plain `F` handler completely.
- **Rationale**:
  - Directly satisfies Q1 / FR-008: `S` opens Spaces and retired `F` performs no action.
  - Confirmed via repository-wide `keydown` audit that plain `S` (without `Meta`/`Ctrl`/`Alt`) has zero conflicts on Project Detail or Group pages (`⌘S`/`Ctrl+S` is gated by modifier keys and only used inside document/code editors).
  - Extracting a pure resolver enables fast, deterministic Vitest unit tests for every shortcut guard condition (plain `S`, retired `F`, `⌘S`/`Ctrl+S`/`Alt+S`, typing targets, uninitialized group, share route).
- **Alternatives considered**:
  - *Inline event handler logic only*: Rejected because it is harder to verify all shortcut edge cases deterministically without DOM event harness boilerplate.

### 4. Preserving Saved Resizable Panel Widths

- **Decision**: Keep `ASSISTANT_PANEL.autoSaveId` as `"focus-assistant-panel"` in `project-spaces-page.tsx` with an inline comment explaining it is intentionally retained so existing users keep their saved assistant panel width across the rename.
- **Rationale**:
  - `@astryxdesign/core`'s `useResizable` manages its own internal `localStorage` key format and serialization for `autoSaveId`. Retaining the opaque persistence key guarantees zero layout resets and avoids coupling to Astryx's internal storage key naming convention.
  - `autoSaveId` is strictly an internal persistence identifier and is never rendered in the UI or exposed to users.
- **Alternatives considered**:
  - *Renaming `autoSaveId` to `"spaces-assistant-panel"` with manual `localStorage` migration*: Rejected because it requires depending on Astryx's undocumented internal `localStorage` prefix/schema and adds fragile migration code for no user-visible benefit.
  - *Renaming `autoSaveId` without migration*: Rejected because existing users who customized their assistant panel width would lose their preference on upgrade.

### 5. Scope Boundary Verification (Preserving Unrelated "Focus" References)

- **Decision**: Maintain an explicit exclusion list during rename and verification:
  - `apps/speckit-web/src/components/erd/**` and ERD docs (`1-/2-hop Focus Mode` on the ERD canvas, `focusHops`, `F` key inside ERD canvas) — untouched.
  - `apps/speckit-web/src/styles.css` (`:focus-visible`, `:focus-within`) and DOM `.focus()` calls — untouched.
  - `apps/speckit-web/src/components/workspaces/workspace-stages.ts` natural-language placeholder (`"Any constraints or files to focus on for the fix?"`) — untouched.
  - `apps/speckit-web/src/components/settings/shortcuts-panel.tsx` Lucide `Focus` icon import (visual target icon for Zen mode, no text) — kept.
  - Historical specs (`specs/018-focus-feature-share/**`) and test fixture IDs referencing `"018-focus-feature-share"` — untouched.
- **Rationale**: Satisfies FR-011 and SC-004 cleanly with zero collateral regressions.
