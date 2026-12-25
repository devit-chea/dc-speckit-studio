# Data Model: Read-Only Feature Share Mode in Project Focus

**Feature**: `018-focus-feature-share` | **Date**: 2026-12-07

## 1. Persisted Entities (`apps/speckit-rest`)

### `PersistedFeatureShare`

Stored inside `<stateDir>/shares.json` (mode `0600`, inside `0700` `stateDir`, written atomically via temp file + `renameSync`).

| Field | Type | Required | Constraints / Validation |
|---|---|---|---|
| `id` | `string` | Yes | Unique opaque non-secret identifier: `shr_<16hex>` (`/^[a-z0-9_-]{4,64}$/`). Used in management URLs and audit telemetry. |
| `projectId` | `string` | Yes | Registered project ID matching `PROJECT_ID_RE`. |
| `feature` | `string` | Yes | Feature directory slug under `specs/` matching `FEATURE_RE` (no `.`, `..`, or path separators). |
| `label` | `string \| undefined` | No | Optional creator-supplied label; trimmed, `1..100` chars, no ASCII control chars (`[\u0000-\u001f\u007f]`). |
| `tokenHash` | `string` | Yes | Hex-encoded SHA-256 digest (`64` lowercase hex chars) of the raw share token (`fs_<43base64url>`). Used for constant-time verification via `crypto.timingSafeEqual`. |
| `token` | `string \| undefined` | Conditional | Present (`fs_<43base64url>`) **only while the share is `active`** so authenticated owners can copy the share link again from the Share dialog. Wiped (`undefined`) immediately upon revocation and omitted once expired. Never logged or returned on public routes. |
| `createdByKeyId` | `string` | Yes | Non-secret `ApiKeyIdentity.keyId` of the creator. |
| `createdByKeyName` | `string` | Yes | Non-secret `ApiKeyIdentity.name` of the creator. |
| `createdAt` | `string` | Yes | ISO-8601 UTC timestamp (`created_at` lifecycle timestamp). |
| `updatedAt` | `string` | Yes | ISO-8601 UTC timestamp (`updated_at` lifecycle timestamp, updated on revocation). |
| `expiresAt` | `string \| null` | Yes | ISO-8601 UTC timestamp when the link automatically expires, or `null` for no expiration. Must be in the future at creation time (bounded to `1 hour` .. `365 days`). |
| `revokedAt` | `string \| null` | Yes | ISO-8601 UTC timestamp when explicitly revoked by an owner, or `null` if not revoked. |

### `PersistedSharesFile`

```json
{
  "version": 1,
  "shares": [
    {
      "id": "shr_a1b2c3d4e5f60718",
      "projectId": "speckit-studio",
      "feature": "018-focus-feature-share",
      "label": "Design review with PM",
      "tokenHash": "<64-hex-sha256>",
      "token": "fs_<43-base64url-chars>",
      "createdByKeyId": "8f3a1b2c4d5e6f70",
      "createdByKeyName": "default",
      "createdAt": "2026-12-07T13:30:00.000Z",
      "updatedAt": "2026-12-07T13:30:00.000Z",
      "expiresAt": "2026-12-14T13:30:00.000Z",
      "revokedAt": null
    }
  ]
}
```

### Bounded Storage & Limits

- **Maximum active shares per `(projectId, feature)`**: `50` (creation returns `409 share_limit_exceeded` if already at 50 active links, prompting the owner to revoke unused links).
- **Maximum total retained records per `(projectId, feature)`**: `200` (oldest revoked/expired records beyond 200 are pruned on write so `shares.json` stays bounded).
- **Maximum readable document size**: Reuses `MAX_FILE_BYTES` (`1 MiB` = `1_048_576` bytes) from `sdd-parsers.ts`.

---

## 2. Derived Lifecycle State & Transitions

```text
                create()
                   │
                   ▼
             ┌──────────┐
             │  active  │ ──(now >= expiresAt)──► ┌─────────┐
             └──────────┘                         │ expired │ (terminal)
                   │                              └─────────┘
         revoke(confirm=true)
                   │
                   ▼
             ┌──────────┐
             │ revoked  │ (terminal; token wiped)
             └──────────┘
```

