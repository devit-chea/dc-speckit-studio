# Quickstart Validation Guide: Dedicated API Key Login Page

**Feature**: `021-api-key-login-page` | **Date**: 2026-12-07

## Prerequisites

- Node.js `>= 22` and `pnpm` installed at the repository root.
- Dependencies installed (`pnpm install`).

## 1. Automated Verification Ladder

Run from the repository root:

```bash
# Focused web test suite (routes, auth redirect, verify-api-key, LoginPage, StatusScreen, AppSideNav, cross-tab sync)
pnpm --filter speckit-web test

# Workspace typecheck, production build, and Astryx built-output doctor check
pnpm typecheck
pnpm build
pnpm --filter speckit-web exec astryx doctor --built dist

# Full monorepo tests + Spec Kit CLI drift check
pnpm test
pnpm --filter @speckit-studio/specify-cli test
```

**Expected outcomes**:
- All Vitest suites in `apps/speckit-web` pass, covering:
  - `routes.test.ts`: `#/login` parsing, `sanitizeLoginNext` open-redirect/loop rejections, `buildLoginHash`, `extractNextFromHash`, `resolveAuthRedirectHash` for signed-out/signed-in/share/legacy-focus cases.
  - `verify-api-key.test.ts`: empty key, `200` success, `401` invalid key (without raw key leakage), network/5xx unreachable categorization, `isUnauthorizedError`.
  - `login-page.test.tsx`: standalone `main` landmark & `h1`, masked `TextInput`, `Sign in` button disabled when empty, `Server endpoints` collapsed by default vs expanded when custom URL present, revocation notice banner, theme toggle, persistence disclosure, zero empty `AppShell` flash on initial signed-out `App` render.
  - `app-side-nav` / `status-screen` / `use-agent-chat.test.tsx`: `Sign out` trigger in sidebar footer, `Retry` + `Sign out` on transient offline screen, public `#/share/*` isolation, cross-tab token sync.
- `astryx doctor --built dist` passes with zero errors (confirming zero raw `<div>`/`<span>`/hardcoded hex/px violations).
- Full monorepo `pnpm typecheck`, `pnpm build`, `pnpm test`, and CLI drift checks exit `0`.

## 2. Manual End-to-End Smoke Walkthrough

Start local Studio (`pnpm dev`) and test in a browser:

1. **Signed-out entry & invalid key rejection**:
   - Clear site storage and open `http://127.0.0.1:5173/#/projects/demo/spaces?kind=constitution`.
   - Confirm immediate standalone `#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution` screen with tab title `Sign in — Spec Kit Studio` and zero sidebar/Settings flash.
   - Submit an invalid key (`bad-key`) → stays on `#/login`, shows `"Invalid API key. Check the key and try again."`, does not save `bad-key` to `localStorage`.
2. **Valid sign-in & deep-link return**:
   - Paste valid key from `~/.local/state/speckit-rest/token` and press `Enter`.
   - Confirm direct landing on `#/projects/demo/spaces?kind=constitution` with `constitution.md` open and Back button does not loop to `#/login`.
3. **Optional Server endpoints**:
   - Sign out via sidebar footer **Sign out** icon → returns to `#/login`.
   - Expand **Server endpoints**, enter an unreachable URL (e.g. `http://127.0.0.1:1`), submit → shows connection error banner and keeps **Server endpoints** expanded.
4. **Multi-tab sync & public share bypass**:
   - Open two tabs at `#/login`; sign in on Tab 1 → Tab 2 unlocks automatically.
   - Sign out on Tab 1 → Tab 2 immediately returns to `#/login`.
   - Open a `#/share/<token>` link while signed out → renders Shared Spaces without redirecting to `#/login`.
