# Quickstart Validation Guide: Read-Only Feature Share Mode

**Feature**: `018-focus-feature-share` | **Date**: 2026-12-07

This guide defines end-to-end verification steps proving all user stories and security boundaries work as specified in [spec.md](./spec.md), [data-model.md](./data-model.md), [contracts/rest-api.md](./contracts/rest-api.md), and [contracts/ui-routes-and-views.md](./contracts/ui-routes-and-views.md).

## Prerequisites

- Node.js `>= 20` (`>= 22` if running `speckit-acp`) and `pnpm` installed
- Dependencies installed (`pnpm install`)
- A local Spec Kit project containing at least one feature under `specs/` (this repository itself works)

## 1. Automated Verification Ladder

Run the workspace verification suite before manual verification:

```bash
pnpm typecheck
pnpm build
pnpm test
pnpm --filter @speckit-studio/specify-cli test
```

Expected:
- Zero TypeScript errors across `packages/client`, `apps/speckit-rest`, and `apps/speckit-web`.
- All deterministic unit & integration tests pass, including:
  - `apps/speckit-rest/test/shares.test.ts` (creation, CSPRNG uniqueness, atomic `0600` persistence, live read, path-traversal/symlink denial, constitution/other-feature isolation, expiration, confirmation-gated revocation, uniform `404 share_unavailable`, IP rate limiting, `--readonly` enforcement, telemetry audit redaction).
  - `packages/client` share client & management tests.
  - `apps/speckit-web` route parsing (`routes.test.ts`), `FeatureShareDialog`, and `SharedFeatureFocusPage` component tests.
- CLI drift detection (`packages/specify-cli/test/drift.test.ts`) remains green.

## 2. Start Local Services

Start `speckit-rest` (with a persistent state directory and telemetry log) and `speckit-web`:

```bash
# Terminal 1: speckit-rest
SPECKIT_REST_ROOTS="$(pwd)" \
SPECKIT_REST_STATE_DIR="/tmp/speckit-share-state" \
SPECKIT_REST_TELEMETRY_LOG="/tmp/speckit-share-state/telemetry.jsonl" \
pnpm --filter speckit-rest dev

# Terminal 2: speckit-web
pnpm --filter speckit-web dev
```

Note the startup API key printed by `speckit-rest` (or read `/tmp/speckit-share-state/api-key`).

## 3. End-to-End Validation Scenarios

### Scenario A — Create & Copy a Feature Share Link (US1, SC-001)

1. Open `http://127.0.0.1:5173`, enter the API key in Settings → Connection, and open a project in **Focus Mode** (press `f` or click Focus).
2. Select a feature (e.g., `018-focus-feature-share`) in the top bar.
3. Click **Share** in the top bar, optionally enter a label (e.g., `PM review`) and choose an expiration (e.g., `7 days`), and click **Create share link**.
4. Confirm a unique URL of the form `http://127.0.0.1:5173/#/share/fs_<43chars>` appears with a one-click **Copy link** button showing confirmation feedback.
5. Reload the page, re-open **Share**, and confirm the link persists in the list with status `Active`.
6. Verify `/tmp/speckit-share-state/shares.json` has mode `0600`.

### Scenario B — Browse in Read-Only Shared Focus Mode Without Credentials (US2, SC-002, SC-006)

1. Open a **fresh private/incognito browser window** (no saved API key or settings) and paste the copied `#/share/fs_...` link.
2. Confirm the app opens directly into **Read-Only Shared Focus Mode** (no Settings/connection modal, `< 2s` load), showing:
   - Project name, feature slug, and visible **Read-only shared view** badge.
   - Artifact tabs (`Spec`, `Plan`, `Tasks`) — no `Constitution` tab.
   - Left **Documents** navigator listing ONLY files inside that single feature directory (no `constitution.md`, `extensions.yml`, Bugs, or Ideas).
   - Center rendered Markdown document (defaulting to `spec.md`) with zero editing controls.
   - Right sidebar with **Outline** and **Tasks** tabs only (no **Agent** tab).
3. Test reading interactions: switch between `spec.md`, `plan.md`, `tasks.md`, and nested files (e.g., `contracts/rest-api.md`), click headings in Outline, toggle Zen mode (`⌘.`), toggle panels (`⌘B`), and toggle light/dark mode.

### Scenario C — Live Refresh Verification (FR-004)

1. In the authenticated window (or editor), make a small edit to `spec.md` in the shared feature and save.
2. In the incognito shared view, click **Reload** (or switch files and switch back).
3. Confirm the updated content appears immediately.

### Scenario D — Deep-Linking & Path Traversal Defense (US4, FR-015, FR-016, SC-003)

1. In the shared view, click `plan.md`; confirm the URL updates to `#/share/fs_...?file=plan.md`.
2. Open that URL in another incognito tab and confirm `plan.md` opens directly.
3. Test out-of-scope access against the REST API directly (replacing `<TOKEN>`):
   ```bash
   # Valid read succeeds (200)
   curl -s -H "X-Share-Token: <TOKEN>" http://127.0.0.1:8765/v1/shared/feature | jq .ok

   # Traversal attempt fails closed (400 bad_request)
   curl -i -s -H "X-Share-Token: <TOKEN>" "http://127.0.0.1:8765/v1/shared/feature/files/..%2F..%2F.specify%2Fmemory%2Fconstitution.md"

   # Authenticated workspace endpoint rejects share token (401 unauthorized)
   curl -i -s -H "Authorization: Bearer <TOKEN>" http://127.0.0.1:8765/v1/projects
   ```
4. Confirm zero out-of-scope paths or contents are exposed.

### Scenario E — Revocation, Uniform Denial & Zero-Leak Telemetry (US3, FR-010, FR-012, FR-013, FR-014, SC-004, SC-005)

1. In the authenticated Focus Mode **Share** dialog, click **Revoke** on the active link, confirm the two-step prompt (**Confirm revoke**), and verify the status immediately changes to `Revoked` with copy disabled.
2. Refresh the incognito shared tab; confirm it immediately shows the uniform **"This shared view is unavailable or has expired"** screen (`404 share_unavailable`).
3. Open a bogus link (`#/share/fs_doesnotexist0000000000000000000000000000000`) and confirm the exact same uniform error state is returned.
4. Inspect `/tmp/speckit-share-state/telemetry.jsonl`:
   - Confirm `share.create`, `share.read`, `share.read_file`, `share.revoke`, and `share.denied` entries exist with `project`, `feature`, and `shareId`.
   - Confirm `grep -c "<TOKEN>" /tmp/speckit-share-state/telemetry.jsonl` returns `0` (raw share token never logged).
