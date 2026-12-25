# Quickstart Validation Guide: Rename Focus to Spaces

**Feature**: `020-rename-focus-to-spaces` | **Date**: 2026-12-07

## Prerequisites

- Node.js `>= 22` and `pnpm` installed at the repository root.
- Dependencies installed (`pnpm install`).

## 1. Automated Verification Ladder

Run the workspace verification commands from the repository root:

```bash
# Focused web test suite (routes, shortcut guard, spaces UI, settings, sidebar, groups)
pnpm --filter speckit-web test

# Full workspace typecheck, build, and test suite
pnpm typecheck
pnpm build
pnpm test

# Spec Kit CLI drift check (Constitution quality gate)
pnpm --filter @speckit-studio/specify-cli test
```

**Expected outcomes**:
- All tests in `apps/speckit-web` pass, including:
  - `routes.test.ts`: canonical `#/projects/<id>/spaces` & `#/groups/<id>/spaces` round-trips, legacy `#/.../focus` parsing and `resolveCanonicalHash` normalization with document query preservation, unchanged `#/share/<token>` routes.
  - Spaces shortcut & auth tests: plain `S` navigates to project/initialized-group Spaces; retired `F`, modifier combos (`⌘S`/`Ctrl+S`), typing targets, uninitialized groups, and share routes do not navigate; `shouldBypassWorkspaceAuth` returns `false` for `spaces` and `group-spaces`.
  - UI & accessibility tests: `SpacesTopBar`, `SharedFeatureSpacesPage`, `SettingsDialog` (`ShortcutsPanel`), `ProjectNavItem`, and `Groups` render `"Spaces"` / `"Shared spaces"` labels with zero leftover Focus Workspace copy.
- Zero TypeScript errors across all workspaces (`pnpm typecheck`) and clean production Vite bundle (`pnpm build`).

## 2. Terminology & Scope-Boundary Audit

Run a targeted grep to confirm zero unintended `"Focus Workspace"` / `"Focus mode"` strings remain outside excluded scopes:

```bash
rg -n -i "focus workspace|focus mode|open in focus|in focus|shared focus|nav:focus|/focus" \
  apps/speckit-web/src apps/speckit-web/README.md docs/web-dashboard.md usage.md \
  --glob '!apps/speckit-web/src/components/erd/**' \
  --glob '!apps/speckit-web/src/routes.ts' \
  --glob '!apps/speckit-web/src/routes.test.ts'
```

**Expected outcome**:
- Only the intentional ERD Schema Designer mention (`1-/2-hop Focus Mode` in `docs/web-dashboard.md`) and legacy `/focus` alias handling in `routes.ts` / `routes.test.ts` match. Zero leftover UI labels for the document workspace.

## 3. Manual End-to-End Smoke Walkthrough

Start the local Studio stack (`pnpm dev` or your local `speckit-rest` + `speckit-web` dev servers) and verify:

1. **Entry points & labels** (see `contracts/ui-and-routes.md` §2):
   - Sidebar row menu on a project, initialized group, and group member shows **Open in Spaces**.
   - Command palette (`⌘K`) shows **Open Spaces**.
   - Specs & Scripts shows **Spaces**; Bugs & Assessments shows **Open in Spaces**.
   - Browser tab displays `<project> · Spaces — Spec Kit Studio` or `<group> · Spaces — Spec Kit Studio`.
2. **Canonical URLs & legacy bookmark normalization** (see `contracts/ui-and-routes.md` §1):
   - Opening Spaces navigates to `#/projects/<project>/spaces` (or `#/groups/<group>/spaces`).
   - Manually paste `#/projects/<project>/focus?kind=constitution` into the address bar → opens Spaces with `constitution.md`, address normalizes to `#/projects/<project>/spaces?kind=constitution`, and clicking browser **Back** returns to the previous page without looping.
3. **Keyboard shortcuts** (see `contracts/ui-and-routes.md` §3):
   - On a project page, press `S` → opens Spaces.
   - Return to project page, press `F` → nothing happens.
   - Open Settings → Keyboard shortcuts → shows `S` ("Open Spaces for this project"), `⌘B` ("Show or hide documents in Spaces"), and `⌘.` ("Zen mode in Spaces").
4. **Shared read-only link & ERD isolation**:
   - Create/open a `#/share/<token>` link → loads read-only Shared Spaces view without auth.
   - Open ERD Schema Designer → 1-/2-hop Focus Mode still works identically.
