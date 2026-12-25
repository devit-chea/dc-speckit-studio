# Data Model: Browser-Wide Token Persistence in Spec Kit Web

**Feature**: `019-browser-wide-token` | **Date**: 2026-12-07

This feature is strictly client-side within `apps/speckit-web`. It introduces no relational tables, backend files, or server-side session entities.

## Entities

### 1. Saved Workspace Credential

Represents the browser-wide bearer token stored in Web Storage for the current origin.

| Field / Storage Slot | Type | Storage Scope | Validation & Normalization Rules |
|---|---|---|---|
| `localStorage["speckit_studio_token"]` | `string \| null` | Browser-wide, origin-scoped (persists across tabs, windows, reloads, restarts) | Trimmed non-empty string when configured; key removed (`null`) when cleared. Empty or whitespace-only strings MUST NOT be written. |
| `sessionStorage["speckit_studio_token"]` | `string \| null` | Legacy / degraded fallback, tab-scoped | Read on startup only when `localStorage` has no token; removed upon successful migration, save, or clear. Used as write fallback only if `localStorage.setItem` throws. |

#### Invariants
- Never contains leading or trailing whitespace once saved via `saveToken`.
- Never exists in both `localStorage` and `sessionStorage` simultaneously after a normal load, save, or clear when `localStorage` is writable.
- Never persisted to URL hash, query parameters, `document.title`, or console/telemetry logs.

### 2. Token Save Result (`TokenSaveResult`)

In-memory return value from `saveToken` indicating whether browser-wide persistence succeeded.

| Field | Type | Description |
|---|---|---|
| `ok` | `boolean` | `false` only if input is empty/whitespace-only; `true` when normalized token is accepted for use. |
| `token` | `string` | Normalized trimmed token string (`""` when `ok` is `false`). |
| `persistedAcrossTabs` | `boolean` | `true` when written to `localStorage`; `false` when `localStorage` write failed and fell back to `sessionStorage` or memory-only. |
| `warning` | `string \| null` | User-facing degraded-storage warning message when `ok && !persistedAcrossTabs`, else `null`. |

### 3. Workspace Tab Connection State

In-memory React state held by `App` per open browser tab.

| Field | Type | Scope | Notes |
|---|---|---|---|
| `token` | `string` | Per-tab runtime state | Initialized synchronously via `loadSavedToken()`. Updated by local `saveConnection`, local `clearConnectionToken`, or cross-tab `storage` events (ignored on `#/share/*` routes). |
| `tokenStorageWarning` | `string \| null` | Per-tab runtime state | Populated when browser-wide persistence fails on save; cleared on subsequent successful save, clear, or cross-tab sync. |
| `isShareRoute` | `boolean` | Derived from hash route (`shouldBypassWorkspaceAuth(route)`) | When `true`, workspace clients (`client`, `gateway`, `sandboxClient`, `erdClient`) remain `null`, Settings does not auto-open, and cross-tab token subscriptions are inactive. |

## State Transitions

```text
[Unauthenticated: token = ""]
   │
   ├── (Local save valid token) ──► write localStorage["speckit_studio_token"]
   │                                remove legacy sessionStorage copy
   │                                set token = trimmed
   │                                (other tabs receive storage event)
   │                                ──► [Authenticated: token = T1]
   │
   ├── (Startup migration)      ──► localStorage empty & sessionStorage has T1
   │                                write localStorage, remove sessionStorage
   │                                ──► [Authenticated: token = T1]
   │
   └── (Cross-tab storage event: key="speckit_studio_token", newValue=T1)
                                ──► set token = trimmed(T1)
                                    dismiss auto-opened missing-token Settings
                                    ──► [Authenticated: token = T1]

[Authenticated: token = T1]
   │
   ├── (Local save T2)          ──► write localStorage = T2, set token = T2
   │                                (other tabs receive storage event)
   │                                ──► [Authenticated: token = T2]
   │
   ├── (Cross-tab storage event: key="speckit_studio_token", newValue=T2)
   │                            ──► set token = trimmed(T2)
   │                                recreate service clients; preserve dirty form draft
   │                                ──► [Authenticated: token = T2]
   │
   ├── (Local Clear token)      ──► remove localStorage & sessionStorage keys
   │                                set token = "", clear connectionError & warning
   │                                (other tabs receive storage event with newValue=null)
   │                                ──► [Unauthenticated: token = ""]
   │
   └── (Cross-tab storage event: key="speckit_studio_token" & newValue=null, OR key=null)
                                ──► set token = "", clear connectionError & warning
                                    service clients become null → StatusScreen("no-token")
                                    ──► [Unauthenticated: token = ""]
```
