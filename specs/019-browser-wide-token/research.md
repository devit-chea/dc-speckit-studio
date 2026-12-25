# Phase 0 Research: Browser-Wide Token Persistence in Spec Kit Web

**Feature**: `019-browser-wide-token` | **Date**: 2026-12-07

## Research Decisions

### 1. Browser-Wide Storage Mechanism

- **Decision**: Persist the normalized bearer token in `window.localStorage` under the existing key `speckit_studio_token` (replacing `window.sessionStorage`), matching all other browser-wide settings in `apps/speckit-web/src/api.ts` (`speckit_studio_url`, `speckit_studio_acp_url`, `speckit_studio_sandbox_url`, `speckit_studio_erd_url`, `speckit_studio_mode`, `speckit_studio_chat_width`, `speckit_studio_auto_title`).
- **Rationale**:
  - `localStorage` is scoped to the exact application origin (`scheme + host + port`) and shared across all tabs and windows within the same browser profile, surviving page reloads, tab closures, and browser restarts.
  - Standard browser isolation boundaries remain intact: private/incognito windows, separate browser profiles, and distinct origins do not share `localStorage`.
  - Synchronous read on initial React render (`useState(loadSavedToken)`) prevents an unauthenticated flash or unnecessary loading screen when opening a new tab or refreshing a session URL (preserving existing `App initial refresh render` test expectations).
  - Requires zero backend changes and zero new dependencies.
- **Alternatives considered**:
  - *`sessionStorage` + `BroadcastChannel` handshake*: Would share a token between simultaneously open tabs, but would still lose the token when all tabs close or after a browser restart, and requires an async startup race condition that flashes the missing-token screen on every new tab. Rejected because it does not satisfy FR-002 (persist across tab closures and browser restarts) and degrades startup UX.
  - *`HttpOnly` cookie via backend session endpoint*: Would require adding backend login/logout endpoints across `speckit-rest`, `speckit-acp`, `speckit-sandbox`, and `speckit-erd`, violating the Constitution's stateless flat API-key authentication model (`docs/security.md` §2: "There are no per-key scopes, role matrices, or HTTP key-management / session-token endpoints") and breaking cross-origin custom service URLs configured in Connection settings. Rejected.
  - *IndexedDB*: Asynchronous API that adds unnecessary complexity for a single string value and prevents synchronous initial render state initialization. Rejected.

### 2. Cross-Tab Synchronization Mechanism

- **Decision**: Subscribe to the native `window` `"storage"` event (`addEventListener("storage", ...)`) filtered to `localStorage` mutations on `key === "speckit_studio_token"` or `key === null` (`localStorage.clear()`).
- **Rationale**:
  - The browser automatically dispatches a `StorageEvent` to every other same-origin tab/window whenever `localStorage.setItem`, `localStorage.removeItem`, or `localStorage.clear` modifies the key—typically within a few milliseconds (well under the 1-second target in SC-003).
  - Handles external clearing (for example, DevTools or browser site-data clearing firing `key === null`) automatically.
  - Does not echo back to the originating tab, avoiding redundant state updates.
  - Easily unit-tested in Vitest without a real browser by injecting a lightweight `EventTarget` / mock `window` listener stub.
- **Alternatives considered**:
  - *`BroadcastChannel`*: Works for app-initiated saves/clears, but does not fire when storage is cleared via DevTools or `localStorage.clear()`, adds a second coordination primitive alongside `localStorage`, and requires extra mock scaffolding in Node/Vitest environments. Rejected as redundant.
  - *Polling `localStorage` on an interval*: Wasteful and introduces latency or timer leaks in tests. Rejected.

### 3. One-Time Legacy Migration (`sessionStorage` → `localStorage`)

- **Decision**: On startup (`loadSavedToken`), check `localStorage` first.
  - If `localStorage` has a non-empty trimmed token: use it and remove any stale `speckit_studio_token` entry from `sessionStorage`.
  - If `localStorage` has no token (or is empty) and `sessionStorage` has a non-empty trimmed token: attempt to write it to `localStorage`; if that write succeeds, remove the `sessionStorage` entry; if the write fails (restricted storage), keep the `sessionStorage` entry intact and return the token so the current tab keeps working.
