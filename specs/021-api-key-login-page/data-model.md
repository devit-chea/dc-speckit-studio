# Data Model: Dedicated API Key Login Page

**Feature**: `021-api-key-login-page` | **Date**: 2026-12-07

This feature is purely client-side authentication routing, pre-save API-key verification, and UI state inside `apps/speckit-web` plus user documentation. No backend database schemas or REST API payloads change.

## Client Route Entities (`apps/speckit-web/src/routes.ts`)

### `AppRoute` (Extended Discriminated Union)

| Variant | Fields | Canonical Hash Format | Auth Bypass |
| ------- | ------ | --------------------- | ----------- |
| `login` *(new)* | `page: "login"`, `next?: string` | `#/login` or `#/login?next=<encodedInternalPath>` | `false` (standalone auth view) |
| `share` | `page: "share"`, `token: string`, `file?: string` | `#/share/<token>[?file=<file>]` | `true` (bypasses `#/login`) |
| `detail` | `page: "detail"`, `projectId: string \| null`, `section: ProjectSection`, `sessionId?: string` | `#/projects/<id>[...]` or `#/` | `false` |
| `spaces` | `page: "spaces"`, `projectId: string`, `doc?: WorkspaceDoc` | `#/projects/<id>/spaces[?<docQuery>]` | `false` |
| `group` | `page: "group"`, `groupId: string`, `section: GroupSection`, `sessionId?: string` | `#/groups/<id>[...]` | `false` |
| `group-spaces` | `page: "group-spaces"`, `groupId: string`, `doc?: WorkspaceDoc` | `#/groups/<id>/spaces[?<docQuery>]` | `false` |
| `sandbox` | `page: "sandbox"`, `section: SandboxSection` | `#/sandbox[/<section>]` | `false` |
| `erd` | `page: "erd"`, `projectId: string \| null`, ... | `#/erd[/<id>[?...]]` | `false` |

### `LoginNextPath` Validation Constraints (`AppRoute.next`)

- **Type**: `string | undefined` (optional).
- **Allowed format**: Relative internal hash path beginning with `/` (e.g. `/projects/demo/spaces?kind=constitution`).
- **Rejected values** (sanitized to `undefined`, falling back to `#/`):
  - Empty or whitespace-only string
  - Bare `/`
  - Protocol-relative paths (`//...`)
  - Backslashes (`\`), control characters (`\x00`–`\x1f`, `\x7f`), or scheme prefixes (`http:`, `https:`, `javascript:`, `data:`)
  - Recursive login paths (`/login`, `/login?...`, `/login/...`)
  - Public share paths (`/share`, `/share/...`)

## Verification Entities (`apps/speckit-web/src/components/auth/verify-api-key.ts`)

### `VerifyApiKeyInput`

- `baseUrl: string` — trimmed server base URL (`""` means same-origin dev proxy).
- `apiKey: string` — candidate API key; trimmed before verification; never persisted if verification fails; never logged or echoed in errors.

### `VerifyApiKeyResult` (Discriminated Union)

| `ok` | `kind` | Additional Fields | UI Reaction |
| ---- | ------ | ----------------- | ----------- |
| `true` | *(n/a)* | `apiKey: string`, `serverInfo: ServerInfo` | Persist token & endpoints via `saveToken` / `save*Url`, set `serverInfo`, navigate in place to `#${next}` or `#/` |
| `false` | `"empty"` | `message: string` | Inline error on API key input; no network call; key not saved |
| `false` | `"unauthorized"` | `message: string` | Inline error on API key input + error `Banner`; key not saved |
| `false` | `"unreachable"` | `message: string` | Error `Banner` + auto-expand `Server endpoints` `Collapsible`; key not saved |

### `LoginSubmitPayload` (`onAuthenticated` callback)

- `apiKey: string` (trimmed, verified)
- `serverInfo: ServerInfo`
- `baseUrl: string`
- `acpUrl: string`
- `sandboxUrl: string`
- `erdUrl: string`

## State Transitions

### Auth Route Guard Transition (`resolveAuthRedirectHash`)

```text
Incoming (route, rawHash, hasToken):
  1. route.page === "share"                   ──► null (public bypass; never redirect)
  2. !hasToken && route.page === "login"      ──► null (already on Login)
  3. !hasToken && route.page !== "login"      ──► buildLoginHash(extractNextFromHash(rawHash))
  4.  hasToken && route.page === "login"      ──► route.next ? `#${route.next}` : "#/"
  5.  hasToken && route.page !== "login"      ──► null (normal authenticated workspace)
```

All redirects apply via `window.history.replaceState(null, "", target)` + `setRoute(parseHashRoute(target))` so Back navigation never loops.

### Startup Error Recovery (`refreshGlobal`)

```text
Startup fetch with saved token:
  ├─► 200 OK                  ──► Workspace loads normally
  ├─► 401 Unauthorized        ──► clearSavedToken() + setToken("") + loginNotice("Your saved API key is no longer valid...") ──► redirect to #/login?next=<current>
  └─► Network / 5xx error     ──► Keep saved token + StatusScreen("error") with Retry & Sign out buttons
```

### Multi-Tab Sync (`subscribeToTokenChanges`)

- **Tab A signs in** → `localStorage` emits `"storage"` event → Tab B sets `token` → `resolveAuthRedirectHash` moves Tab B from `#/login?next=<tabBNext>` to `#<tabBNext>` (or `#/`).
- **Tab A signs out** → `clearSavedToken()` removes key → Tab B sets `token("")` → `resolveAuthRedirectHash` moves Tab B to `#/login?next=<tabBCurrent>` and renders `LoginPage`.
