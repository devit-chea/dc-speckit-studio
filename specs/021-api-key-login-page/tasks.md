# Tasks: Dedicated API Key Login Page

**Input**: Design documents from `/specs/021-api-key-login-page/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/auth-routes-and-ui.md`, `quickstart.md`

**Tests**: Required by Spec Kit Studio Constitution Principle III (Test-First Verification, red-green-refactor). Write and verify failing tests before implementing each user story.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`, `US4`)
- Exact repository-relative file paths included in every task

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm a clean green baseline in `apps/speckit-web` before introducing the auth module and `#/login` route.

- [X] T001 Verify baseline web tests and typecheck pass in `apps/speckit-web` (`pnpm --filter speckit-web test && pnpm --filter speckit-web typecheck`)

---

## Phase 2: Foundational (Auth Verification & Route Primitives)

**Purpose**: Establish the shared client-side verification helper and `#/login` route contract that all user stories build on.

**⚠️ CRITICAL**: Complete this phase before starting User Story phases so route types and pre-save verification primitives are in place.

- [X] T002 Create unit tests in `apps/speckit-web/src/components/auth/__tests__/verify-api-key.test.ts` covering `verifyApiKeyConnection` (empty/whitespace key, `200` success with trimmed key, `401` unauthorized without raw key echo, network/`5xx` unreachable error) and `isUnauthorizedError`
- [X] T003 Implement `verifyApiKeyConnection` (`VerifyApiKeyInput.baseUrl`, `VerifyApiKeyInput.apiKey`, `VerifyApiKeyResult.ok`, `VerifyApiKeyResult.kind` per `data-model.md`) and `isUnauthorizedError` in `apps/speckit-web/src/components/auth/verify-api-key.ts`

**Checkpoint**: Pre-save API key verification helper is verified and passing — user story work can begin.

---

## Phase 3: User Story 1 - Sign In with API Key on a Dedicated Standalone Login Page (Priority: P1) 🎯 MVP

**Goal**: Deliver the standalone Astryx `LoginPage` (API key input, live verification before persistence, inline `401` & unreachable errors, theme toggle, persistence disclosure) and render it immediately on first paint when signed out without flashing `AppShell` or auto-opening `SettingsDialog`.

**Independent Test**: Render `LoginPage` and signed-out `App` in `login-page.test.tsx` to verify standalone `main` landmark, `h1` heading, masked `API key` input, disabled **Sign in** button when empty, inline error/revocation banners without raw key echo, theme toggle, persistence disclosure, and zero `AppShell` / Settings modal flash.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing `LoginPage` and `App` gating**

- [X] T004 [P] [US1] Create SSR and unit tests in `apps/speckit-web/src/components/auth/__tests__/login-page.test.tsx` asserting `LoginPage` renders `role="main"`, `h1` `"Sign in with API key"`, `"Spec Kit Studio"` identity, masked `type="password"` API key input with `~/.local/state/speckit-rest/token` guidance, disabled `"Sign in"` button when empty, browser-wide persistence disclosure, light/dark toggle, inline `401`/unreachable error banners without leaking the raw key, and signed-out `App` first paint renders `LoginPage` with zero `AppShell` or Settings modal markup

### Implementation for User Story 1

- [X] T005 [US1] Build `LoginPage` (scaffolded from Astryx `login` page template with `Center`, `VStack`, `HStack`, `Card`, `Heading`, `Text`, `Banner`, `TextInput`, `Button`, `IconButton`, `Icon`, `Collapsible`, exposing `LoginSubmitPayload.apiKey` and `LoginSubmitPayload.serverInfo` per `data-model.md` and `contracts/auth-routes-and-ui.md` §2) in `apps/speckit-web/src/components/auth/login-page.tsx`
- [X] T006 [US1] Wire standalone `LoginPage` first-paint gate (`!isShareRoute && !token`), remove auto-opening of `SettingsDialog` when signed out, set browser tab title `"Sign in — Spec Kit Studio"`, disable `⌘K` and `S` workspace shortcuts while signed out/on Login, and handle `onAuthenticated` (persisting token & URLs and hydrating `serverInfo`) in `apps/speckit-web/src/app.tsx` (depends on T005)

**Checkpoint**: User Story 1 (MVP) is independently functional and all US1 tests pass.

---

## Phase 4: User Story 2 - Dedicated `#/login` Route with Safe Deep-Link Return (`?next=`) and Public Share Isolation (Priority: P1)

**Goal**: Add the dedicated `#/login` route with strict `?next=` open-redirect sanitization, in-place `history.replaceState` redirects for signed-out deep links and authenticated `#/login` visits, and strict `#/share/<token>` bypass.

