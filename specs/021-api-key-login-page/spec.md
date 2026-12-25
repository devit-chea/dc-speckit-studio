# Feature Specification: Dedicated API Key Login Page

**Feature Branch**: `021-api-key-login-page`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "let design dedicate login with api-key page for speckit-studio" (with dedicated `#/login` route and `?next=` post-sign-in return flow)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sign In with API Key on a Dedicated Standalone Login Page (Priority: P1)

As a Spec Kit Studio user visiting the application without a saved API key, I want to be redirected to a clean, dedicated Sign In page (`#/login`) where I can enter my API key and have it verified before entering the workspace, rather than seeing an empty application shell behind a Settings modal.

**Why this priority**: First-time and signed-out entry is the front door of Spec Kit Studio. Replacing the empty-shell + Settings modal flow with a dedicated, verified sign-in screen directly delivers the core feature value and prevents unverified keys from entering a broken workspace.

**Independent Test**: Can be fully tested by visiting Studio with no saved API key, confirming the browser redirects to `#/login` and displays only the standalone sign-in screen (no workspace sidebar or app shell), testing invalid-key rejection (`401`) and unreachable-server errors inline, and submitting a valid API key to verify immediate entry into the workspace.

**Acceptance Scenarios**:

1. **Given** a user opens Spec Kit Studio with no saved API key, **When** the application loads, **Then** the user is redirected to `#/login` (without adding a Back-button redirect loop), the browser tab title shows `Sign in — Spec Kit Studio`, and only the standalone sign-in screen is rendered (no workspace sidebar, command palette, or Settings modal).
2. **Given** a user is on `#/login`, **When** they inspect the form, **Then** they see the Spec Kit Studio identity, a masked API key input (focused by default with guidance on where to find the key), a primary **Sign in** button (disabled while the input is empty), a light/dark theme toggle, and a concise disclosure that the saved key persists across browser tabs until sign-out.
3. **Given** a user enters an API key and submits (by clicking **Sign in** or pressing `Enter`), **When** the server verifies the key successfully, **Then** the key is persisted across the browser, the user is navigated into the workspace, and no duplicate redundant sign-in prompt appears.
4. **Given** a user enters an invalid or revoked API key and submits, **When** the server rejects the key as unauthorized, **Then** the user stays on `#/login`, the key is NOT saved, the API key field displays an inline error state with a clear message (`"Invalid API key. Check the key and try again."`), and the raw API key is never echoed in the error message.
5. **Given** a user submits an API key while the server is unreachable or misconfigured, **When** the connection attempt fails, **Then** the user stays on `#/login`, the key is NOT saved, a clear connection error banner is displayed, and the optional **Server endpoints** section automatically expands so the user can inspect or update the server address.

---

### User Story 2 - Dedicated `#/login` Route with Safe Deep-Link Return (`?next=`) and Public Share Isolation (Priority: P1)

As a Spec Kit Studio user opening a bookmarked project, Spaces document, group, sandbox, or ERD link while signed out—or as an external reviewer opening a read-only shared link—I want workspace deep links to redirect through `#/login?next=...` and return me to my exact destination after sign-in, while read-only shared links bypass login completely.

**Why this priority**: Preserving deep-link destinations across authentication and keeping public `#/share/<token>` links unauthenticated are essential security and usability guarantees of a dedicated `#/login` route.

**Independent Test**: Can be fully tested by opening a workspace deep link while signed out, verifying redirection to `#/login?next=...`, signing in to verify restoration to that exact route, verifying that authenticated visits to `#/login` redirect into the workspace, verifying unsafe `next` values fall back safely to the home route, and confirming `#/share/<token>` bypasses `#/login` entirely.

**Acceptance Scenarios**:

1. **Given** a signed-out user opens a deep link such as `#/projects/demo/spaces?kind=constitution` or `#/groups/stack/members`, **When** the page loads, **Then** the browser redirects in place to `#/login?next=...` preserving the encoded destination route and query parameters.
2. **Given** a user on `#/login?next=...` signs in with a valid API key, **When** verification succeeds, **Then** the application navigates directly to the preserved internal destination route (with its query parameters intact).
3. **Given** a signed-out user visits `#/login?next=...` with a malformed, external, or recursive `next` value (such as an external URL, protocol-relative URL, or `/login`), **When** they sign in successfully, **Then** the unsafe `next` parameter is ignored and the user lands safely on the default workspace home route (`#/`).
4. **Given** an already-authenticated user visits `#/login` (with or without a valid `next` parameter), **When** the page loads, **Then** the user is automatically redirected out of `#/login` to the valid `next` target (or `#/` if absent/unsafe) without rendering the login form.
5. **Given** an unauthenticated external reviewer opens a read-only shared feature link (`#/share/<token>`), **When** the page loads, **Then** the shared view renders immediately without redirecting to `#/login` or requesting an API key.

---

### User Story 3 - Optional Server Endpoints Configuration During Sign-In (Priority: P2)

As a user connecting Spec Kit Studio to a remote, cloud-hosted, or custom-port deployment, I want to optionally configure service endpoint URLs directly from the Login page before signing in, while keeping the default local experience uncluttered.

**Why this priority**: Cloud and non-default deployments require setting the `speckit-rest` URL (and optionally agent, sandbox, or ERD URLs) before an API key can even be verified; hiding these inside a collapsed disclosure keeps local sign-in minimal while unblocking remote users on first load.

**Independent Test**: Can be fully tested by opening `#/login` with default settings (confirming the **Server endpoints** section starts collapsed), expanding it to enter a custom `speckit-rest` URL and API key, verifying that sign-in tests against that custom URL and saves all configured endpoints on success, and verifying that reloading `#/login` with a pre-existing custom URL opens the section automatically.

**Acceptance Scenarios**:

1. **Given** a signed-out user opens `#/login` with default (blank/same-origin) endpoint settings, **When** the page renders, **Then** the **Server endpoints** disclosure is collapsed by default so only the API key field and **Sign in** button compete for attention.
2. **Given** a user expands **Server endpoints** on `#/login`, **When** they view the fields, **Then** they can configure the `speckit-rest` URL (and optional Agent gateway, Sandbox service, and ERD service URLs) before clicking **Sign in**.
3. **Given** a user enters a custom `speckit-rest` URL and valid API key and submits, **When** verification succeeds against that URL, **Then** both the API key and the updated service endpoint URLs are saved and used immediately by the workspace.
4. **Given** a user has previously saved a non-default `speckit-rest` URL (or encounters a network failure during sign-in), **When** `#/login` displays, **Then** the **Server endpoints** disclosure is expanded automatically so the target server address is visible and editable.

---

### User Story 4 - Session Revocation (`401`), Explicit Sign-Out, and Multi-Tab Synchronization (Priority: P2)

As a Spec Kit Studio user whose saved API key is revoked, rotated, or explicitly signed out on a shared computer, I want Studio to return cleanly to `#/login` with clear feedback and synchronize sign-in and sign-out across all open browser tabs.

**Why this priority**: Clean recovery from invalid/revoked credentials and reliable cross-tab sign-out are critical for security on shared machines and day-to-day key rotation.

**Independent Test**: Can be fully tested by triggering a `401` response for a saved key on startup (confirming automatic return to `#/login` with a revocation notice), clicking **Sign out** from the workspace (confirming token clearance and return to `#/login`), and verifying that signing in or signing out in one tab automatically transitions other open tabs.

**Acceptance Scenarios**:

1. **Given** a user has a previously saved API key that the server rejects with an unauthorized (`401`) error on startup, **When** the initial server check fails with `401`, **Then** the invalid saved key is cleared, the user is redirected to `#/login` (preserving their current route in `next`), and an informative notice explains that the saved API key is no longer valid and asks them to sign in with a new key.
2. **Given** a user has a valid saved API key, **When** the server is temporarily unreachable (network error or `5xx` failure, not `401`), **Then** the saved API key is NOT cleared, and the user sees a connection error screen with **Retry** and a **Sign out / Switch key** escape hatch.
3. **Given** an authenticated user clicks **Sign out** (from the sidebar footer or **Settings → Connection**), **When** sign-out executes, **Then** the saved API key is removed from browser storage, the current tab transitions immediately to `#/login`, and all other open Studio tabs in the same browser transition to `#/login`.
4. **Given** two Studio tabs are both open on `#/login` (with optional different `next` targets), **When** the user completes sign-in in Tab A, **Then** Tab B automatically detects the saved key and transitions out of `#/login` into its destination route without requiring a second sign-in.

---

### Edge Cases

- **No Back-button redirect loop**: Redirecting a signed-out visitor from `#/projects/demo` to `#/login?next=...` (or redirecting an authenticated user away from `#/login`) MUST replace the current history entry so pressing the browser Back button does not trap the user in a loop.
- **Whitespace-only or padded API keys**: Leading and trailing whitespace pasted alongside an API key MUST be trimmed before verification and storage; a whitespace-only entry MUST be treated as empty and blocked from submission.
- **Concurrent / double submission**: Pressing `Enter` repeatedly or clicking **Sign in** while verification is in flight MUST NOT fire duplicate concurrent verification requests.
- **Degraded browser storage**: If browser persistent storage is blocked or full (privacy mode / quota error), sign-in MUST still succeed for the current tab in memory and surface a non-blocking storage warning without echoing the raw API key.
- **Keyboard shortcuts inactive on Login**: Global workspace shortcuts (`⌘K` Command Palette, `S` for Spaces) MUST NOT open overlays or navigate away while on `#/login`.
- **Open-redirect defense on `next`**: Any `next` query value that does not resolve to an internal relative Studio path (e.g., `https://evil.example`, `//evil.example`, `javascript:...`, or `/login` itself) MUST be rejected and fall back to `#/`.
- **Secret hygiene**: The entered API key MUST remain masked (`type="password"`), MUST disable browser spellcheck/autocorrect/autocapitalize, and MUST NEVER appear in URLs, error banners, `next` parameters, or console logs.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST provide a dedicated standalone Sign In page at `#/login` rendered outside the main application shell (no workspace sidebar, command palette, or auto-opened Settings dialog).
- **FR-002**: When no saved API key is present and the active route is not a public read-only share route (`#/share/<token>`), the system MUST redirect the browser in place to `#/login` (encoding any non-root destination route in a `next` query parameter) without creating a Back-button redirect loop.
- **FR-003**: Public read-only shared feature routes (`#/share/<token>`) MUST strictly bypass `#/login` and remain accessible without an API key.
- **FR-004**: When an authenticated user visits `#/login`, the system MUST automatically redirect in place to the validated `next` route, or to `#/` when `next` is absent or invalid.
- **FR-005**: The `next` query parameter MUST be strictly validated to allow only relative internal workspace routes (excluding external origins, protocol-relative URLs, non-path schemes, `#/login`, and `#/share/*`), falling back safely to `#/` on any invalid value.
- **FR-006**: The Sign In page MUST display the Spec Kit Studio identity, a masked API key input (focused on mount, supporting `Enter` submission, with guidance on locating the key), a primary **Sign in** action (disabled when empty or verifying, showing a loading state while verifying), a light/dark theme toggle, and a concise browser-wide persistence disclosure.
- **FR-007**: Submitting the Sign In form MUST trim surrounding whitespace and verify the candidate API key against the configured server BEFORE persisting the key or entering the workspace, preventing duplicate submissions while a check is in flight.
- **FR-008**: On unauthorized (`401`) verification failure, the Sign In page MUST NOT persist the key and MUST show an inline error on the API key field and error banner stating the API key is invalid without echoing the raw key.
- **FR-009**: On network or non-`401` verification failure, the Sign In page MUST NOT persist the key, MUST show an actionable connection error banner, and MUST automatically expand the **Server endpoints** section so the user can adjust the target URL.
- **FR-010**: The Sign In page MUST include a collapsible **Server endpoints** section (collapsed by default when all saved endpoints are default/blank; auto-expanded if a custom `speckit-rest` URL is saved or a connection error occurs) allowing users to view and edit `speckit-rest`, Agent gateway, Sandbox service, and ERD service URLs prior to sign-in and persisting them upon successful verification.
- **FR-011**: If a previously saved API key fails startup verification with `401 Unauthorized`, the system MUST clear the invalid key and redirect to `#/login` (preserving the current route in `next`) with a clear notice explaining that the saved key is no longer valid. Transient network or `5xx` errors MUST preserve the saved key and offer both **Retry** and **Sign out** actions.
- **FR-012**: Authenticated users MUST have a clear **Sign out** control in the workspace sidebar (in addition to clearing the key in **Settings → Connection**) that clears the browser-wide saved API key and immediately transitions the current tab and all other open Studio tabs to `#/login`.
- **FR-013**: Signing in on one browser tab MUST automatically unlock other open Studio tabs waiting on `#/login` and navigate each tab to its validated `next` target (or `#/`).
- **FR-014**: While on `#/login`, the browser tab title MUST read `Sign in — Spec Kit Studio`, and workspace-only keyboard shortcuts (`⌘K`, `S`) MUST be disabled.
- **FR-015**: The Sign In page MUST meet WCAG AA accessibility standards: semantic `main` landmark, accessible `h1` heading, visibly labelled inputs, inline error feedback with polite/status announcements, full keyboard operability, and consistent light/dark theming.

