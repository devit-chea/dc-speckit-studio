# Quickstart Validation Guide: Browser-Wide Token Persistence

**Feature**: `019-browser-wide-token` | **Date**: 2026-12-07

Use these verification steps after implementation to confirm every requirement in [spec.md](./spec.md) and [contracts/browser-token-storage.md](./contracts/browser-token-storage.md).

## Prerequisites

- Node.js `>= 20` and `pnpm` installed at the repository root.
- Dependencies installed (`pnpm install`).
- For live multi-tab browser checks: `speckit-rest` and `speckit-web` running locally via `pnpm dev`.

## 1. Automated Verification Ladder

Run from the repository root:

```bash
pnpm --filter speckit-web test
pnpm --filter speckit-web typecheck
pnpm --filter speckit-web build
pnpm --filter speckit-web astryx doctor --built dist
```

Workspace-wide checks before merge:

```bash
pnpm typecheck
pnpm build
pnpm test
```

### Expected Automated Coverage

- **Unit tests (`apps/speckit-web/src/token-storage.test.ts`)**:
  - Saving a token persists trimmed value to `localStorage` and removes any legacy `sessionStorage` copy.
  - Empty or whitespace-only input does not overwrite an existing saved token.
  - Startup load migrates a legacy `sessionStorage` token into `localStorage` and cleans up `sessionStorage`; prefers `localStorage` when both exist.
  - `clearSavedToken` removes keys from both `localStorage` and `sessionStorage`.
  - `subscribeToTokenChanges` reacts to `localStorage` updates (`setItem`), removals (`removeItem`), and full clears (`key === null`), while ignoring unrelated keys and `sessionStorage` events.
  - Throwing `localStorage` degrades gracefully to `sessionStorage`/in-memory fallback and returns a non-empty `warning` without crashing.
- **Component & App tests (`apps/speckit-web/src/components/settings/settings-dialog.test.tsx`, `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`)**:
  - Connection pane renders updated browser-wide storage description and `Clear token` button (enabled when token is saved, disabled when empty).
  - Degraded storage warning renders cleanly when provided.
  - Initial refresh render works with browser-wide saved token and public `#/share/*` views remain isolated.

## 2. Manual End-to-End Multi-Tab Browser Validation

1. Start local Studio services:
   ```bash
   pnpm dev
   ```
2. Open `http://127.0.0.1:5173` in **Tab A** and **Tab B** (with no token saved yet).
   - **Expected**: Both tabs show the missing-token state / Connection settings prompt.
3. In **Tab A**, open **Settings → Connection**, paste the valid bearer token from `~/.local/state/speckit-rest/api-key` (or `token`), and click **Save connection**.
   - **Expected (US1 + US2)**: Tab A connects immediately; **Tab B** automatically dismisses the missing-token prompt and connects within 1 second without refreshing.
4. Open a brand-new **Tab C** to `http://127.0.0.1:5173`.
   - **Expected (US1)**: Tab C connects immediately with zero token entry prompts.
5. Close **all** Spec Kit Studio tabs, then open a new tab to `http://127.0.0.1:5173`.
   - **Expected (US1)**: Studio restores the saved token and connects automatically.
6. With **Tab A** and **Tab B** open and connected, open a public read-only feature share URL (`http://127.0.0.1:5173/#/share/<share-token>`) in **Tab C**.
   - **Expected (FR-008)**: Tab C loads the shared feature via `X-Share-Token` without sending `Authorization: Bearer` and without altering Tab A/B's saved token.
7. In **Tab A**, open **Settings → Connection**, verify the Authentication copy explains browser-wide persistence and shared-computer caution, and click **Clear token**.
   - **Expected (US2 + US3)**: Tab A disconnects and disables `Clear token`; **Tab B** automatically disconnects and shows the missing-token prompt within 1 second; opening a new tab requires entering a token again.
8. Verify legacy migration in DevTools Console:
   - Run `localStorage.removeItem("speckit_studio_token"); sessionStorage.setItem("speckit_studio_token", "<valid-token>"); location.reload();`
   - **Expected (FR-007)**: Page reloads authenticated, `localStorage.getItem("speckit_studio_token")` now holds the token, `sessionStorage.getItem("speckit_studio_token")` is `null`, and opening a new tab connects automatically.
