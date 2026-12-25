---

description: "Actionable, dependency-ordered task list for Read-Only Feature Share Mode in Project Focus"
---

# Tasks: Read-Only Feature Share Mode in Project Focus

**Input**: Design documents from `/specs/018-focus-feature-share/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/rest-api.md](./contracts/rest-api.md), [contracts/ui-routes-and-views.md](./contracts/ui-routes-and-views.md), [quickstart.md](./quickstart.md)

**Tests**: Required by Constitution Principle III (**Test-First Verification — NON-NEGOTIABLE**). Write failing deterministic unit/integration tests FIRST in each user story phase before implementing production code.

**Organization**: Tasks are grouped by user story (`US1`–`US4`) in priority order to enable independent implementation, verification, and incremental delivery.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — used in user story phases only
- Exact repository file paths are included in every task description

## Path Conventions

- **REST Backend**: `apps/speckit-rest/src/`, `apps/speckit-rest/test/`
- **Typed SDK**: `packages/client/src/`, `packages/client/test/`
- **Web App**: `apps/speckit-web/src/`
- **Docs**: `docs/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Shared audit telemetry fields, typed client DTOs, and client hash route definitions needed across all stories.

- [X] T001 Extend `TelemetryMetadata` with `TelemetryMetadata.feature` and `TelemetryMetadata.shareId` per `data-model.md` in `apps/speckit-rest/src/modules/telemetry/telemetry.types.ts` and `apps/speckit-rest/src/modules/telemetry/telemetry.middleware.ts`, and add `req.headers["x-share-token"]` to `fastifyLogger.redact` in `apps/speckit-rest/src/main.ts`
- [X] T002 [P] Define share DTO and projection types (`ShareStatus`, `FeatureShareInfo`, `CreateFeatureShareInput`, `ListFeatureSharesResponse`, `CreateFeatureShareResponse`, `RevokeFeatureShareResponse`, `SharedFeatureContext`, `SharedFeatureDocument`) per `data-model.md` and `contracts/rest-api.md` in `packages/client/src/types.ts` and re-export from `packages/client/src/index.ts`
- [X] T003 [P] Add `{ page: "share"; token: string; file?: string }` to `AppRoute`, implement `#/share/<token>` parsing in `parseHashRoute`, and export `buildShareHash` and `buildShareUrl` per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/routes.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core `SharesModule` schema validation, `0600`/`0700` atomic state storage, constant-time token verification, IP rate limiting, and OpenAPI definitions that block all user stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Create Zod input schemas, CSPRNG token/ID generators (`fs_<43base64url>`, `shr_<16hex>`), and `deriveShareStatus` enforcing `PersistedFeatureShare.id`, `PersistedFeatureShare.projectId`, `PersistedFeatureShare.feature`, `PersistedFeatureShare.label`, `PersistedFeatureShare.tokenHash`, `PersistedFeatureShare.token`, `PersistedFeatureShare.expiresAt`, `PersistedFeatureShare.revokedAt`, and `FeatureShareInfo.status` per `data-model.md` and `contracts/rest-api.md` in `apps/speckit-rest/src/modules/shares/shares.schemas.ts`
- [X] T005 [P] Implement atomic `0600`/`0700` state-file persistence (`loadSharesFile`, `saveSharesFile`, and per-feature 200-record retention pruning) enforcing `PersistedSharesFile.version` and `PersistedSharesFile.shares` per `data-model.md` in `apps/speckit-rest/src/modules/shares/shares-fs.ts`
- [X] T006 Implement `SharesService` core state container, constant-time SHA-256 token verification (`crypto.timingSafeEqual`), active-share bound (`50` per feature), uniform `404 share_unavailable` error builder, and per-IP `ThrottlerStorage` rate limiting (`share-ip:<ip>`) in `apps/speckit-rest/src/modules/shares/shares.service.ts`
- [X] T007 Wire `SharesModule` (`SharesService` provider) in `apps/speckit-rest/src/modules/shares/shares.module.ts` and register it in `apps/speckit-rest/src/app.module.ts`
- [X] T008 [P] Register `shareTokenAuth` (`X-Share-Token`) security scheme and document all 5 share endpoints per `contracts/rest-api.md` in `apps/speckit-rest/src/modules/meta/openapi.ts` and `apps/speckit-rest/src/modules/meta/openapi-paths.ts`

**Checkpoint**: Foundation ready — `SharesModule` compiles, persists atomically, rate-limits, and validates share records; user story implementation can now begin.

---

## Phase 3: User Story 1 - Create and Copy a Unique Read-Only Feature Share Link (Priority: P1) 🎯 MVP

