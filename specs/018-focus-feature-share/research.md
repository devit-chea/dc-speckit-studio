# Phase 0 Research: Read-Only Feature Share Mode in Project Focus

**Feature**: `018-focus-feature-share` | **Date**: 2026-12-07

## Research Tasks & Decisions

### 1. Service Ownership & Persistence Strategy

- **Decision**: Implement Feature Share management and public read-only serving as a new cohesive NestJS module (`SharesModule`) inside `apps/speckit-rest`, persisting share link records atomically in `<stateDir>/shares.json` (`0600` file, `0700` directory, write-to-temp + rename). When `stateDir` is omitted (e.g., deterministic unit/integration tests), operate cleanly in memory.
- **Rationale**:
  - `apps/speckit-rest` already owns project registration (`ProjectRegistry`), SDD feature file reading (`SddFilesService` + `sdd-parsers.ts`), JSONL audit telemetry (`TelemetryService`), and atomic `<stateDir>/*.json` persistence (`projects.json`, `groups.json`).
  - Keeping share persistence in `apps/speckit-rest` avoids introducing a new service, new database dependency, or inter-service proxy hops, honoring Constitution Principle V (minimal architecture, no premature abstractions) and Principle IV (`0600`/`0700` atomic state files).
- **Alternatives considered**:
  - *SQLite inside `apps/speckit-acp` or `apps/speckit-erd`*: Rejected because feature documents and SDD status live in `apps/speckit-rest`; splitting share authorization from file serving would require cross-service token introspection and widen the trust boundary unnecessarily.
  - *Stateless HMAC-signed JWT URLs*: Rejected because stateless tokens cannot be immediately revoked (violating US3, FR-011, FR-012, SC-004) without a server-side revocation store anyway, and would risk embedding readable project/feature claims in URLs (violating FR-002).

### 2. Share Token Format, Transport, and Zero-Leak Telemetry

- **Decision**:
  - Generate each share token using 256 bits of CSPRNG entropy (`crypto.randomBytes(32).toString("base64url")`) prefixed with `fs_` (`fs_<43base64url>`, 46 URL-safe characters matching `/^fs_[A-Za-z0-9_-]{43}$/`).
  - Assign each persisted share record a separate non-secret opaque ID (`shr_<16hex>`) for management URLs (`DELETE .../shares/:shareId`) and audit telemetry (`shareId`).
  - Browser share links use the client hash fragment: `#/share/<token>` and `#/share/<token>?file=<relPath>`. Hash fragments are never transmitted in HTTP `Referer` headers or reverse-proxy access logs.
  - Public REST endpoints (`GET /v1/shared/feature` and `GET /v1/shared/feature/files/*`) accept the raw share token exclusively via the `X-Share-Token` request header—never in URL path segments or query strings.
  - Store `tokenHash` (SHA-256 hex digest) on every record and verify incoming `X-Share-Token` values in constant time (`crypto.timingSafeEqual`) across all records without short-circuiting. Store `token` in the `0600` owner-only `shares.json` only while active (so authenticated owners can re-copy active links from the Share dialog) and scrub `token` (`undefined`) immediately upon revocation or expiration sweep.
- **Rationale**:
  - `TelemetryMiddleware` logs `url: pathname` verbatim for every request. Sending the token in `X-Share-Token` instead of the URL path guarantees zero raw share hash leakage in JSONL telemetry logs, Fastify logs, reverse-proxy logs, and browser error messages (satisfying FR-010, FR-013, and Constitution Principle VI).
  - Constant-time SHA-256 matching aligns directly with `auth.helpers.ts` (`sha256Digest`, `tokenMatches`) and Constitution Principle II.
- **Alternatives considered**:
  - *Token in REST path (`/v1/shares/:token/files/*`)*: Rejected because `TelemetryMiddleware`, reverse proxies, and HTTP error logs capture request pathnames, creating a high risk of secret leakage.
  - *One-time display only (never storing `token`)*: Rejected because User Story 3 requires owners to copy active share links from the Share management dialog; storing active tokens inside the `0600` owner-only state file (same protection boundary as `<stateDir>/api-key`) and wiping them on revoke balances usability with defense-in-depth.

### 3. Public Capability Access, Uniform Denial, and Rate Limiting

