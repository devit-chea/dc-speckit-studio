# Implementation Plan: Dedicated API Key Login Page

**Branch**: `021-api-key-login-page` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/021-api-key-login-page/spec.md`

## Summary

Replace the current unauthenticated Studio entry flow (empty `AppShell` + `StatusScreen` + auto-opened `SettingsDialog`) with a dedicated, standalone **Sign in with API key** page at `#/login` built on Astryx's `login` page template. Signed-out workspace visits render `LoginPage` immediately on first paint (zero shell flash) and normalize in place to `#/login?next=<safeInternalPath>` via `history.replaceState` while public `#/share/<token>` links bypass login strictly. Submissions trim and verify the candidate API key against `GET /v1/server/info` *before* saving to browser-wide `localStorage`, distinguishing `401 Unauthorized` (inline invalid-key error without saving) from unreachable/network errors (auto-expanding a collapsible **Server endpoints** section). Previously saved keys rejected with `401` on startup clear and redirect to `#/login` with an expiration notice, transient offline errors retain the saved key with **Retry** + **Sign out**, an explicit **Sign out** button is added to the sidebar footer, and sign-in/sign-out synchronize automatically across open browser tabs.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 20` (`>= 22` workspace baseline)

**Primary Dependencies**: React 19.1, Vite 6.3, `@astryxdesign/core` (`^0.7.17`), `lucide-react` (`^0.511.0`), `@speckit-studio/client` (workspace)

**Storage**: Existing browser-wide `localStorage` via `token-storage.ts` (`speckit_studio_token` with `storage` cross-tab sync and graceful in-memory fallback) and `api.ts` (`speckit_studio_*_url`, `speckit_studio_mode`); no relational database or backend storage changes

**Testing**: Vitest 5 (`pnpm --filter speckit-web test`, `pnpm test`), TypeScript typecheck (`pnpm typecheck`), Vite production build (`pnpm build`), Astryx doctor (`astryx doctor --built dist`), CLI drift suite (`packages/specify-cli/test/drift.test.ts`)

**Target Platform**: Modern desktop/mobile browsers served by `apps/speckit-web` (SPA with hash routing)

**Project Type**: Monorepo web application (`apps/speckit-web`) + repository Markdown documentation

**Performance Goals**: Zero-flash first paint on `#/login`, single `GET /v1/server/info` verification call reused immediately on workspace entry (no redundant duplicate verification on login)

**Constraints**: Zero raw `<div>`/`<span>` or hardcoded hex/px in Astryx UI (`astryx doctor --built dist` must pass); strict open-redirect validation on `?next=`; zero secret leakage in URLs, error banners, or logs; strict public bypass preserved for `#/share/<token>`

**Scale/Scope**: ~10 source/test files in `apps/speckit-web` (new `src/components/auth/` feature directory + updates to `routes.ts`, `app.tsx`, `app-side-nav.tsx`, `status-screen.tsx`) and 3 documentation files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Pre-Research Gate | Post-Design Re-Check | Evidence / Notes |
| --------- | ----------------- | -------------------- | ---------------- |
| **I. Spec-First & Contract-Driven Development** | PASS | PASS | Ratified `spec.md` (16/16 checks passed) + explicit routing/verification/UI contract in `contracts/auth-routes-and-ui.md`. Reuses existing `GET /v1/server/info` contract; zero breaking API changes. |
| **II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)** | PASS | PASS | Strictly validates `?next=` against open redirects/loops/external schemes (`sanitizeLoginNext`), verifies keys before saving, masks input (`type="password"`, spellcheck/autocorrect off), never echoes raw keys in errors/URLs/logs, keeps `#/share/<token>` strictly isolated from workspace auth (`shouldBypassWorkspaceAuth`). |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS | PASS | Deterministic unit & SSR tests written red-green-refactor for `routes.ts` (`sanitizeLoginNext`, `resolveAuthRedirectHash`), `verify-api-key.ts` (`200`/`401`/network/empty with stub client), `LoginPage`, `StatusScreen`, `AppSideNav`, and `App` first-paint/cross-tab transitions. Zero network calls in unit tests. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS | PASS | Reuses existing `token-storage.ts` browser persistence with graceful fallback; transient offline errors never destroy saved credentials; explicit Sign out clears browser token intentionally. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | PASS | Co-located feature folder `apps/speckit-web/src/components/auth/` (`login-page.tsx`, `verify-api-key.ts`, `__tests__/`), targeting ~300 lines max per file, built strictly from Astryx `login` template components/tokens with WCAG AA semantics and verified via `astryx doctor --built dist`. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | PASS | Client-side only; avoids duplicate concurrent verification submissions via in-flight guard and never logs secrets. |
| **Development Workflow & Quality Gates** | PASS | PASS | Verified with `pnpm typecheck`, `pnpm build`, `astryx doctor --built dist`, `pnpm test`, CLI drift test, and synchronized doc updates (`apps/speckit-web/README.md`, `docs/web-dashboard.md`, `usage.md`). |