**Goal**: Authenticated users in Project Focus Mode can generate a unique unguessable share link scoped strictly to the active feature (with optional label and expiration), copy the URL in one click, and see it persisted across reloads.

**Independent Test**: Open a project feature in Focus Mode, open the Share dialog, create a link with optional label/expiration, confirm a unique `#/share/fs_...` URL is generated and copyable, and reload to confirm persistence in `<stateDir>/shares.json` (`0600`).

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T012–T016**

- [X] T009 [P] [US1] Write failing REST integration tests for `POST` and `GET /v1/projects/:projectId/sdd/features/:feature/shares` (CSPRNG distinct tokens, optional `label` & `expiresInHours`, `409 share_limit_exceeded` at 50 active, `403 read_only_mode` on `POST` while `GET` stays allowed, `0600` `shares.json` persistence, audit `share.create`/`share.list` without raw token) in `apps/speckit-rest/test/shares.test.ts`
- [X] T010 [P] [US1] Write failing SDK unit tests for `BrowserSpecKitRestClient.createFeatureShare` and `listFeatureShares` in `packages/client/test/shares-client.test.ts`
- [X] T011 [P] [US1] Write failing web component tests for `FeatureShareDialog` share creation, one-click clipboard copy feedback, disabled Share trigger when no feature is selected, and omission of the Share trigger in `group-focus` mode in `apps/speckit-web/src/components/focus/__tests__/feature-share-dialog.test.tsx`

### Implementation for User Story 1

- [X] T012 [US1] Implement `createShare` and `listShares` in `apps/speckit-rest/src/modules/shares/shares.service.ts` populating `PersistedFeatureShare.createdByKeyId`, `PersistedFeatureShare.createdByKeyName`, `PersistedFeatureShare.createdAt`, `PersistedFeatureShare.updatedAt` and mapping to `FeatureShareInfo.id`, `FeatureShareInfo.projectId`, `FeatureShareInfo.feature`, `FeatureShareInfo.label`, `FeatureShareInfo.status`, `FeatureShareInfo.token`, `FeatureShareInfo.createdBy`, `FeatureShareInfo.createdAt`, `FeatureShareInfo.updatedAt`, `FeatureShareInfo.expiresAt`, `FeatureShareInfo.revokedAt` per `data-model.md`, with telemetry actions `share.create` and `share.list`
- [X] T013 [US1] Implement authenticated `GET` and `@Mutating() POST` routes under `v1/projects/:projectId/sdd/features/:feature/shares` per `contracts/rest-api.md` in `apps/speckit-rest/src/modules/shares/feature-shares.controller.ts` and register it in `apps/speckit-rest/src/modules/shares/shares.module.ts`
- [X] T014 [P] [US1] Add `listFeatureShares` and `createFeatureShare` methods to `BrowserSpecKitRestClient` in `packages/client/src/browser.ts`
- [X] T015 [US1] Build `FeatureShareDialog` creation form (optional label input, expiration preset selector, submit button, newly generated URL callout, one-click Copy button with `"Copied"` feedback, readonly banner) per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/components/focus/feature-share-dialog.tsx`
- [X] T016 [US1] Add Share button to `apps/speckit-web/src/components/focus/focus-top-bar.tsx` (disabled with tooltip when no feature is selected) and wire `FeatureShareDialog` for regular project Focus Mode in `apps/speckit-web/src/components/project-focus-page.tsx`

**Checkpoint**: User Story 1 is independently functional and verified — authenticated users can create, persist, and copy scoped feature share links.

---

## Phase 4: User Story 2 - Browse a Shared Feature in Read-Only Focus Mode (Priority: P1) 🎯 MVP

**Goal**: External stakeholders opening `#/share/<token>` in a fresh browser with no workspace credentials experience a clean, live, read-only Focus Mode strictly scoped to that single feature's files, outline, and task checklist.

**Independent Test**: Open a valid `#/share/fs_...` URL in a credential-free browser session, verify rendered feature documents, `Spec`/`Plan`/`Tasks` tabs (no `Constitution`), feature-only navigator, `Outline` + `Tasks` sidebar (no `Agent`), Zen/panel/theme toggles, live reload after edits, and server-side denial of all out-of-scope, mutating, and path-traversal requests.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T021–T028**

