# Implementation Plan: Read-Only Feature Share Mode in Project Focus

**Branch**: `018-focus-feature-share` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/018-focus-feature-share/spec.md`

## Summary

Deliver a read-only **Share Mode** for **Project Focus Mode**, allowing authenticated Studio users to generate, manage, and revoke unique unguessable share links scoped strictly to a single feature of a registered project. External stakeholders opening `#/share/<token>` (or `#/share/<token>?file=<relPath>`) land directly in a clean, read-only Focus Mode experience without workspace credentials, reading live files and task progress exclusively inside that feature directory (`specs/<feature>/`).

Technical approach (from [research.md](./research.md)):
- **Backend (`apps/speckit-rest`)**: Add a cohesive `SharesModule` storing share records atomically in `<stateDir>/shares.json` (`0600` file, `0700` dir) with 256-bit CSPRNG tokens (`fs_<43base64url>`), constant-time SHA-256 verification, authenticated CRUD under `/v1/projects/:projectId/sdd/features/:feature/shares` (with `@Mutating()` and explicit `confirm=true` on revoke), and `@Public()` read-only endpoints `/v1/shared/feature` and `/v1/shared/feature/files/*path` authenticated strictly via the `X-Share-Token` header (never in URL path/query so `TelemetryMiddleware` never logs raw tokens), guarded by per-IP rate limiting, uniform `404 share_unavailable` denial, and `sdd-parsers.ts` path-traversal/symlink confinement.
- **Typed SDK (`packages/client`)**: Add share types, owner management methods on `BrowserSpecKitRestClient`, and a tokenless `BrowserShareClient` sending `X-Share-Token`.
- **Web UI (`apps/speckit-web`)**: Add `#/share/<token>` hash routing with unauthenticated bypass in `app.tsx`, a dedicated `SharedFeatureFocusPage` (reusing `DocumentCanvas`, `useOutlineFromMarkdown`, and `@astryxdesign/core` primitives while excluding Constitution, Bugs, Ideas, Agent chat, and all write/navigation chrome), and `FeatureShareDialog` wired into `FocusTopBar`.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM), Node.js `>= 20`

**Primary Dependencies**:
- `apps/speckit-rest`: NestJS v12, Fastify 5, `@nestjs/authentication`, `@nestjs/throttler`, Zod, `@speckit-studio/specify-cli`
- `packages/client`: Zero-dependency browser/Node Fetch client (`@speckit-studio/client`)
- `apps/speckit-web`: React 19, Vite 6, `@astryxdesign/core` (Astryx design system), `lucide-react`
- No new third-party dependencies required.

**Storage**: Atomic JSON state file `<stateDir>/shares.json` (`0600` permissions inside `0700` `stateDir`, temp-file + atomic rename), matching existing `projects.json` and `groups.json` conventions; in-memory fallback when `stateDir` is omitted in deterministic tests. Live feature documents and `tasks.md` read directly from `<projectDir>/specs/<feature>/`.

**Testing**: Vitest 5 (`pnpm test`), deterministic in-memory/temp-dir REST integration tests via `buildApp()` + `app.inject()`, client unit tests with mocked `fetch`, web component & route tests with Testing Library, plus `packages/specify-cli/test/drift.test.ts`.

**Target Platform**: Node.js server (`apps/speckit-rest`) + modern desktop/mobile web browsers (`apps/speckit-web`).

**Project Type**: pnpm monorepo full-stack web service + typed SDK + SPA web application.

**Performance Goals**:
- Shared view initial render (`GET /v1/shared/feature` + default document fetch): `< 2s` on standard connection (SC-002).
- Share revocation invalidation: immediate in-memory + atomic disk sync (`< 1s`, SC-004).
- Share creation flow in Focus Mode: `< 15s`, `<= 3` user interactions (SC-001).