### Key Entities

- **Login Route (`#/login`)**: Dedicated authentication route with optional validated `next` return path (`#/login` or `#/login?next=<encodedInternalPath>`), mutually exclusive with the authenticated workspace shell and bypassed by public `#/share/<token>` views.
- **Sign-In Verification Attempt**: Transient client-side submission state holding the candidate API key (never persisted until verified), candidate endpoint URLs, in-flight loading state, and categorized outcome (`verified`, `unauthorized`, `unreachable`, `storage_degraded`).
- **Return Destination (`next`)**: Sanitized internal Studio path (e.g., `/projects/demo/spaces?kind=constitution`) preserved across a sign-in round-trip and discarded if unsafe or recursive.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of unauthenticated workspace visits (root and deep links) land on the standalone `#/login` page with zero empty workspace shell or Settings modal flash.
- **SC-002**: 100% of invalid (`401`) or unreachable sign-in attempts stay on `#/login` with an actionable error message, zero persistence of invalid credentials, and zero exposure of raw API keys in UI messages or URLs.
- **SC-003**: 100% of valid deep links opened while signed out return to the exact destination route and query parameters immediately after sign-in, while 100% of unsafe/external `next` values fall back safely to `#/`.
- **SC-004**: 100% of public `#/share/<token>` links bypass `#/login` without requesting an API key.
- **SC-005**: Signing in or signing out in one browser tab synchronizes all other open Studio tabs to/from `#/login` within 1 second without manual page refresh.
- **SC-006**: Users with a local API key can complete sign-in from first load in under 15 seconds using keyboard-only navigation (paste key → press `Enter`).

## Assumptions

- **Existing token persistence model retained**: Browser-wide API key persistence (including cross-tab synchronization and graceful in-memory fallback when persistent browser storage is restricted) is reused as-is.
- **Existing server verification reused**: API key validity is verified using the server's existing authenticated server-status check, requiring no new backend authentication endpoints or server-side session cookies.
- **Settings → Connection remains available after sign-in**: Authenticated users can still view/update service endpoint URLs, rotate their API key, or clear/sign out from **Settings → Connection**, while initial sign-in moves out of Settings onto `#/login`.
- **No username/password or third-party OAuth**: Spec Kit Studio uses flat unscoped API keys per the project constitution; the Login page is purpose-built for API-key authentication only.