**Independent Test**: Run `routes.test.ts`, `spaces-shortcut.test.ts`, and `use-agent-chat.test.tsx` to confirm `#/login` parsing, unsafe `next` rejection (external URLs, `//`, `/login`, `/share/*`), deep-link return preservation, zero Back-button redirect loops, inactive `S` shortcut on `#/login`, and untouched `#/share/<token>` isolation.

### Tests for User Story 2 ⚠️

> **NOTE: Write/update these tests FIRST and verify they FAIL before updating routing**

- [X] T007 [P] [US2] Add unit tests in `apps/speckit-web/src/routes.test.ts` for `#/login` parsing, `sanitizeLoginNext` (accepting internal `/projects/...`, `/groups/...`, `/erd/...`, `/sandbox/...` with queries; rejecting empty, `/`, `//evil`, `https://evil`, `javascript:`, backslashes, `/login`, `/share/*`), `extractNextFromHash`, `buildLoginHash`, and `resolveAuthRedirectHash` across signed-out, signed-in, legacy `/focus`, and `#/share/*` routes
- [X] T008 [P] [US2] Add test case in `apps/speckit-web/src/spaces-shortcut.test.ts` verifying `resolveSpacesShortcutHash` returns `null` on `{ page: "login" }` and update `apps/speckit-web/src/components/spaces/__tests__/shared-feature-spaces-page.test.tsx` to verify `shouldBypassWorkspaceAuth({ page: "login" })` returns `false`

### Implementation for User Story 2

- [X] T009 [US2] Add `{ page: "login"; next?: string }` (`AppRoute.page` and `AppRoute.next` constraints per `data-model.md`) and implement `sanitizeLoginNext`, `extractNextFromHash`, `buildLoginHash`, and `resolveAuthRedirectHash` in `apps/speckit-web/src/routes.ts`
- [X] T010 [US2] Integrate `resolveAuthRedirectHash` in-place via `window.history.replaceState` on mount, `hashchange`, sign-in completion (`next` return), and `token` changes, and verify `resolveActiveSidebarProjectId` / `effectiveProjectId` / `useSessionUrlSync` treat `page === "login"` cleanly in `apps/speckit-web/src/app.tsx` (depends on T009)

**Checkpoint**: User Stories 1 and 2 both pass independently — `#/login?next=...` and `#/share/<token>` isolation are fully verified.

---

## Phase 5: User Story 3 - Optional Server Endpoints Configuration During Sign-In (Priority: P2)

**Goal**: Provide a collapsible **Server endpoints** disclosure inside `LoginPage` (collapsed by default for local/proxied setups, auto-expanded when a non-default `speckit-rest` URL is saved or an unreachable error occurs) so remote/cloud users can configure and persist all four service URLs before signing in.

**Independent Test**: Run `login-page.test.tsx` verifying **Server endpoints** starts collapsed with default blank URLs, starts expanded when a custom `speckit-rest` URL is provided, and renders all four endpoint inputs (`speckit-rest URL`, `Agent gateway URL`, `Sandbox service URL`, `ERD service URL`) with proper labels and persistence on sign-in.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before wiring endpoint disclosure behavior**

- [X] T011 [P] [US3] Expand `apps/speckit-web/src/components/auth/__tests__/login-page.test.tsx` to assert `Server endpoints` is collapsed by default when `initialBaseUrl` is empty, auto-expanded when `initialBaseUrl` is non-empty or an unreachable error state is active, and exposes labelled `speckit-rest URL`, `Agent gateway URL`, `Sandbox service URL`, and `ERD service URL` fields

### Implementation for User Story 3

- [X] T012 [US3] Wire controlled `Collapsible` `"Server endpoints"` state (collapsed by default when `initialBaseUrl` is blank; auto-expanded on custom `initialBaseUrl` or `unreachable` verification error) and pass all four trimmed endpoint drafts through `LoginSubmitPayload` in `apps/speckit-web/src/components/auth/login-page.tsx` and `apps/speckit-web/src/app.tsx`

**Checkpoint**: User Stories 1, 2, and 3 all pass independently.

---

## Phase 6: User Story 4 - Session Revocation (`401`), Explicit Sign-Out, and Multi-Tab Synchronization (Priority: P2)

**Goal**: Automatically clear and redirect to `#/login` with a revocation notice when a saved key returns `401` on startup, preserve saved keys on transient offline/`5xx` errors with **Retry** + **Sign out**, add a **Sign out** action to `AppSideNav`, and keep multi-tab sign-in/sign-out synchronized seamlessly.

**Independent Test**: Run `app-side-nav` / `status-screen` / `use-agent-chat.test.tsx` / `login-page.test.tsx` verifying `Sign out` button in sidebar footer, `Retry` + `Sign out` on `StatusScreen` error state, `401` revocation recovery notice on `LoginPage`, preserved saved token on non-`401` offline errors, and cross-tab token sync.

### Tests for User Story 4 ⚠️