**Constraints**:
- Zero raw share tokens in HTTP URL paths, query strings, `TelemetryService` JSONL logs, Fastify logs, or error responses (FR-010, FR-013).
- Uniform `404 share_unavailable` denial preventing project/feature/hash existence oracles (FR-014, SC-005).
- Strict single-feature filesystem confinement blocking `..`, hidden segments, symlinks escaping `specs/<feature>/`, and files `> 1 MiB` (FR-006, FR-009, FR-016).
- Bounded share records (max 50 active / 200 retained per feature) and IP rate limiting on `/v1/shared/*`.
- WCAG AA accessible UI using `@astryxdesign/core` components and design tokens exclusively.

**Scale/Scope**: Single-feature share links on registered Spec Kit Studio projects (up to 50 active links per feature, typical feature directories with 1–50 Markdown/contract files up to `1 MiB` each). Excludes Project Groups, ERD projects, agent transcripts, and external commenting.

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design.*

| Principle | Pre-Design Status | Post-Design Compliance Verification |
|---|---|---|
| **I. Spec-First & Contract-Driven** | PASS | Spec ratified in `specs/018-focus-feature-share/spec.md`; explicit REST/SDK contract in `contracts/rest-api.md`, UI contract in `contracts/ui-routes-and-views.md`, OpenAPI updates planned in `apps/speckit-rest/src/modules/meta/openapi*.ts`, additive typed SDK updates in `packages/client`, structured `{ ok: false, error: { code, message, details? } }` envelopes throughout. |
| **II. Defense-in-Depth & Secure API-Key Boundaries** | PASS | Authenticated management routes remain fail-closed behind API-key auth + `OriginPerimeterMiddleware` + `ReadOnlyGuard`. Public share routes use explicit `@Public()` opt-in with `OriginPerimeterMiddleware`, per-IP rate limiting (`ThrottlerStorage`), `X-Share-Token` header transport (no URL/log leakage), constant-time SHA-256 verification (`crypto.timingSafeEqual`), strict Zod input validation, and `resolveFeatureDir`/`resolveFeatureFile` symlink confinement. Zero subprocesses spawned. |
| **III. Test-First Verification** | PASS | Implementation plan requires failing deterministic unit/integration tests written first for `apps/speckit-rest/test/shares.test.ts`, `packages/client` share tests, and `apps/speckit-web` route/UI tests; no live network/daemons required. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS | `<stateDir>/shares.json` uses `0600` file / `0700` dir and atomic temp-file + rename writes; every record carries `id`, `createdAt`, `updatedAt`. No SQL migration required. Destructive share revocation requires explicit `confirm=true` on the API and a two-step inline confirmation in `FeatureShareDialog`. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | Zero new third-party dependencies or shared packages. Cohesive feature modules kept under ~300 lines per file (`shares/` in `speckit-rest`, dedicated `shared-feature-focus-page.tsx` + small subcomponents + `feature-share-dialog.tsx` in `speckit-web`). Reuses `@astryxdesign/core` components/tokens and `DocumentCanvas` with WCAG AA labels, keyboard shortcuts, and non-color status badges. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | Extends `TelemetryMetadata` additively with `feature` and `shareId`; audits `share.create`, `share.list`, `share.revoke`, `share.read`, `share.read_file`, and `share.denied` while strictly excluding raw share tokens. Enforces `MAX_FILE_BYTES`, max active/retained share bounds, and per-IP rate limiting. |

**Gate Result**: ALL GATES PASS — zero violations requiring waivers.

## Project Structure

### Documentation (this feature)