Status derivation (`deriveShareStatus(record, now)`):
1. If `record.revokedAt !== null` → `"revoked"`
2. Else if `record.expiresAt !== null && Date.parse(record.expiresAt) <= nowMs` → `"expired"`
3. Else → `"active"`

**Invariants**:
- Both `expired` and `revoked` are **terminal** states; a share link is never reactivated (US3 Scenario 3). Owners create a new share link with a fresh CSPRNG hash instead.
- Revoking an already-revoked link with `confirm=true` is idempotent and returns `200` with the existing revoked record metadata (without mutating `revokedAt`) so retries after a network drop are safe.
- Only shares in `active` status authorize `/v1/shared/*` reads; `expired` and `revoked` shares are denied with the uniform `404 share_unavailable` error.

---

## 3. API Projection Entities (Client & Web Contracts)

### `FeatureShareInfo` (Owner-facing projection)

Returned by authenticated management endpoints (`GET`/`POST`/`DELETE /v1/projects/:projectId/sdd/features/:feature/shares`).

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | `shr_<16hex>` |
| `projectId` | `string` | Target project ID |
| `feature` | `string` | Target feature slug |
| `label` | `string \| null` | Optional human label |
| `status` | `"active" \| "expired" \| "revoked"` | Derived lifecycle status |
| `token` | `string \| null` | Present **only** when `status === "active"`; `null` when `expired` or `revoked` |
| `createdBy` | `{ keyId: string; name: string }` | Creator API key identity |
| `createdAt` | `string` | ISO-8601 UTC |
| `updatedAt` | `string` | ISO-8601 UTC |
| `expiresAt` | `string \| null` | ISO-8601 UTC or `null` |
| `revokedAt` | `string \| null` | ISO-8601 UTC or `null` |

### `SharedFeatureContext` (Recipient-facing read-only projection)

Returned by public `GET /v1/shared/feature` (validated via `X-Share-Token`). Strictly omits host filesystem paths, other features, `constitution.md`, `extensions.yml`, bugs, ideas, and workspace metadata.

| Field | Type | Notes |
|---|---|---|
| `projectName` | `string` | Display identifier (`projectId`) — never a host directory path |
| `feature` | `string` | Shared feature slug (e.g. `018-focus-feature-share`) |
| `label` | `string \| null` | Optional share label if set by owner |
| `expiresAt` | `string \| null` | Optional expiration timestamp so recipient knows if access is time-limited |
| `files` | `string[]` | Sorted relative paths inside `specs/<feature>/` (e.g., `["contracts/rest-api.md", "plan.md", "spec.md", "tasks.md"]`) |
| `defaultFile` | `string \| null` | `"spec.md"` if present in `files`, otherwise `files[0] ?? null` |
| `tasks` | `TasksSummary \| null` | Parsed checklist summary (`{ total, completed, remaining, items: TaskItem[] }`) from `tasks.md`, or `null` if absent |

### `SharedFeatureDocument` (Recipient-facing file payload)

Returned by public `GET /v1/shared/feature/files/*` (validated via `X-Share-Token`).

| Field | Type | Notes |
|---|---|---|
| `feature` | `string` | Shared feature slug |
| `path` | `string` | Validated relative path inside `specs/<feature>/` |
| `content` | `string` | Live UTF-8 file contents (bounded by `MAX_FILE_BYTES`) |

---

## 4. Audit Telemetry Extension (`TelemetryMetadata`)

Additive optional fields added to `apps/speckit-rest/src/modules/telemetry/telemetry.types.ts` and written by `TelemetryMiddleware`:

| Field | Type | Populated On |
|---|---|---|
| `feature` | `string \| undefined` | `share.create`, `share.list`, `share.revoke`, `share.read`, `share.read_file` |
| `shareId` | `string \| undefined` | `share.create`, `share.revoke`, `share.read`, `share.read_file`, `share.denied` (when a known expired/revoked record matched; omitted when unknown/malformed) |

**Strict Redaction Rule**: Raw `token` / `X-Share-Token` values MUST NEVER be written into `TelemetryMetadata`, `TelemetryEntry`, Fastify logs, or error response bodies.
