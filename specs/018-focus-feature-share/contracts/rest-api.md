# Contract: REST API & Typed Client SDK

**Feature**: `018-focus-feature-share` | **Date**: 2026-12-07

All endpoints follow Spec Kit Studio's standard response envelope:
- Success: `{ ok: true, ... }`
- Error: `{ ok: false, error: { code, message, details? } }`

---

## 1. Owner Share Management Endpoints (API-Key Authenticated)

Base path: `/v1/projects/:projectId/sdd/features/:feature/shares`
Security: Standard `Authorization: Bearer <api-key>` + `OriginPerimeterMiddleware` + `ApiKeyRateLimitGuard`.

### 1.1 List Feature Share Links

- **Method & Path**: `GET /v1/projects/:projectId/sdd/features/:feature/shares`
- **Read-Only Behavior**: Allowed under `SPECKIT_REST_READONLY=1`.
- **Validation**:
  - `projectId` MUST resolve to a registered, initialized Spec Kit project.
  - `feature` MUST match `FEATURE_RE` and exist under `<projectDir>/specs/<feature>/`.
- **Telemetry**: `action: "share.list"`, `project: projectId`, `feature`.
- **Response `200 OK`**:
  ```json
  {
    "ok": true,
    "project": "speckit-studio",
    "feature": "018-focus-feature-share",
    "shares": [
      {
        "id": "shr_a1b2c3d4e5f60718",
        "projectId": "speckit-studio",
        "feature": "018-focus-feature-share",
        "label": "Stakeholder review",
        "status": "active",
        "token": "fs_...",
        "createdBy": { "keyId": "8f3a1b2c4d5e6f70", "name": "default" },
        "createdAt": "2026-12-07T13:30:00.000Z",
        "updatedAt": "2026-12-07T13:30:00.000Z",
        "expiresAt": "2026-12-14T13:30:00.000Z",
        "revokedAt": null
      }
    ]
  }
  ```
  - Ordered newest first (`createdAt` descending).
  - `token` is `null` for `expired` and `revoked` entries.

### 1.2 Create Feature Share Link

- **Method & Path**: `POST /v1/projects/:projectId/sdd/features/:feature/shares`
- **Decorators**: `@Mutating()` (blocked with `403 read_only_mode` when `SPECKIT_REST_READONLY=1`).
- **Request Body** (strict Zod schema, unknown keys rejected):
  ```json
  {
    "label": "Design review",
    "expiresInHours": 168
  }
  ```
  - `label`: optional `string`, trimmed, `1..100` chars, no ASCII control characters (empty string rejected or omitted).
  - `expiresInHours`: optional integer `1..8760` (1 hour to 365 days), or `null`/omitted for no expiration.
- **Validation**:
  - `projectId` MUST resolve to a registered, initialized project.
  - `feature` MUST exist under `specs/<feature>/`.
  - Active share count for `(projectId, feature)` MUST be `< 50` (otherwise `409 share_limit_exceeded`).
- **Telemetry**: `action: "share.create"`, `project: projectId`, `feature`, `shareId: share.id`.
- **Response `201 Created`**:
  ```json
  {
    "ok": true,
    "share": {
      "id": "shr_a1b2c3d4e5f60718",
      "projectId": "speckit-studio",
      "feature": "018-focus-feature-share",
      "label": "Design review",
      "status": "active",
      "token": "fs_...",
      "createdBy": { "keyId": "8f3a1b2c4d5e6f70", "name": "default" },
      "createdAt": "2026-12-07T13:30:00.000Z",
      "updatedAt": "2026-12-07T13:30:00.000Z",
      "expiresAt": "2026-12-14T13:30:00.000Z",
      "revokedAt": null
    }
  }
  ```
- **Error Responses**: `400 bad_request`, `401 unauthorized`, `403 read_only_mode`, `404 not_found`, `409 not_a_project | share_limit_exceeded`.

### 1.3 Revoke Feature Share Link

- **Method & Path**: `DELETE /v1/projects/:projectId/sdd/features/:feature/shares/:shareId?confirm=true`
- **Decorators**: `@Mutating()` (blocked with `403 read_only_mode` when `SPECKIT_REST_READONLY=1`).
- **Confirmation Gate** (Constitution Principle IV & FR-012):
  - Query parameter `confirm=true` MUST be present; otherwise returns `400 confirmation_required` (`"Revoking a share link requires confirm=true"`).
- **Validation**:
  - `shareId` MUST exist and belong to `(projectId, feature)`; otherwise `404 not_found`.
- **Behavior**:
  - Sets `revokedAt` (if not already revoked), updates `updatedAt`, wipes `token` (`undefined`), persists atomically to `<stateDir>/shares.json`.
  - Takes effect immediately for all subsequent `/v1/shared/*` requests.
- **Telemetry**: `action: "share.revoke"`, `project: projectId`, `feature`, `shareId`.
- **Response `200 OK`**:
  ```json
  {
    "ok": true,
    "share": {
      "id": "shr_a1b2c3d4e5f60718",
      "projectId": "speckit-studio",
      "feature": "018-focus-feature-share",
      "label": "Design review",
      "status": "revoked",
      "token": null,
      "createdBy": { "keyId": "8f3a1b2c4d5e6f70", "name": "default" },
      "createdAt": "2026-12-07T13:30:00.000Z",
      "updatedAt": "2026-12-07T13:45:00.000Z",
      "expiresAt": "2026-12-14T13:30:00.000Z",
      "revokedAt": "2026-12-07T13:45:00.000Z"
    }
  }
  ```

