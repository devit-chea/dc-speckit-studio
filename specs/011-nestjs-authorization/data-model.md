# Data Model: Policy-Based Authorization (`apps/speckit-rest`)

**Feature**: `011-nestjs-authorization` | **Date**: 2026-12-05

## Entities

### 1. `AuthContext` (Authorization Subject / Actor)
Immutable authenticated caller identity attached to the request by `SecurityLifecycleService` (`AUTH_MAP` WeakMap) and read by `AuthorizationModule`'s `getUser` callback. Guests are represented as `null`.

| Field | Type | Constraints |
|---|---|---|
| `name` | `string` | Non-empty identifier (`"primary"`, scoped token name, or session token label); logged in audit entries (never contains raw secret). |
| `scope` | `"read" \| "write" \| "admin" \| "session"` | Rank ordering: `read = 1`, `write = 2`, `session = 2`, `admin = 3`. |
| `projectId` | `string?` | Required and non-empty when `scope === "session"`; absent for `read`, `write`, `admin`. |

---

### 2. `ServerAccessPolicy` (`@Policy()`)
Domain policy governing privilege tiers (`read`, `write`, `danger`, dynamic `Risk`) and server read-only mode. Injects `APP_CONFIG_KEY` (`Config`).

| Ability | Signature | Returns `true` iff |
|---|---|---|
| `read` | `(actor: AuthContext \| null) => boolean` | `actor !== null` |
| `write` | `(actor: AuthContext \| null) => boolean` | `actor !== null && SCOPE_RANK[actor.scope] >= SCOPE_RANK.write` |
| `danger` | `(actor: AuthContext \| null) => boolean` | `actor !== null && SCOPE_RANK[actor.scope] >= SCOPE_RANK.admin` |
| `mutate` | `(actor: AuthContext \| null) => boolean` | `actor !== null && !this.config.readonly` |
| `executeRisk` | `(actor: AuthContext \| null, risk: Risk) => boolean` | `actor !== null && SCOPE_RANK[actor.scope] >= SCOPE_RANK[RISK_MIN_SCOPE[risk]]` |

---

### 3. `SessionIsolationPolicy` (`@Policy()`)
Domain policy confining `session`-scoped tokens to their bound project and deny-by-default route allow-list.

| Ability | Signature | Returns `true` iff |
|---|---|---|
| `nonSession` | `(actor: AuthContext \| null) => boolean` | `actor !== null && actor.scope !== "session"` |
| `accessProject` | `(actor: AuthContext \| null, projectId: string) => boolean` | `actor !== null && (actor.scope !== "session" || (Boolean(actor.projectId) && actor.projectId === projectId))` |
| `accessRoute` | `(actor: AuthContext \| null, method: string, pathname: string) => boolean` | `actor !== null && (actor.scope !== "session" || (Boolean(actor.projectId) && isSessionTokenRouteAllowed(method, pathname, actor.projectId)))` |

---

### 4. `JobPolicy` (`@Policy()`)
Domain policy governing per-job visibility and cancellation across session and non-session callers.

| Ability | Signature | Returns `true` iff |
|---|---|---|
| `view` | `(actor: AuthContext \| null, jobProject?: string) => boolean` | `actor !== null && (actor.scope !== "session" || (Boolean(actor.projectId) && jobProject === actor.projectId))` |
| `cancel` | `(actor: AuthContext \| null, jobProject?: string) => boolean` | `actor !== null && SCOPE_RANK[actor.scope] >= SCOPE_RANK.write && (actor.scope !== "session" || (Boolean(actor.projectId) && jobProject === actor.projectId))` |

---

### 5. `AuthorizationError` → Canonical HTTP Error Envelope Mapping
Produced by `@nestjs/authorization` (`AuthorizationGuard` or `AuthorizationService.authorize()`) and formatted centrally in `formatErrorResponse()`.

| `AuthorizationError.reason` | `AuthorizationError.policy` | `AuthorizationError.ability` | HTTP Status | Error Code | Extra `details` |
|---|---|---|---|---|---|
| `"unauthenticated"` | any / `null` | any / `null` | `401` | `"unauthorized"` | — |
| `"forbidden"` | `"SessionIsolationPolicy"` | `"nonSession"` / `"accessProject"` / `"accessRoute"` | `403` | `"forbidden"` | `{ reason: "session_token_route" }` |
| `"forbidden"` | `"ServerAccessPolicy"` | `"mutate"` | `403` | `"read_only_mode"` | — |
| `"forbidden"` | `"ServerAccessPolicy"` | `"read"` / `"write"` / `"danger"` / `"executeRisk"` | `403` | `"insufficient_scope"` | — |
| `"forbidden"` | `"JobPolicy"` | `"cancel"` | `403` | `"insufficient_scope"` | — |
| `"forbidden"` | `null` (undecorated route) or other | any | `403` | `"forbidden"` | — |
