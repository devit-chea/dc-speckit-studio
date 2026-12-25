# Phase 0 Research: Dedicated API Key Login Page

**Feature**: `021-api-key-login-page` | **Date**: 2026-12-07

## Research Findings & Technical Decisions

### 1. Dedicated `#/login` Route & Safe `?next=` Deep-Link Sanitization

- **Decision**: Add `{ page: "login"; next?: string }` to `AppRoute` in `apps/speckit-web/src/routes.ts` along with four pure, deterministically testable functions:
  - `sanitizeLoginNext(raw?: string | null): string | undefined`
  - `extractNextFromHash(hash: string): string | undefined`
  - `buildLoginHash(next?: string): string`
  - `resolveAuthRedirectHash(route: AppRoute, rawHash: string, hasToken: boolean): string | null`
- **Sanitization Rules (`sanitizeLoginNext`)**:
  - Trim input; return `undefined` if empty.
  - Must start with `/` and NOT `//` (blocks protocol-relative URLs).
  - Must not contain backslashes (`\`), control characters (`[\u0000-\u001f\u007f]`), or scheme prefixes before `/` (`http:`, `javascript:`, `data:`).
  - Reject bare `/` (already default home), `/login` (or `/login?...` / `/login/...`), and `/share` (or `/share/...`).
  - Return the validated internal path (e.g. `/projects/demo/spaces?kind=constitution`), so redirecting post-login simply navigates to `#${safeNext}` (or `#/` when absent).
- **Rationale**:
  - Prevents open redirects, login redirect loops, and unintended transitions into public share views (FR-005, Constitution Principle II).
  - Using `window.history.replaceState(null, "", redirectHash)` for both unauthenticated → `#/login?next=...` and authenticated `#/login` → `#${next}` avoids polluting browser history and eliminates Back-button redirect loops (FR-002, FR-004).
- **Alternatives considered**:
  - *In-place auth gate without changing URL*: Rejected per user choice (Option A) because a dedicated `#/login` URL provides a clean, bookmarkable address and explicit `next` state.
  - *Allowing arbitrary `next` strings*: Rejected due to open-redirect and recursive `/login` loop risks.

### 2. Zero-Flash Initial Render & Cross-Tab Synchronization

- **Decision**:
  - In `apps/speckit-web/src/app.tsx`, compute `isLoginView = !isShareRoute && !token` synchronously during render so signed-out visitors immediately render `<LoginPage />` on first paint (never rendering `AppShell`, `AppSideNav`, or auto-opening `SettingsDialog`).
  - Change `isSettingsOpen` initial state to `false` and `settingsSection` initial state to `"appearance"`.
  - Run an auth-redirect `useEffect` on `[route, token]` that checks `resolveAuthRedirectHash(route, window.location.hash, Boolean(token))`; when non-null, calls `window.history.replaceState(null, "", target)` and updates `route` (and `selectedProjectId` if target is a project/spaces route).
  - Keep `resolveCrossTabTokenSync` intact and backwards-compatible with existing tests: when Tab A saves a token, Tab B's `subscribeToTokenChanges` updates `token`, causing `isLoginView` to become `false` and the auth-redirect effect to move Tab B from `#/login?next=...` directly to its `next` destination (or `#/`). When Tab A signs out (`clearSavedToken`), Tab B's `token` becomes `""`, immediately transitioning Tab B to `#/login?next=<tabBRoute>`.
- **Rationale**:
  - Guarantees SC-001 (zero workspace shell flash on first paint) and SC-005 (automatic cross-tab sync for both sign-in and sign-out) with minimal state complexity.
- **Alternatives considered**:
  - *Rendering `AppShell` until `useEffect` redirects*: Rejected because it causes a visible shell/sidebar flash before redirecting to `#/login`.

### 3. Pre-Save API Key Verification & Error Categorization

- **Decision**: Create a dedicated feature module `apps/speckit-web/src/components/auth/` containing:
  - `verify-api-key.ts`: pure async verifier `verifyApiKeyConnection({ baseUrl, apiKey, createClientFn? })` + helper `isUnauthorizedError(err: unknown): boolean`.
    - Trims `apiKey` and `baseUrl`; empty `apiKey` returns `{ ok: false, kind: "empty", message: "Enter an API key to sign in." }`.
    - Calls `client.serverInfo()` (`GET /v1/server/info`).
    - On success: returns `{ ok: true, apiKey: trimmedKey, serverInfo }`.
    - On `SpecKitRestError` with `status === 401` or `code === "unauthorized"`: returns `{ ok: false, kind: "unauthorized", message: "Invalid API key. Check the key and try again." }`.
    - On all other errors (network failure, `5xx`, timeout): returns `{ ok: false, kind: "unreachable", message: "Cannot reach speckit-rest. Confirm the server is running and check Server endpoints." }`.
  - `login-page.tsx`: Astryx standalone auth screen scaffolded from `@astryxdesign/core`'s `login` page template (`Center`, `VStack`, `HStack`, `Card`, `Heading`, `Text`, `TextInput`, `Button`, `IconButton`, `Icon`, `Banner`, `Collapsible`).
- **Rationale**:
  - Verifying before persisting ensures invalid keys are never written to `localStorage` and never cause broken workspace loads (FR-007, FR-008, FR-009).
  - Raw API keys are never included in error messages, logs, or URLs (Constitution Principle II).
  - Injecting optional `createClientFn` makes verification 100% deterministically testable without network access (Constitution Principle III).
- **Alternatives considered**:
  - *Adding a new `/v1/auth/verify` backend endpoint*: Rejected as unnecessary — `GET /v1/server/info` is already an authenticated, fast, read-only endpoint that also returns `ServerInfo` needed immediately by Studio.

### 4. Handling Saved Key Revocation (`401`) vs Transient Offline Errors

- **Decision**:
  - In `App`'s `refreshGlobal` `catch (e)`:
    - If `isUnauthorizedError(e)` (saved key rejected with `401`): call `clearSavedToken()`, reset `token` to `""`, set `loginNotice` to `"Your saved API key is no longer valid. Sign in with a new key."`, and let the auth redirect move to `#/login?next=<currentRoute>`.
    - Else (transient network / `5xx` outage): preserve the saved `token` untouched, set `connectionError(formatError(e))`, and render `<StatusScreen kind="error" detail={connectionError} onAction={refreshAll} secondaryActionLabel="Sign out" onSecondaryAction={signOut} />`.
  - Add a **Sign out** `IconButton` (`LogOut` icon, `label="Sign out"`, `tooltip="Sign out"`) in `AppSideNav`'s `footerIcons` (alongside `Settings`) wired to `clearConnectionToken` (also closes Settings if open and clears `loginNotice`).
  - Keep **Settings → Connection** (`Clear token` + endpoint/key editing) working as before for authenticated users, and remove unused `"no-token"` dead code from `StatusScreen`.
- **Rationale**:
  - Cleanly distinguishes permanent credential invalidity (`401`) from transient server downtime (`ECONNREFUSED` / `503`) so users don't have to re-paste their API key every time they restart `speckit-rest` (FR-011, FR-012).
- **Alternatives considered**:
  - *Clearing the saved token on any startup error*: Rejected because temporary backend restarts would force unnecessary re-authentication.

### 5. Astryx Design System Compliance

- **Decision**: Build `LoginPage` strictly on `@astryxdesign/core`'s `login` template structure and components:
  - `Center` (`role="main"`, `axis="both"`, `padding={6}`, `backgroundColor: "var(--color-background-body)"`) + top-right `IconButton` for Light/Dark toggle.
  - `VStack` (`gap={4}`, `hAlign="center"`, `maxWidth: 420`, `width: "100%"`) containing:
    - Brand mark: `Layers` icon + `"Spec Kit Studio"` (matching `AppSideNav` header).
    - `Card` (`padding={8}`, `width="100%"`) containing `Heading` (`level={2}`, `accessibilityLevel={1}`), `Text`, conditional `Banner`, `TextInput` (`type="password"`, `size="lg"`, `hasAutoFocus`, `startIcon={KeyRound}`, `autoComplete="off"`, `hasSpellCheck={false}`, `hasAutoCorrect={false}`, `autoCapitalize="none"`, `status` error on `401`), `Button` (`variant="primary"`, `size="lg"`, `isLoading`, `isDisabled`), and `Collapsible` (`defaultIsOpen={hasCustomServerUrl}`, auto-expanding on `unreachable` errors) with the 4 endpoint `TextInput` fields.
    - Footer persistence disclosure `Text` (`type="supporting"`, `color="secondary"`).
  - Run `pnpm --filter speckit-web exec astryx doctor --built dist` as part of final build verification per `apps/speckit-web/AGENTS.md`.
- **Rationale**: Zero raw `<div>`/`<span>`, zero hardcoded hex/px, full WCAG AA accessibility, and 100% consistent Astryx theming in both light and dark modes (Constitution Principle V).