- **Rationale**:
  - Guarantees 100% seamless upgrades for users who already have an authenticated tab open before deploying this change (FR-007, SC-004).
  - Prevents split-brain confusion where a stale `sessionStorage` token lingers after a browser-wide token is updated or cleared.
- **Alternatives considered**:
  - *No migration (drop `sessionStorage` immediately)*: Would log out every existing open tab on refresh. Rejected.
  - *Read `sessionStorage` first*: Would prevent cross-tab updates or clears in `localStorage` from overriding an older tab-local token. Rejected.

### 4. Graceful Storage Failure Fallback (Privacy Restrictions / Quota Errors)

- **Decision**: Wrap every `localStorage` and `sessionStorage` access in `token-storage.ts` inside `try/catch` helpers. `saveToken` returns a structured result `{ ok: boolean; persistedAcrossTabs: boolean; warning?: string }`:
  - Empty/whitespace input returns `{ ok: false, persistedAcrossTabs: false }` without modifying storage (FR-003).
  - When `localStorage.setItem` throws, attempt fallback `sessionStorage.setItem`; regardless of whether `sessionStorage` also throws, `App` still updates in-memory React `token` state so the current tab remains usable and passes `tokenStorageWarning` to `ConnectionPanel` (FR-010).
- **Rationale**:
  - Prevents unhandled exceptions in hardened browsers or iframe/privacy-restricted modes.
  - Keeps existing `saveToken(token)` call sites backward-compatible (callers that ignore the return value continue working unchanged).
- **Alternatives considered**:
  - *Let `localStorage` exceptions bubble to `AppErrorBoundary`*: Crashes the whole app instead of degrading gracefully. Rejected (violates FR-010).

### 5. Connection Settings UI & Unsaved Draft Preservation

- **Decision**:
  - In `ConnectionPanel` (`apps/speckit-web/src/components/settings/connection-panel.tsx`), update the `Bearer token` description to accurately document browser-wide persistence and shared-computer caution (FR-009).
  - Add a second `SettingsRow` inside the existing `Authentication` `SettingsCard` providing an explicit Astryx `<Button label="Clear token" variant="destructive" size="sm" isDisabled={!token.trim()} onClick={handleClearToken} />` (FR-006, US3).
  - Track the previously committed `token` prop via a ref so that when `token` changes via cross-tab sync while the modal is open:
    - If the user has NOT edited the token field (`tokenDraft.trim() === prevToken.trim()`), update `tokenDraft` to the new synced token.
    - If the user HAS typed unsaved edits (`tokenDraft.trim() !== prevToken.trim()`), preserve `tokenDraft` until they click `Save connection`, `Reset`, or close and reopen Settings (Edge Case 4).
  - In `App`, when a cross-tab `storage` event transitions `token` from `""` → non-empty while Settings is open on `"connection"`, automatically close Settings so the unauthenticated prompt dismisses cleanly (US2 Scenario 1). When `token` transitions non-empty → `""`, keep/clear state cleanly so `<StatusScreen kind="no-token" />` displays immediately (US2 Scenario 3).
- **Rationale**:
  - Uses existing Astryx `SettingsCard`, `SettingsRow`, `Button`, and `Text` primitives with zero custom CSS or raw HTML elements (Constitution Principle V, `apps/speckit-web/AGENTS.md`).
  - Clearly distinguishes `Clear token` (removes saved browser credential and disconnects all tabs) from `Reset` (reverts unsaved form edits).
- **Alternatives considered**:
  - *Allowing saving an empty input field to clear the token*: Error-prone (accidental deletion while editing URLs) and contradicts FR-003 ("MUST NOT allow saving an empty or whitespace-only value as a valid bearer token"). Rejected.
  - *Adding a confirmation modal for `Clear token`*: Over-engineered because clearing a client-side token is trivially reversible by re-pasting the token (unlike deleting server state or git branches). Rejected as unnecessary friction (Constitution Principle V).
