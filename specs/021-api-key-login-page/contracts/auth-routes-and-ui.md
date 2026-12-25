# Auth Routing, Verification & UI Contract: Dedicated API Key Login Page

**Feature**: `021-api-key-login-page` | **Date**: 2026-12-07

No REST HTTP endpoints, OpenAPI specs, ACP gateway protocols, MCP tools, or `@speckit-studio/client` SDK signatures change. Existing `GET /v1/server/info` (via `BrowserSpecKitRestClient.serverInfo()`) is reused for pre-save API-key verification.

---

## 1. Web Hash Route Contract (`apps/speckit-web/src/routes.ts`)

| Route Input | Parsed `AppRoute` | Redirect when Signed Out | Redirect when Signed In |
| ----------- | ----------------- | ------------------------ | ----------------------- |
| `#/login` | `{ page: "login" }` | `null` (stay on Login) | `#/` |
| `#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution` | `{ page: "login", next: "/projects/demo/spaces?kind=constitution" }` | `null` (stay on Login) | `#/projects/demo/spaces?kind=constitution` |
| `#/login?next=https%3A%2F%2Fevil.example` | `{ page: "login" }` (`next` stripped) | `null` (stay on Login) | `#/` |
| `#/login?next=%2F%2Fevil.example` | `{ page: "login" }` (`next` stripped) | `null` (stay on Login) | `#/` |
| `#/login?next=%2Flogin` | `{ page: "login" }` (`next` stripped) | `null` (stay on Login) | `#/` |
| `#/login?next=%2Fshare%2Ffs_abc` | `{ page: "login" }` (`next` stripped) | `null` (stay on Login) | `#/` |
| `#/` | `{ page: "detail", projectId: null, section: "agent" }` | `#/login` | `null` |
| `#/projects/demo/spaces?kind=constitution` | `{ page: "spaces", projectId: "demo", doc: { kind: "constitution" } }` | `#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution` | `null` |
| `#/projects/demo/focus?kind=constitution` | `{ page: "spaces", projectId: "demo", doc: { kind: "constitution" } }` | `#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution` | `#/projects/demo/spaces?kind=constitution` |
| `#/share/fs_abc?file=spec.md` | `{ page: "share", token: "fs_abc", file: "spec.md" }` | `null` (public bypass) | `null` (public bypass) |

### Route Helpers Exported by `apps/speckit-web/src/routes.ts`

- `sanitizeLoginNext(raw?: string | null): string | undefined`
- `extractNextFromHash(hash: string): string | undefined`
- `buildLoginHash(next?: string): string`
- `resolveAuthRedirectHash(route: AppRoute, rawHash: string, hasToken: boolean): string | null`

---

## 2. Login Page UI & Accessibility Contract (`apps/speckit-web/src/components/auth/login-page.tsx`)

| Element | Astryx Component / Semantic Role | Exact Copy / Attributes |
| ------- | -------------------------------- | ----------------------- |
| Page landmark | `Center` (`role="main"`) | Standalone full-viewport (`minHeight: "100%"`, `backgroundColor: "var(--color-background-body)"`) |
| Browser tab title | `document.title` (`app.tsx`) | `Sign in — Spec Kit Studio` |
| Theme toggle | `IconButton` (top-right) | `label="Switch to light mode"` / `"Switch to dark mode"` |
| Brand header | `Icon` (`Layers`) + `Text` | `Spec Kit Studio` |
| Card heading | `Heading` (`level={2}`, `accessibilityLevel={1}`) | `Sign in with API key` |
| Card subtitle | `Text` (`color="secondary"`) | `Connect to your Spec Kit Studio server to access projects, agents, and Spaces.` |
| Revoked/error/warning notice | `Banner` (`status="error" \| "warning"`) | Shown for `401`, unreachable server, startup revocation (`"Your saved API key is no longer valid. Sign in with a new key."`), or storage warning; never echoes raw API key |
| API key input | `TextInput` (`type="password"`, `size="lg"`, `hasAutoFocus`, `isRequired`, `startIcon={KeyRound}`) | `label="API key"`, `placeholder="Paste your API key"`, `description="Found in ~/.local/state/speckit-rest/token or your server API key configuration."`, `autoComplete="off"`, `hasSpellCheck={false}`, `hasAutoCorrect={false}`, `autoCapitalize="none"`, `onEnter={handleSubmit}` |
| Primary submit | `Button` (`variant="primary"`, `size="lg"`) | `label="Sign in"`, `isLoading={isVerifying}`, `isDisabled={!trimmedKey \|\| isVerifying}` |
| Optional endpoints disclosure | `Collapsible` (`defaultIsOpen={hasCustomServerUrl}`) | Trigger: `Server endpoints`; fields: `speckit-rest URL`, `Agent gateway URL`, `Sandbox service URL`, `ERD service URL`; auto-expands on unreachable error |
| Persistence footer | `Text` (`type="supporting"`, `color="secondary"`) | `Saved across tabs in this browser until you sign out. Sign out when using a shared computer.` |

---

## 3. Workspace Sign-Out & Offline Escape Hatch Contract

| Surface | Control | Behavior |
| ------- | ------- | -------- |
| `AppSideNav` footer (`app-side-nav.tsx`) | `IconButton` (`LogOut`, `label="Sign out"`, `tooltip="Sign out"`) | Calls `clearSavedToken()`, resets workspace state, closes Settings if open, redirects in place to `#/login`, syncs all open tabs to `#/login` |
| `StatusScreen` (`kind="error"`, `status-screen.tsx`) | Primary `Retry` + secondary `Sign out` `Button` | `Retry` retries `refreshGlobal()` preserving the saved key; `Sign out` clears the key and returns to `#/login` |
| `Settings → Connection` (`connection-panel.tsx`) | Existing `Clear token` `Button` | Unchanged behavior: clears saved token and returns all open tabs to `#/login` |
| Global keyboard shortcuts (`app.tsx`) | `⌘K` and `S` | Disabled while on `#/login` or `!token` (in addition to `#/share/*`) |

---

## 4. Documentation Contract

| File | Updates |
| ---- | ------- |
| `apps/speckit-web/README.md` | Document `#/login` sign-in flow and add `src/components/auth/` to layout table |
| `docs/web-dashboard.md` | Update Running/Authentication steps to describe the dedicated `#/login` page, optional Server endpoints disclosure, and Sign out |
| `usage.md` | Update initial dashboard sign-in note to mention the `#/login` API key page |
