# Client Storage & UI Contract: Browser-Wide Token Persistence

**Feature**: `019-browser-wide-token` | **Date**: 2026-12-07

No HTTP/REST API, OpenAPI schema, or `@speckit-studio/client` SDK contracts change in this feature. This document defines the internal client module and UI component contracts in `apps/speckit-web`.

## 1. Token Storage Module Contract (`apps/speckit-web/src/token-storage.ts`)

Re-exported from `apps/speckit-web/src/api.ts` for backward compatibility.

### Constants & Types

```ts
export const TOKEN_STORAGE_KEY = "speckit_studio_token";

export type TokenStorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface TokenStorageAdapters {
  local?: TokenStorageLike | null;
  session?: TokenStorageLike | null;
}

export interface TokenSaveResult {
  ok: boolean;
  token: string;
  persistedAcrossTabs: boolean;
  warning: string | null;
}

export interface TokenStorageEventLike {
  key: string | null;
  newValue: string | null;
  storageArea?: unknown;
}

export interface TokenWindowLike {
  addEventListener: (type: "storage", listener: (event: TokenStorageEventLike) => void) => void;
  removeEventListener: (type: "storage", listener: (event: TokenStorageEventLike) => void) => void;
}
```

### Functions

1. **`loadSavedToken(adapters?: TokenStorageAdapters): string`**
   - Reads `localStorage.getItem("speckit_studio_token")`.
   - If non-empty after `.trim()`: removes any stale `sessionStorage` entry (best-effort) and returns the trimmed token.
   - Otherwise reads `sessionStorage.getItem("speckit_studio_token")`.
   - If non-empty after `.trim()`: attempts to write it to `localStorage` and (only if that write succeeds) removes the `sessionStorage` entry; returns the trimmed token.
   - Never throws on storage access errors; returns `""` if no token is found or all reads fail.

2. **`saveToken(token: string, adapters?: TokenStorageAdapters): TokenSaveResult`**
   - Trims `token`.
   - If empty: performs no storage mutation and returns `{ ok: false, token: "", persistedAcrossTabs: false, warning: null }`.
   - Attempts `localStorage.setItem("speckit_studio_token", normalized)`:
     - On success: removes legacy `sessionStorage` entry (best-effort) and returns `{ ok: true, token: normalized, persistedAcrossTabs: true, warning: null }`.
     - On error: attempts fallback `sessionStorage.setItem("speckit_studio_token", normalized)` (best-effort) and returns `{ ok: true, token: normalized, persistedAcrossTabs: false, warning: "Browser-wide storage is unavailable; token is active for this tab only." }`.

3. **`clearSavedToken(adapters?: TokenStorageAdapters): void`**
   - Removes `"speckit_studio_token"` from `localStorage` (best-effort) and `sessionStorage` (best-effort).
   - Never throws on storage access errors.

4. **`subscribeToTokenChanges(onChange: (nextToken: string) => void, options?: { targetWindow?: TokenWindowLike | null; local?: TokenStorageLike | null }): () => void`**
   - Registers a `"storage"` listener on `targetWindow` (default `window` if defined).
   - Ignores events where `event.storageArea` is present and not equal to `local`.
   - When `event.key === "speckit_studio_token"`: calls `onChange((event.newValue ?? "").trim())`.
   - When `event.key === null` (`localStorage.clear()`): calls `onChange("")`.
   - Returns an idempotent unsubscribe function that removes the listener.

## 2. UI Component Contracts

### `SettingsDialogProps` (`apps/speckit-web/src/components/settings/settings-dialog.tsx`)

Additive optional props (backward-compatible):

```ts
onClearToken?: () => void;
tokenStorageWarning?: string | null;
```

### `ConnectionPanelProps` (`apps/speckit-web/src/components/settings/connection-panel.tsx`)

Additive optional props (backward-compatible):

```ts
onClearToken?: () => void;
tokenStorageWarning?: string | null;
```

### Behavioral Guarantees

- **Authentication Card — Bearer token row**:
  - Masked password input (`type="password"`).
  - Description explicitly states the token is saved across the browser (including new tabs and restarts) until cleared, with a shared-computer caution.
- **Authentication Card — Clear saved token row**:
  - Renders an Astryx `Button` with `label="Clear token"`, `variant="destructive"`, `size="sm"`, and `isDisabled={!token.trim()}`.
  - Clicking `Clear token` calls `onClearToken?.()`, clears `tokenDraft` to `""`, and updates the `role="status"` text to confirm the saved token was cleared from the browser.
- **Cross-tab draft preservation**:
  - When `token` prop updates while `isOpen` is `true`, `tokenDraft` syncs to the new `token` if and only if the user has not made unsaved edits to `tokenDraft` (`tokenDraft.trim() === previousCommittedToken.trim()`). Unsaved edits are preserved until Save, Reset, or reopening Settings.
- **Degraded storage feedback**:
  - When `tokenStorageWarning` is non-empty, the Connection settings status line surfaces the warning without exposing the raw token.
- **Public Share Isolation (`#/share/<token>`)**:
  - `App` skips `subscribeToTokenChanges` when `shouldBypassWorkspaceAuth(route)` is `true`, never creates workspace API clients, and never reads/modifies workspace token state for share fetches.
