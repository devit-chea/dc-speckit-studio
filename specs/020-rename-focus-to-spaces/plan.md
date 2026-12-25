# Implementation Plan: Rename Focus to Spaces

**Branch**: `020-rename-focus-to-spaces` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/020-rename-focus-to-spaces/spec.md`

## Summary

Rename Spec Kit Studio's distraction-free document workspace from **Focus** ("Focus Workspace" / "Focus mode") to **Spaces** across the web dashboard (`apps/speckit-web`) and user-facing documentation (`usage.md`, `docs/web-dashboard.md`, `apps/speckit-web/README.md`). Canonical hash routes move to `#/projects/:projectId/spaces` and `#/groups/:groupId/spaces` while legacy `#/.../focus` bookmarks continue resolving seamlessly and normalize in place via `history.replaceState` (preventing Back-button redirect loops). The launch keyboard shortcut moves from `F` to `S` (retiring `F`), internal web component folders/symbols are cleanly renamed (`components/focus/` → `components/spaces/`, `project-focus-page.tsx` → `project-spaces-page.tsx`), saved assistant panel widths remain preserved, and unrelated uses of "focus" (ERD 1-/2-hop Focus Mode, CSS `:focus-visible`, natural-language prompts, and historical `specs/018-focus-feature-share`) remain untouched.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 20` (`>= 22` workspace baseline)

**Primary Dependencies**: React 19.1, Vite 6.3, `@astryxdesign/core` (`^0.7.17`), `lucide-react` (`^0.511.0`), `@speckit-studio/client` (workspace)

**Storage**: Browser `localStorage` via `@astryxdesign/core/Resizable` `autoSaveId` (opaque panel-width persistence key preserved as `"focus-assistant-panel"` for upgrade continuity); no relational database or backend storage changes

**Testing**: Vitest 5 (`pnpm --filter speckit-web test`, `pnpm test`), TypeScript typecheck (`pnpm typecheck`), Vite production build (`pnpm build`), CLI drift test (`packages/specify-cli/test/drift.test.ts`)

**Target Platform**: Modern desktop/mobile browsers served by `apps/speckit-web` (SPA with hash routing)

**Project Type**: Monorepo web application (`apps/speckit-web`) + repository Markdown documentation

**Performance Goals**: Instant client-side route parsing and zero-flicker legacy hash normalization (`history.replaceState` with zero extra network requests)

**Constraints**: Zero functional regressions across reading, editing, saving, Zen mode, AI assistant, and read-only feature sharing; zero changes to authentication boundaries (`shouldBypassWorkspaceAuth` strictly limited to `share` routes); zero unintended edits to ERD Focus Mode or CSS focus selectors

**Scale/Scope**: ~25 source/test files inside `apps/speckit-web` and 3 documentation files (`usage.md`, `docs/web-dashboard.md`, `apps/speckit-web/README.md`)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Pre-Research Gate | Post-Design Re-Check | Evidence / Notes |
| --------- | ----------------- | -------------------- | ---------------- |
| **I. Spec-First & Contract-Driven Development** | PASS | PASS | Ratified `spec.md` (16/16 quality checks passed) and explicit UI/route/shortcut contract in `contracts/ui-and-routes.md`. Legacy `/focus` routes evolve non-breakingly via automatic normalization. No REST/OpenAPI/SDK contract changes required. |
| **II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)** | PASS | PASS | `shouldBypassWorkspaceAuth` remains strictly `route.page === "share"`. `/projects/:id/spaces`, `/groups/:id/spaces`, and legacy `/focus` aliases all enforce workspace API-key auth. No new inputs, subprocesses, or secrets introduced. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS | PASS | Deterministic Vitest unit tests written red-green-refactor for routes, `resolveCanonicalHash`, `resolveSpacesShortcutHash` (`S` active, `F` retired, guards), auth bypass, and updated UI/accessible labels. No tests weakened. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS | PASS | No DB migrations or destructive state operations. Saved assistant panel width preserved without reset via stable `autoSaveId`. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | PASS | Clean 1-to-1 rename of `components/focus/` → `components/spaces/` and `project-focus-page.tsx` → `project-spaces-page.tsx`; no new packages or speculative abstractions; reuses `@astryxdesign/core` components/tokens and updates WCAG AA landmark/control labels cleanly. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | PASS | Client-side UI/route rename only; no backend or subprocess execution changes. |
| **Development Workflow & Quality Gates** | PASS | PASS | Verified with `pnpm typecheck`, `pnpm build`, `pnpm test`, and CLI drift suite; docs (`usage.md`, `docs/web-dashboard.md`, `apps/speckit-web/README.md`) updated in lockstep. |

## Project Structure

### Documentation (this feature)