> **NOTE: Write/update these tests FIRST and verify they FAIL before updating `AppSideNav`, `StatusScreen`, and `App` revocation/sign-out handling**

- [X] T013 [P] [US4] Update `apps/speckit-web/src/components/shell/collapsible-nav-tree-section.test.tsx` to assert `AppSideNav` renders a `"Sign out"` icon button when `onSignOut` is provided, and add unit tests in `apps/speckit-web/src/components/auth/__tests__/login-page.test.tsx` for `StatusScreen` `error` state rendering both `"Retry"` and `"Sign out"` actions
- [X] T014 [P] [US4] Add unit tests in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx` confirming signed-out `App` renders `LoginPage` (`"Sign in with API key"`) while authenticated `#/projects/...` still hydrates from `localStorage` and `#/share/*` stays isolated

### Implementation for User Story 4

- [X] T015 [P] [US4] Add `onSignOut?: () => void` prop and `"Sign out"` `IconButton` (`LogOut` icon) to `footerIcons` in `apps/speckit-web/src/components/shell/app-side-nav.tsx`
- [X] T016 [P] [US4] Remove dead `"no-token"` branch and add optional `secondaryActionLabel` + `onSecondaryAction` props to `StatusScreen` (`"error"` state) in `apps/speckit-web/src/components/shell/status-screen.tsx`
- [X] T017 [US4] Update `refreshGlobal` `catch` in `apps/speckit-web/src/app.tsx` to handle `isUnauthorizedError(e)` by clearing the saved token and redirecting to `#/login` with revocation notice while preserving the token on transient errors (passing `secondaryActionLabel="Sign out"` + `onSecondaryAction={clearConnectionToken}` to `StatusScreen`), wire `onSignOut={clearConnectionToken}` on `AppSideNav`, and ensure cross-tab sign-in/sign-out updates `route` and closes Settings cleanly (depends on T015, T016)

**Checkpoint**: All four user stories work and pass independently.

---

## Phase 7: Polish, Documentation & Verification

**Purpose**: Synchronize documentation, validate Astryx built-output compliance, and run the full monorepo verification ladder.

- [X] T018 [P] Update `apps/speckit-web/README.md`, `docs/web-dashboard.md`, and `usage.md` per `contracts/auth-routes-and-ui.md` §4 to document the dedicated `#/login` API key sign-in flow, optional Server endpoints disclosure, Sign out, and `src/components/auth/` layout entry
- [X] T019 Run full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm --filter speckit-web exec astryx doctor --built dist`, `pnpm test`, and `pnpm --filter @speckit-studio/specify-cli test`) per `specs/021-api-key-login-page/quickstart.md` §1 and confirm every check passes cleanly

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — baseline check (`T001`).
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T002` → `T003`). Provides pre-save verification primitives used by `LoginPage` and `App`.
- **Phase 3 (US1 - P1, MVP)**: Depends on Phase 2 (`T004` → `T005` → `T006`).
- **Phase 4 (US2 - P1)**: Depends on Phase 2; coordinates `app.tsx` cleanly after `T006` (`T007`+`T008` → `T009` → `T010`).
- **Phase 5 (US3 - P2)**: Depends on Phase 3 (`T011` → `T012`).
- **Phase 6 (US4 - P2)**: Depends on Phases 3 & 4 (`T013`+`T014` → `T015`+`T016` → `T017`).
- **Phase 7 (Polish)**: Depends on Phases 3–6 (`T018` → `T019`).

### Parallel Opportunities

```bash
# Phase 4 (US2) tests in parallel:
T007 + T008  # routes.test.ts + spaces-shortcut/shared-feature-spaces-page tests

# Phase 6 (US4) tests & leaf components in parallel:
T013 + T014  # sidebar/status-screen tests + use-agent-chat tests
T015 + T016  # app-side-nav.tsx + status-screen.tsx
```

---

## Implementation Strategy

### MVP First (User Stories 1 & 2)

1. Complete Phase 1 (Baseline) + Phase 2 (`verify-api-key.ts` TDD).
2. Complete Phase 3 (US1 — Standalone Astryx `LoginPage` + zero-flash gate).
3. Complete Phase 4 (US2 — `#/login?next=...` routing, open-redirect sanitization, `#/share/*` isolation).
4. Validate MVP independently with `pnpm --filter speckit-web test`.

### Incremental Delivery

1. Phases 1–4 → Core `#/login` API-key authentication with deep-link return (MVP).
2. Phase 5 (US3) → Collapsible Server endpoints for cloud/remote deployments.
3. Phase 6 (US4) → Startup `401` revocation recovery, offline Retry + Sign out, sidebar Sign out, and multi-tab sync.
4. Phase 7 (Polish) → Documentation updates + `astryx doctor --built dist` + full monorepo verification ladder.