- **Decision**:
  - Decorate public read-only endpoints (`GET /v1/shared/feature` and `GET /v1/shared/feature/files/*`) with `@Public()` from `@nestjs/authentication` so recipients do not need a Studio API key (FR-005).
  - Keep `OriginPerimeterMiddleware` active on all routes (including `/v1/shared/*`) so cross-origin browser abuse is still blocked (`403 bad_origin`) unless same-origin or explicitly allowlisted.
  - Apply sliding-window rate limiting via `ThrottlerStorage` keyed by client IP (`share-ip:<ip>`) on `/v1/shared/*` (respecting `config.rateLimit` when `> 0`) returning `429` with `Retry-After`.
  - Return one uniform error across all invalid/missing/malformed/unknown/expired/revoked share tokens AND when the backing project was unregistered or the feature directory was deleted: HTTP `404` with `{ ok: false, error: { code: "share_unavailable", message: "This shared view is unavailable or has expired" } }`.
- **Rationale**:
  - Differentiating `401` vs. `403` vs. `410` vs. `404` or echoing project/feature names would create an existence oracle violating FR-014 and SC-005.
  - IP-based rate limiting closes the gap left when `ApiKeyRateLimitGuard` skips `@Public()` routes.
- **Alternatives considered**:
  - *Distinct `401 unauthorized` / `410 gone` responses*: Rejected because it reveals whether a token previously existed or was revoked.
  - *Skipping rate limiting on public routes*: Rejected because unauthenticated endpoints must remain bounded against brute-force and DoS traffic (Constitution Principle VI).

### 4. Strict Single-Feature Filesystem Confinement & Live Reading

- **Decision**:
  - Reuse `SddFilesService` / `sdd-parsers.ts` helpers (`validateFeatureName`, `resolveFeatureDir`, `resolveFeatureFile`, `within`, `realpathLoose`, `MAX_FILE_BYTES`) and `parseTasksMarkdown` (`@speckit-studio/specify-cli`) directly on live feature files inside `<projectDir>/specs/<feature>/`.
  - Never return `projectDir` (host filesystem path), `constitution.md`, `extensions.yml`, `.specify/bugs/*`, `.specify/assessments/*`, other feature IDs, or project registry listings in any `/v1/shared/*` response.
  - Reject any sub-file request containing `..`, hidden dot-segments, NUL bytes, absolute paths, or symlinks resolving outside `<projectDir>/specs/<feature>/` with `400 bad_request` (without echoing absolute host paths).
  - Return `404 not_found` (`"Document not found in shared feature"`) only when the share token is valid and active, the path syntax is safe, and the requested sub-file does not exist inside that feature directory.
- **Rationale**:
  - Directly enforces FR-004 (live read-only view), FR-006 (strict single-feature scope), FR-009 (server-boundary isolation), and FR-016 (path traversal & symlink defense).
- **Alternatives considered**:
  - *Calling existing `/v1/projects/:id/sdd/features/:feature/*` endpoints with a scoped API key*: Rejected because Constitution v2.0.0 explicitly uses flat unscoped API keys and forbids reintroducing scoped API-key auth; a dedicated capability-token boundary (`/v1/shared/*`) is cleaner, narrower, and structurally incapable of reaching mutating/agent/project endpoints.

### 5. Lifecycle Controls, Confirmation, and Audit Telemetry

- **Decision**:
  - Management endpoints live under `/v1/projects/:projectId/sdd/features/:feature/shares` (standard API-key auth):
    - `GET /v1/projects/:projectId/sdd/features/:feature/shares` — list all share links for that feature (read-only allowed under `--readonly`).
    - `POST /v1/projects/:projectId/sdd/features/:feature/shares` — `@Mutating()`, create a new share link with optional `label` (max 100 chars, no control chars) and optional `expiresInHours` (or `expiresAt` ISO timestamp, bounded).
    - `DELETE /v1/projects/:projectId/sdd/features/:feature/shares/:shareId` — `@Mutating()`, requires explicit confirmation (`?confirm=true`), immediately sets `revokedAt`, clears `token`, persists atomically, and invalidates future reads.
  - Extend `TelemetryMetadata` additively with optional `feature?: string` and `shareId?: string` so `TelemetryMiddleware` writes structured JSONL audit records for `share.create`, `share.list`, `share.revoke`, `share.read`, `share.read_file`, and `share.denied`.
  - Prune/bound maximum share records per feature (e.g., max 50 active share links per feature) to prevent unbounded state-file growth.