## Project Structure

### Documentation (this feature)

```text
specs/021-api-key-login-page/
├── plan.md                         # This file (/speckit-plan command output)
├── research.md                     # Phase 0 output (/speckit-plan command)
├── data-model.md                   # Phase 1 output (/speckit-plan command)
├── quickstart.md                   # Phase 1 output (/speckit-plan command)
├── contracts/
│   └── auth-routes-and-ui.md       # Phase 1 route, verification, UI & docs contract
├── checklists/
│   └── requirements.md             # Spec quality checklist
└── tasks.md                        # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
apps/speckit-web/
├── README.md                                         # Document #/login flow & src/components/auth/
└── src/
    ├── routes.ts                                     # Add { page: "login", next? }, sanitizeLoginNext, extractNextFromHash, buildLoginHash, resolveAuthRedirectHash
    ├── routes.test.ts                                # TDD tests for #/login, ?next= sanitization, and auth redirect matrix
    ├── app.tsx                                       # Standalone LoginPage gate, history.replaceState auth redirect, 401 revocation recovery, disabled shortcuts on Login, Sign out wiring
    ├── spaces-shortcut.test.ts                       # Verify S shortcut is inactive on #/login
    └── components/
        ├── auth/                                     # New cohesive auth feature module
        │   ├── verify-api-key.ts                     # Pre-save serverInfo verification + isUnauthorizedError helper
        │   ├── login-page.tsx                        # Standalone Astryx LoginPage (API key form + collapsible Server endpoints + theme toggle)
        │   └── __tests__/
        │       ├── verify-api-key.test.ts            # Unit tests for empty/200/401/unreachable verification
        │       └── login-page.test.tsx               # SSR & behavior tests for LoginPage & App signed-out first paint
        ├── agent/
        │   └── use-agent-chat.test.tsx               # Keep existing cross-tab & first-paint tests green; verify signed-out renders LoginPage
        └── shell/
            ├── app-side-nav.tsx                      # Add Sign out IconButton in footerIcons + onSignOut prop
            ├── collapsible-nav-tree-section.test.tsx # Verify Sign out action in AppSideNav footer
            └── status-screen.tsx                     # Remove dead "no-token" state; add secondaryActionLabel/onSecondaryAction ("Sign out") on "error" state

docs/
└── web-dashboard.md                                  # Document #/login page, Server endpoints disclosure, and Sign out
usage.md                                              # Update initial sign-in guidance to #/login
```

**Structure Decision**: Introduce a small, cohesive `apps/speckit-web/src/components/auth/` feature directory (pure verification helper + Astryx `LoginPage` component + co-located tests) integrated cleanly into `routes.ts`, `app.tsx`, `app-side-nav.tsx`, and `status-screen.tsx`. No new workspace packages or backend changes required.

## Complexity Tracking

> No Constitution Check violations. Table intentionally empty.