---

## 2. Public Read-Only Share Endpoints (Capability Token Header)

Base path: `/v1/shared`
Security:
- Decorated with `@Public()` (no Studio API key required).
- Enforces `OriginPerimeterMiddleware` (`403 bad_origin` on disallowed cross-origin browser requests).
- Enforces per-IP sliding-window rate limiting via `ThrottlerStorage` (`share-ip:<ip>`, returns `429 rate_limited` + `Retry-After`).
- Requires header `X-Share-Token: <token>` (never in URL path or query string).
- Validates `X-Share-Token` via constant-time SHA-256 comparison (`crypto.timingSafeEqual`) across all stored share hashes.
- **Read-Only Allowed**: Always enabled even when `SPECKIT_REST_READONLY=1`.
- **Uniform Denial Rule (FR-014 / SC-005)**:
  If `X-Share-Token` is missing, malformed, unknown, expired, or revoked—OR if the target project is no longer registered/initialized, OR if the target feature directory no longer exists—respond uniformly with:
  - **Status**: `404 Not Found`
  - **Body**:
    ```json
    {
      "ok": false,
      "error": {
        "code": "share_unavailable",
        "message": "This shared view is unavailable or has expired"
      }
    }
    ```
  - **Telemetry**: `action: "share.denied"` (plus `shareId`, `project`, `feature` only if an existing expired/revoked/orphaned record matched; never logs the raw header value).

### 2.1 Get Shared Feature Context

- **Method & Path**: `GET /v1/shared/feature`
- **Headers**: `X-Share-Token: fs_<43base64url>`
- **Telemetry**: `action: "share.read"`, `project`, `feature`, `shareId`.
- **Response `200 OK`**:
  ```json
  {
    "ok": true,
    "shared": {
      "projectName": "speckit-studio",
      "feature": "018-focus-feature-share",
      "label": "Design review",
      "expiresAt": "2026-12-14T13:30:00.000Z",
      "files": [
        "checklists/requirements.md",
        "contracts/rest-api.md",
        "data-model.md",
        "plan.md",
        "spec.md",
        "tasks.md"
      ],
      "defaultFile": "spec.md",
      "tasks": {
        "total": 10,
        "completed": 4,
        "remaining": 6,
        "items": [
          { "line": 5, "id": "T001", "done": true, "text": "Define share schemas" }
        ]
      }
    }
  }
  ```

### 2.2 Read a File Inside the Shared Feature

- **Method & Path**: `GET /v1/shared/feature/files/*path`
- **Headers**: `X-Share-Token: fs_<43base64url>`
- **Path Validation (FR-016)**:
  - Rejects empty path, NUL bytes, leading slashes resolving outside feature root, `.` / `..` segments, hidden dot-segments (`.git`, `.env`, `.specify`), and symlinks resolving outside `<projectDir>/specs/<feature>/` with `400 bad_request` (without echoing host paths).
  - Enforces `MAX_FILE_BYTES` (`413 file_too_large`).
  - If the share is valid and the path is clean but does not exist as a regular file inside `specs/<feature>/`, returns `404 not_found` (`"Document not found in shared feature"`).
- **Telemetry**: `action: "share.read_file"`, `project`, `feature`, `shareId`.
- **Response `200 OK`**:
  ```json
  {
    "ok": true,
    "feature": "018-focus-feature-share",
    "path": "plan.md",
    "content": "# Implementation Plan: ..."
  }
  ```

---

## 3. OpenAPI & Typed Client SDK Updates (`packages/client`)

### OpenAPI (`apps/speckit-rest/src/modules/meta/openapi-paths.ts` + `openapi.ts`)

- Register `shareTokenAuth` security scheme (`type: "apiKey"`, `in: "header"`, `name: "X-Share-Token"`).
- Document all 5 routes above with accurate request/response schemas and security requirements.

### Typed Client (`packages/client`)

- `packages/client/src/types.ts`:
  - `ShareStatus = "active" | "expired" | "revoked"`
  - `FeatureShareInfo`
  - `CreateFeatureShareInput = { label?: string; expiresInHours?: number | null }`
  - `ListFeatureSharesResponse`
  - `CreateFeatureShareResponse`
  - `RevokeFeatureShareResponse`
  - `SharedFeatureContext`
  - `SharedFeatureDocument`
- `packages/client/src/browser.ts`:
  - On `BrowserSpecKitRestClient`:
    - `listFeatureShares(projectId: string, feature: string): Promise<ListFeatureSharesResponse>`
    - `createFeatureShare(projectId: string, feature: string, body?: CreateFeatureShareInput): Promise<CreateFeatureShareResponse>`
    - `revokeFeatureShare(projectId: string, feature: string, shareId: string, opts: { confirm: true }): Promise<RevokeFeatureShareResponse>`
  - New `BrowserShareClient` class:
    - Constructor: `new BrowserShareClient({ baseUrl?: string; shareToken: string; fetch?: typeof fetch })`
    - Methods:
      - `getSharedFeature(): Promise<{ ok: true; shared: SharedFeatureContext }>`
      - `readSharedFeatureFile(filePath: string): Promise<{ ok: true } & SharedFeatureDocument>`
    - Sends `X-Share-Token: <shareToken>` and `Accept: application/json` ONLY (no `Authorization` header).
    - Reuses `SpecKitRestError` for structured error handling.