- **Rationale**:
  - Satisfies FR-011, FR-012, FR-013, Constitution Principle IV (explicit `confirm=true` on destructive revocation), and Constitution Principle VI (auditability & bounded execution).
- **Alternatives considered**:
  - *Hard-deleting revoked share records immediately*: Rejected because keeping revoked metadata (`id`, `label`, `createdAt`, `revokedAt`, `status: "revoked"`, with `token` wiped) gives owners clear lifecycle history in the Share dialog (US3) and preserves audit correlation.

### 6. Client SDK & Web UI Architecture

- **Decision**:
  - **Typed SDK (`packages/client`)**:
    - Add share types to `packages/client/src/types.ts`.
    - Add authenticated owner methods (`listFeatureShares`, `createFeatureShare`, `revokeFeatureShare`) to `BrowserSpecKitRestClient`.
    - Add a small, dedicated `BrowserShareClient` class in `packages/client/src/browser.ts` (exported from `@speckit-studio/client/browser` and `@speckit-studio/client`) initialized with `{ baseUrl?, shareToken, fetch? }`, sending `X-Share-Token` with zero API-key dependency.
  - **Web Routing & App Shell (`apps/speckit-web`)**:
    - Extend `AppRoute` in `routes.ts` with `{ page: "share"; token: string; file?: string }` parsed from `#/share/<token>` and `#/share/<token>?file=<relPath>`, plus `buildShareHash(token, file?)` and `buildShareUrl(token, file?)`.
    - In `app.tsx`, detect `route.page === "share"` before any API-key check, `SettingsDialog` auto-open, or authenticated workspace fetches, rendering `<SharedFeatureFocusPage />` directly inside `<Theme>`.
    - Compose `SharedFeatureFocusPage` from small cohesive modules under `apps/speckit-web/src/components/focus/`:
      - `shared-feature-focus-page.tsx` (orchestrator: loads `SharedFeatureContext`, opens initial/default/deep-linked document, manages layout/Zen/outline/tasks state)
      - `shared-focus-top-bar.tsx` (Project name, Feature ID, "Read-only shared view" `Badge`, `Spec`/`Plan`/`Tasks` tabs only, reload/panels/Zen/theme toggles)
      - `shared-document-navigator.tsx` (feature-only document list + filter + refresh)
      - `shared-focus-sidebar.tsx` (`Outline` + `Tasks` tabs only, no `Agent` tab)
      - `feature-share-dialog.tsx` (authenticated owner Share modal triggered from `FocusTopBar`: create link with optional label + expiration preset, copy URL with clipboard confirmation, list existing links, inline two-step revoke confirmation)
    - Reuse existing `DocumentCanvas` (`viewMode="render"`, `isReadonly={true}`), `useOutlineFromMarkdown`, and `@astryxdesign/core` components (`Dialog`, `Badge`, `Banner`, `EmptyState`, `Selector`, `TextInput`, `Button`, `IconButton`, `Toolbar`, `Layout`, `Resizable`, `Outline`, `ProgressBar`, `List`) with full WCAG AA compliance.
- **Rationale**:
  - Keeping `SharedFeatureFocusPage` separate from `ProjectFocusPage` avoids polluting the authenticated editor/agent workspace with share-mode branches while reusing `DocumentCanvas` and keeping every file well under the 300-line Constitution Principle V target.
  - Zero-token initialization in `app.tsx` ensures an external stakeholder opening `#/share/<token>` lands directly in the rendered document in `< 2s` (SC-002) with zero setup prompts.
- **Alternatives considered**:
  - *Adding an `isShareMode` boolean prop to `ProjectFocusPage`*: Rejected because `ProjectFocusPage` already sits at 335 lines and tightly couples `useAgentChat`, `useFocusWorkspace` (bugs/ideas), `useOpenDocuments` (authenticated client), `CreateFeatureDialog`, and `NewFileDialog`; branching all of those would exceed file-size targets and risk accidental authenticated API calls or UI leaks.