```text
specs/020-rename-focus-to-spaces/
├── plan.md                      # This file (/speckit-plan command output)
├── research.md                  # Phase 0 output (/speckit-plan command)
├── data-model.md                # Phase 1 output (/speckit-plan command)
├── quickstart.md                # Phase 1 output (/speckit-plan command)
├── contracts/
│   └── ui-and-routes.md         # Phase 1 UI copy, hash route, shortcut & docs contract
├── checklists/
│   └── requirements.md          # Spec quality checklist
└── tasks.md                     # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
apps/speckit-web/
├── README.md                                       # Update Spaces (S) & src/components/spaces/
└── src/
    ├── routes.ts                                   # Rename focus/group-focus -> spaces/group-spaces; add legacy /focus parser + resolveCanonicalHash
    ├── routes.test.ts                              # TDD tests for /spaces routes & legacy /focus normalization
    ├── app.tsx                                     # Replace Focus handlers/titles/routes with Spaces, replaceState normalization, F -> S shortcut helper
    ├── app.test.ts                                 # (or new spaces-shortcut.test.ts) Unit tests for shortcut & auth/sidebar helpers
    └── components/
        ├── project-spaces-page.tsx                 # Renamed from project-focus-page.tsx (ProjectSpacesPage)
        ├── project-page.tsx                        # Rename onOpenFocus -> onOpenSpaces prop
        ├── command-palette.tsx                     # "Open Spaces", nav:spaces, page: "spaces"
        ├── specs-editor-panel.tsx                  # Button label "Spaces", onOpenSpaces prop
        ├── spaces/                                 # Renamed from components/focus/
        │   ├── document-canvas.tsx                 # Update import to ./spaces-docs
        │   ├── document-navigator.tsx              # Update import to ./spaces-docs
        │   ├── feature-share-dialog.tsx            # Preserved (unchanged share URLs)
        │   ├── new-file-dialog.tsx                 # Preserved
        │   ├── shared-document-navigator.tsx       # Preserved
        │   ├── shared-feature-spaces-page.tsx      # Renamed from shared-feature-focus-page.tsx
        │   ├── shared-spaces-sidebar.tsx           # Renamed from shared-focus-sidebar.tsx
        │   ├── shared-spaces-top-bar.tsx           # Renamed from shared-focus-top-bar.tsx ("Shared spaces ...")
        │   ├── spaces-assistant.tsx                # Renamed from focus-assistant.tsx
        │   ├── spaces-docs.ts                      # Renamed from focus-docs.ts
        │   ├── spaces-top-bar.tsx                  # Renamed from focus-top-bar.tsx ("Spaces toolbar", "Spaces workspace", "Feature in Spaces")
        │   ├── use-open-documents.ts               # Update import to ./spaces-docs
        │   ├── use-spaces-workspace.ts             # Renamed from use-focus-workspace.ts
        │   └── __tests__/
        │       ├── feature-share-dialog.test.tsx   # Update SpacesTopBar import & comments
        │       └── shared-feature-spaces-page.test.tsx # Renamed from shared-feature-focus-page.test.tsx
        ├── groups/
        │   ├── create-group-dialog.tsx             # Update helper copy to "Spaces"
        │   ├── group-members-panel.tsx             # Update helper copy to "Spaces"
        │   ├── group-nav-item.tsx                  # "Open in Spaces", onOpenSpaces/onOpenMemberSpaces
        │   ├── group-page.tsx                      # Rename onOpenFocus -> onOpenSpaces
        │   └── groups-ui.test.tsx                  # Update prop names & label assertions
        ├── settings/
        │   ├── settings-registry.ts                # Update Shortcuts description to "Spaces keys"
        │   ├── shortcuts-panel.tsx                 # S ("Open Spaces for this project"), ⌘B, ⌘. ("... in Spaces")
        │   └── settings-dialog.test.tsx            # Update "Zen mode in Spaces" & S shortcut assertions
        ├── shell/
        │   ├── app-side-nav.tsx                    # Rename onOpenFocus/onOpenGroupFocus -> onOpenSpaces/onOpenGroupSpaces
        │   ├── project-nav-item.tsx                # "Open in Spaces", onOpenSpaces
        │   ├── project-nav-item.test.tsx           # Update onOpenSpaces prop & assertions
        │   ├── collapsible-nav-tree-section.test.tsx # Update onOpenSpaces prop
        │   ├── use-session-url-sync.ts             # Update doc comment
        │   └── use-session-url-sync.test.tsx       # Test both /spaces and legacy /focus route target resolution
        └── workspaces/
            ├── workspace-detail.tsx                # "Open in Spaces", onOpenSpaces
            └── workspaces-page.tsx                 # Rename onOpenFocus -> onOpenSpaces

docs/
└── web-dashboard.md                                # Update Focus Workspace -> Spaces, /spaces route, S shortcut (preserve ERD Focus Mode)
usage.md                                            # Update Focus Workspace -> Spaces and S shortcut
```

**Structure Decision**: All runtime changes live inside the existing `apps/speckit-web` workspace (renaming the feature directory `components/focus/` to `components/spaces/` and updating its callers/tests), alongside the 3 existing Markdown documentation files. No new workspace packages, backend modules, or build pipelines are created.

## Complexity Tracking

> No Constitution Check violations. Table intentionally empty.