- [X] T017 [P] [US2] Write failing REST integration and security tests for `GET /v1/shared/feature` and `GET /v1/shared/feature/files/*` (`X-Share-Token` header auth, live file & task reads, single-feature isolation blocking `constitution.md`/`extensions.yml`/bugs/ideas/other features/`..`/hidden dot-segments/symlink escapes/`>1MiB` files, uniform `404 share_unavailable` on missing/malformed/unknown/expired/unregistered-project/deleted-feature, per-IP `429` rate limit, `--readonly` still readable, `share.read`/`share.read_file`/`share.denied` telemetry and Fastify log redaction with zero raw token leakage) in `apps/speckit-rest/test/shares.test.ts`
- [X] T018 [P] [US2] Write failing SDK unit tests for tokenless `BrowserShareClient` (`getSharedFeature`, `readSharedFeatureFile`, sends `X-Share-Token` without `Authorization` header) in `packages/client/test/shares-client.test.ts`
- [X] T019 [P] [US2] Write failing hash-route tests for `#/share/<token>`, empty `#/share/`, `buildShareHash`, and `buildShareUrl` in `apps/speckit-web/src/routes.test.ts`
- [X] T020 [P] [US2] Write failing web component tests for `SharedFeatureFocusPage` (read-only badge, `Spec`/`Plan`/`Tasks` tabs excluding `Constitution`, feature-only navigator, `Outline` + `Tasks` sidebar excluding `Agent`, Zen/panel/theme controls, empty feature state, uniform unavailable screen on `share_unavailable` or empty token) and `app.tsx` unauthenticated `#/share/...` bypass (`SettingsDialog` stays closed, zero authenticated fetches, `⌘K`/`f` suppressed) in `apps/speckit-web/src/components/focus/__tests__/shared-feature-focus-page.test.tsx`

### Implementation for User Story 2