```text
specs/018-focus-feature-share/
├── spec.md                              # Feature specification (clarified & validated)
├── plan.md                              # This file (/speckit-plan output)
├── research.md                          # Phase 0 architecture & security decisions
├── data-model.md                        # Phase 1 entities, state transitions, storage format
├── quickstart.md                        # Phase 1 end-to-end validation guide
├── checklists/
│   └── requirements.md                  # Spec quality checklist (16/16 passed)
├── contracts/
│   ├── rest-api.md                      # REST endpoints, headers, OpenAPI & SDK contract
│   └── ui-routes-and-views.md           # Hash routes, Read-Only Focus UI & Share Dialog contract
└── tasks.md                             # Phase 2 output (/speckit-tasks - not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── src/
│   ├── app.module.ts                                        # Register SharesModule
│   ├── main.ts                                              # Redact req.headers["x-share-token"] in fastifyLogger
│   └── modules/
│       ├── meta/
│       │   ├── openapi.ts                                   # Add shareTokenAuth security scheme
│       │   └── openapi-paths.ts                             # Document 5 share endpoints
│       ├── telemetry/
│       │   ├── telemetry.types.ts                           # Add optional feature?, shareId?
│       │   └── telemetry.middleware.ts                      # Emit feature & shareId in JSONL
│       └── shares/                                          # NEW cohesive backend feature module
│           ├── shares.module.ts                             # NestJS module wiring
│           ├── shares.schemas.ts                            # Zod schemas & share token/label validators
│           ├── shares-fs.ts                                 # Atomic 0600/0700 load/save for shares.json
│           ├── shares.service.ts                            # Lifecycle, constant-time verify, live file reads, IP rate limit
│           ├── feature-shares.controller.ts                 # Authenticated /v1/projects/:projectId/sdd/features/:feature/shares
│           └── shared-access.controller.ts                  # @Public() /v1/shared/feature & /v1/shared/feature/files/*path
└── test/
    └── shares.test.ts                                       # NEW deterministic integration & security tests

packages/client/
├── src/
│   ├── types.ts                                             # Share DTO & projection types
│   ├── browser.ts                                           # Owner share methods + BrowserShareClient
│   └── index.ts                                             # Re-export BrowserShareClient & share types
└── test/
    └── shares-client.test.ts                                # NEW client unit tests

apps/speckit-web/
├── src/
│   ├── routes.ts                                            # Add share route, parseHashRoute, buildShareHash/Url
│   ├── routes.test.ts                                       # Add share route parsing/building tests
│   ├── api.ts                                               # Add createShareClient helper
│   ├── app.tsx                                              # Unauthenticated bypass & rendering for route.page === "share"
│   └── components/
│       ├── project-focus-page.tsx                           # Wire Share button & FeatureShareDialog (regular projects only)
│       └── focus/
│           ├── focus-top-bar.tsx                            # Add Share action button when feature sharing is supported
│           ├── feature-share-dialog.tsx                     # NEW owner share creation, copy, list & confirm-revoke dialog
│           ├── shared-feature-focus-page.tsx                # NEW read-only shared Focus Mode orchestrator
│           ├── shared-focus-top-bar.tsx                     # NEW read-only toolbar (Spec/Plan/Tasks only + badge)
│           ├── shared-document-navigator.tsx                # NEW feature-only document tree & filter
│           ├── shared-focus-sidebar.tsx                     # NEW Outline + Tasks sidebar (no Agent tab)
│           └── __tests__/
│               ├── feature-share-dialog.test.tsx            # NEW owner dialog unit tests
│               └── shared-feature-focus-page.test.tsx       # NEW read-only shared view tests

docs/
└── security.md                                              # Document public X-Share-Token capability boundary & rate limit
```

**Structure Decision**: Extends the existing monorepo boundaries cleanly — Data/IO & security enforcement in `apps/speckit-rest/src/modules/shares/`, typed HTTP contract in `packages/client/`, and Presentation in `apps/speckit-web/src/components/focus/`. Separating `SharedFeatureFocusPage` from `ProjectFocusPage` keeps every module small (~120–260 lines), preserves existing authenticated Focus Mode behavior untouched, and prevents accidental authenticated API calls or UI leaks on shared routes.

## Complexity Tracking

No Constitution violations or complexity waivers required.
