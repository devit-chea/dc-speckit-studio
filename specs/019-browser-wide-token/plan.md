# Implementation Plan: Browser-Wide Token Persistence in Spec Kit Web

**Branch**: `019-browser-wide-token` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/019-browser-wide-token/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Move `speckit-web`'s saved workspace bearer token from tab-scoped `sessionStorage` to browser-wide origin-scoped `localStorage` so that saving the token once works across all newly opened tabs, new windows, page reloads, and browser restarts within the same browser profile. Introduce a small, testable `token-storage.ts` module supporting automatic one-time legacy `sessionStorage` → `localStorage` migration, cross-tab synchronization via the native `window` `"storage"` event, explicit token clearing across all open tabs, graceful fallback when browser-wide storage is unavailable, updated Connection settings UI and copy, and strict isolation of public read-only `#/share/*` views.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`) on Node.js `>= 20`

**Primary Dependencies**: React 19.1, Vite 6.3, `@astryxdesign/core` (`Button`, `SettingsCard`/`SettingsRow`, `Text`, `TextInput`), `@speckit-studio/client/browser` (no new dependencies)

**Storage**: Browser Web Storage (`window.localStorage` primary under key `speckit_studio_token`; legacy read/migration and error-fallback via `window.sessionStorage`)

**Testing**: Vitest 5 (`pnpm --filter speckit-web test` with deterministic in-memory storage/window fakes and `react-dom/server` SSR assertions; no live browser or network calls)

**Target Platform**: Modern desktop & mobile web browsers serving `apps/speckit-web` (local `127.0.0.1` or cloud origin)

**Project Type**: Single frontend web application package (`apps/speckit-web`) within the `speckit-studio` pnpm monorepo

**Performance Goals**: Synchronous initial token hydration on first paint (< 1 ms, zero unauthenticated UI flash); cross-tab update/clear propagation via native `storage` events in < 1 second (typically < 10 ms)

**Constraints**: Zero backend/API contract changes; zero new npm packages; preserve Astryx-only UI rules (no raw `<div>` or hardcoded CSS values, pass `astryx doctor --built dist`); preserve `#/share/*` public share isolation; never expose raw token in URLs, logs, titles, or error banners

**Scale/Scope**: Single-user/multi-tab browser client (`apps/speckit-web`) covering 1 new utility module, 1 new unit test file, surgical updates to 5 existing source files, 2 test files, and 2 documentation files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Pre-Design & Post-Design Gate Evaluation

| Constitution Principle | Pre-Design Status | Post-Design Status | Compliance Evidence |
|---|---|---|---|
| **I. Spec-First & Contract-Driven Development** | PASS | PASS | Validated specification in `specs/019-browser-wide-token/spec.md` (16/16 checklist pass); internal client module and UI contracts explicitly defined in `contracts/browser-token-storage.md`; no HTTP/OpenAPI/SDK breaking changes. |
| **II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)** | PASS | PASS | Server loopback defaults, Origin/CSRF checks, and SHA-256 constant-time API-key verification remain untouched. Raw tokens remain masked in inputs, excluded from URLs/logs/titles/errors, and strictly isolated from public `#/share/*` views (`shouldBypassWorkspaceAuth`). Adds explicit `Clear token` control and shared-computer warning copy for browser-wide persistence hygiene. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS | PASS | Deterministic Vitest unit & component tests designed with injectable in-memory `TokenStorageLike` and `TokenWindowLike` fakes (no network or external daemons), written red-first before implementation; all existing tests preserved without weakening. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS | PASS | No SQLite schemas, migrations, or server state files modified. Client storage migration (`sessionStorage` → `localStorage`) is automatic, non-destructive, and fully reversible via `Clear token`. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | PASS | One small cohesive module (`src/token-storage.ts`, ~110 lines) re-exported from `src/api.ts`; zero speculative abstractions or new dependencies. Connection settings UI uses existing Astryx `SettingsRow`, `Button` (`variant="destructive"`), and `Text` (`role="status"`) with keyboard accessibility and WCAG AA contrast. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | PASS | No raw tokens logged or exposed; all storage reads/writes are bounded synchronous operations wrapped in `try/catch` with explicit degraded-storage user status feedback. |

**Gate Result**: ALL GATES PASS (no violations; no Complexity Tracking exceptions required).

## Project Structure

### Documentation (this feature)

```text
specs/019-browser-wide-token/
├── plan.md                              # This file (/speckit-plan command output)
├── research.md                          # Phase 0 output (/speckit-plan command)
├── data-model.md                        # Phase 1 output (/speckit-plan command)
├── quickstart.md                        # Phase 1 output (/speckit-plan command)
├── contracts/
│   └── browser-token-storage.md         # Phase 1 client storage & UI contract
└── tasks.md                             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
apps/speckit-web/
├── README.md                                            # Update token persistence documentation (FR-009)
└── src/
    ├── token-storage.ts                                 # NEW: localStorage token CRUD, legacy sessionStorage migration, safe fallback, cross-tab storage listener
    ├── token-storage.test.ts                            # NEW: unit tests for load/save/clear/migrate/fallback/cross-tab sync
    ├── api.ts                                           # Re-export loadSavedToken, saveToken, clearSavedToken, subscribeToTokenChanges, TokenSaveResult
    ├── app.tsx                                          # Subscribe to cross-tab token changes (bypassed on #/share/*), wire clearConnectionToken & tokenStorageWarning
    └── components/
        ├── agent/
        │   └── use-agent-chat.test.tsx                  # Verify initial refresh render with browser-wide token storage
        └── settings/
            ├── connection-panel.tsx                     # Updated browser-wide copy, Clear token SettingsRow/Button, unsaved-draft preservation, storage warning display
            ├── settings-dialog.tsx                      # Forward optional onClearToken & tokenStorageWarning props
            ├── settings-dialog.test.tsx                 # Assert updated copy, Clear token enabled/disabled states, degraded storage warning
            └── settings-registry.ts                     # Keep/align Bearer token search metadata with browser-wide persistence

docs/
└── web-dashboard.md                                     # Document browser-wide token persistence & Clear token guidance (FR-009)
```

**Structure Decision**: Feature changes are confined cleanly to the existing `apps/speckit-web` frontend workspace package (plus user-facing docs in `apps/speckit-web/README.md` and `docs/web-dashboard.md`). Extracting `src/token-storage.ts` keeps `src/api.ts` minimal while making storage migration, error fallbacks, and cross-tab `storage` event handling independently unit-testable with zero DOM/browser test harness overhead.

## Complexity Tracking

No Constitution Check violations — table intentionally omitted.