- [X] T021 [US2] Implement `getSharedFeature` and `readSharedFeatureFile` in `apps/speckit-rest/src/modules/shares/shares.service.ts` returning `SharedFeatureContext.projectName`, `SharedFeatureContext.feature`, `SharedFeatureContext.label`, `SharedFeatureContext.expiresAt`, `SharedFeatureContext.files`, `SharedFeatureContext.defaultFile`, `SharedFeatureContext.tasks` and `SharedFeatureDocument.feature`, `SharedFeatureDocument.path`, `SharedFeatureDocument.content` per `data-model.md`, enforcing `sdd-parsers.ts` path/symlink confinement and `MAX_FILE_BYTES`, uniform `404 share_unavailable` on invalid/orphaned shares, and `share.read`/`share.read_file`/`share.denied` telemetry
- [X] T022 [US2] Implement `@Public()` `GET /v1/shared/feature` and `GET /v1/shared/feature/files/*` (`@Param("*")`) routes reading `X-Share-Token` and enforcing IP rate limiting per `contracts/rest-api.md` in `apps/speckit-rest/src/modules/shares/shared-access.controller.ts` and register it in `apps/speckit-rest/src/modules/shares/shares.module.ts`
- [X] T023 [P] [US2] Implement `BrowserShareClient` in `packages/client/src/browser.ts`, export it from `packages/client/src/index.ts`, and add `createShareClient` helper in `apps/speckit-web/src/api.ts`
- [X] T024 [P] [US2] Create `SharedFocusTopBar` with project name, feature slug, `"Read-only shared view"` badge, `Spec`/`Plan`/`Tasks` tabs (no `Constitution`), and reload/panel/Zen/theme toggles per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/components/focus/shared-focus-top-bar.tsx`
- [X] T025 [P] [US2] Create `SharedDocumentNavigator` scoped exclusively to `shared.files` with filter input and refresh button per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/components/focus/shared-document-navigator.tsx`
- [X] T026 [P] [US2] Create `SharedFocusSidebar` containing `Outline` and `Tasks` tabs only (excluding `Agent` tab) per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/components/focus/shared-focus-sidebar.tsx`
- [X] T027 [US2] Implement `SharedFeatureFocusPage` composing `SharedFocusTopBar`, `SharedDocumentNavigator`, `DocumentCanvas` (`viewMode="render"`, `isReadonly={true}`), `SharedFocusSidebar`, `⌘B`/`⌘.` shortcuts, live reload, empty feature state, and uniform unavailable `EmptyState` in `apps/speckit-web/src/components/focus/shared-feature-focus-page.tsx`
- [X] T028 [US2] Add unauthenticated `route.page === "share"` bypass in `apps/speckit-web/src/app.tsx` (suppressing `SettingsDialog` auto-open, authenticated workspace fetches, and authenticated keyboard shortcuts, and setting shared `document.title`)

**Checkpoint**: User Stories 1 AND 2 together deliver the complete, independently testable read-only Feature Share Mode MVP.

---

## Phase 5: User Story 3 - Revoke and Manage Active Feature Share Links (Priority: P2)

**Goal**: Project owners can view all share links for a feature (with label, timestamps, and `Active`/`Expired`/`Revoked` status), copy active links, and immediately revoke any active link after explicit confirmation.

**Independent Test**: Create a share link, verify a recipient can read it, revoke it via the two-step confirmation in `FeatureShareDialog`, confirm `token` is wiped and status transitions to `Revoked`, and verify subsequent `/v1/shared/*` requests immediately fail with `404 share_unavailable`.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T032–T035**

- [X] T029 [P] [US3] Write failing REST integration tests for `DELETE /v1/projects/:projectId/sdd/features/:feature/shares/:shareId` (missing `confirm=true` returns `400 confirmation_required`, confirmed revoke clears `PersistedFeatureShare.token` and sets `revokedAt`, immediate `404 share_unavailable` on subsequent `/v1/shared/*` reads, idempotent repeat revoke, `403 read_only_mode` under `--readonly`, `share.revoke` telemetry) in `apps/speckit-rest/test/shares.test.ts`
- [X] T030 [P] [US3] Write failing SDK unit test for `BrowserSpecKitRestClient.revokeFeatureShare` (`?confirm=true`) in `packages/client/test/shares-client.test.ts`
- [X] T031 [P] [US3] Write failing web component tests for `FeatureShareDialog` share link list (`Active`/`Expired`/`Revoked` badges, Copy on active links only, inline two-step `Revoke` → `Confirm revoke`/`Cancel` flow, disabled revoke under `isReadonly`) in `apps/speckit-web/src/components/focus/__tests__/feature-share-dialog.test.tsx`

### Implementation for User Story 3

- [X] T032 [US3] Implement `revokeShare` in `apps/speckit-rest/src/modules/shares/shares.service.ts` updating `PersistedFeatureShare.revokedAt` and `PersistedFeatureShare.updatedAt`, wiping `PersistedFeatureShare.token` (`undefined`), projecting `FeatureShareInfo.status` (`"revoked"`) and `FeatureShareInfo.token` (`null`) per `data-model.md`, persisting atomically, and emitting `share.revoke` telemetry
- [X] T033 [US3] Add `@Mutating() DELETE :shareId` handler enforcing `?confirm=true` per `contracts/rest-api.md` in `apps/speckit-rest/src/modules/shares/feature-shares.controller.ts`
- [X] T034 [P] [US3] Add `revokeFeatureShare(projectId, feature, shareId, { confirm: true })` to `BrowserSpecKitRestClient` in `packages/client/src/browser.ts`
- [X] T035 [US3] Add existing share links list (`Active`/`Expired`/`Revoked` non-color status badges, timestamps, active-link Copy button, and inline two-step `Revoke` → `Confirm revoke` / `Cancel` confirmation) per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/components/focus/feature-share-dialog.tsx`

**Checkpoint**: User Story 3 is complete — owners have full lifecycle visibility and instant, confirmation-gated revocation.

---

## Phase 6: User Story 4 - Deep-Link to a Specific Document Inside a Shared Feature (Priority: P3)

**Goal**: Stakeholders browsing a shared feature see the URL update when selecting documents (`#/share/<token>?file=<relPath>`) and can share that URL so another reviewer opens the exact file directly, with safe fallback for missing or invalid paths.

**Independent Test**: Open a shared link, navigate to `plan.md` or `contracts/rest-api.md`, verify URL updates to `?file=...`, open that URL in a new tab to verify the exact file loads directly, and verify a bogus or traversal `?file=` shows a safe warning banner with a fallback action to the default document.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T038**

- [X] T036 [P] [US4] Write failing route tests for `#/share/<token>?file=plan.md` and nested `#/share/<token>?file=contracts/rest-api.md` round-tripping in `apps/speckit-web/src/routes.test.ts`
- [X] T037 [P] [US4] Write failing web component tests for `SharedFeatureFocusPage` `initialFile` opening, URL sync callback on document change, and missing/rejected `?file=` warning banner with fallback to `defaultFile` in `apps/speckit-web/src/components/focus/__tests__/shared-feature-focus-page.test.tsx`

### Implementation for User Story 4

- [X] T038 [US4] Wire `initialFile` resolution, `window.history.replaceState` URL synchronization (`buildShareHash(token, file)`), and missing/invalid deep-link warning `Banner` with fallback to `shared.defaultFile` per `contracts/ui-routes-and-views.md` in `apps/speckit-web/src/components/focus/shared-feature-focus-page.tsx` and `apps/speckit-web/src/app.tsx`

**Checkpoint**: All 4 user stories are independently functional and tested.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Security documentation updates and full workspace verification ladder.

- [X] T039 [P] Document the public `X-Share-Token` capability boundary, per-IP rate limiting, uniform `404 share_unavailable` denial, and `0600` `shares.json` storage in `docs/security.md`
- [X] T040 Run full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, `packages/specify-cli/test/drift.test.ts`) and execute end-to-end validation steps in `specs/018-focus-feature-share/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — start immediately (`T001`, `T002`, `T003` can run in parallel).
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T001`–`T003`) — **BLOCKS** all user stories (`T004` → `T006` → `T007`; `T005` and `T008` run in parallel).
- **Phase 3 (US1 — P1)** & **Phase 4 (US2 — P1)**: Both depend on Phase 2. US1 creates links; US2 reads links. Backend tests for US2 can seed shares via `SharesService` or US1's `POST` endpoint, so completing US1 → US2 sequentially (or in parallel across backend/web tracks) delivers the MVP cleanly.
- **Phase 5 (US3 — P2)**: Depends on Phase 2 and builds onto `feature-shares.controller.ts` & `feature-share-dialog.tsx` from US1.
- **Phase 6 (US4 — P3)**: Depends on Phase 4 (`SharedFeatureFocusPage` & `routes.ts`).
- **Phase 7 (Polish)**: Depends on completion of all desired user stories.

### Within Each User Story

1. Write failing tests first (`[P]` test tasks can run together) and verify they fail.
2. Implement backend service & controller changes (`apps/speckit-rest`).
3. Implement typed SDK methods (`packages/client`, often parallelizable with web UI components once types exist from `T002`).
4. Implement web UI components and route/page integration (`apps/speckit-web`).
5. Re-run story tests to confirm green before advancing.

---

## Parallel Opportunities & Examples

### Parallel Example: Phase 1 + Phase 2

```bash
# Phase 1 parallel batch:
T001: TelemetryMetadata extensions in apps/speckit-rest/src/modules/telemetry/
T002: Client share types in packages/client/src/types.ts
T003: Share hash routes in apps/speckit-web/src/routes.ts

# Phase 2 parallel batch (after T004):
T005: Atomic 0600 shares-fs.ts persistence
T008: OpenAPI security scheme & paths in apps/speckit-rest/src/modules/meta/
```

### Parallel Example: User Story 2 (Read-Only Shared Focus Mode)

```bash
# Failing tests batch (disjoint test files):
T017: apps/speckit-rest/test/shares.test.ts
T018: packages/client/test/shares-client.test.ts
T019: apps/speckit-web/src/routes.test.ts
T020: apps/speckit-web/src/components/focus/__tests__/shared-feature-focus-page.test.tsx

# Parallel SDK + subcomponent implementation batch:
T023: BrowserShareClient in packages/client/src/browser.ts + apps/speckit-web/src/api.ts
T024: SharedFocusTopBar in apps/speckit-web/src/components/focus/shared-focus-top-bar.tsx
T025: SharedDocumentNavigator in apps/speckit-web/src/components/focus/shared-document-navigator.tsx
T026: SharedFocusSidebar in apps/speckit-web/src/components/focus/shared-focus-sidebar.tsx
```

---

## Implementation Strategy

### MVP First (Phases 1–4: US1 + US2)

1. Complete **Phase 1 (Setup)** and **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** — owners can create and copy scoped feature share links.
3. Complete **Phase 4 (US2)** — external stakeholders can open `#/share/<token>` in credential-free Read-Only Focus Mode.
4. **STOP and VALIDATE**: Run tests + Scenarios A–C of [quickstart.md](./quickstart.md). This is a complete, demonstrable MVP.

### Incremental Delivery

5. Add **Phase 5 (US3)** — full share management list + confirmation-gated instant revocation (Scenario E).
6. Add **Phase 6 (US4)** — document deep-linking `#/share/<token>?file=<relPath>` + safe missing-file fallback (Scenario D).
7. Finish **Phase 7 (Polish)** — update `docs/security.md` and run the complete verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, CLI drift check).

---

## Notes

- Every `[P]` task operates on a disjoint file with no dependency on incomplete tasks in the same batch.
- Keep all new files cohesive and under ~300 lines per Constitution Principle V.
- Never log raw share tokens in tests, application logs, or telemetry files (`grep -c "<TOKEN>" telemetry.jsonl` must be `0`).
- Commit atomically per logical increment using conventional commits (`feat(shares): ...`, `feat(web): ...`, `docs(security): ...`).
