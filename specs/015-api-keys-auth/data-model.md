# Data Model: Simple API-Keys Authentication for Spec Kit REST

**Feature**: `015-api-keys-auth` | **Date**: 2026-12-05

No database schema changes. All credential structures are in-memory immutable records hashed once at startup from environment variables or an owner-only (`0600`) local key file.

## 1. `ApiKeyIdentity` (Authenticated Caller / `AuthenticationTypes["user"]`)

Augmented onto `@nestjs/authentication`'s `AuthenticationTypes` interface so `@CurrentUser()` resolves this exact type across controllers and services. Carries **no** `scope` and **no** `projectId`.

| Field | Type | Required | Constraints / Rules |
| --- | --- | --- | --- |
| `keyId` | `string` | Yes | Opaque non-secret key identifier: 16-hex ID from `sk_<16hex>_<43base64url>` or `ak_<16hex>` derived from `sha256("id:" + rawKey)` |
| `name` | `string` | Yes | Non-empty human-readable key name (`"default"`, `"key-N"`, or configured `name`, max `100` chars, no ASCII control chars) |

## 2. `ApiKeySession` (`AuthenticationResult["session"]`)

Per-request metadata attached alongside `user: ApiKeyIdentity` by `ApiKeyAuthProvider`.

| Field | Type | Required | Constraints / Rules |
| --- | --- | --- | --- |
| `method` | `"api-key"` | Yes | Fixed literal discriminator |
| `keyId` | `string` | Yes | Matches `ApiKeyIdentity.keyId` |

## 3. `ApiKeyRecord` (In-Memory Hashed Startup Credential)

Constructed once during startup from `ApiKeyInput[]`; raw secrets are discarded after hashing and never stored or logged.

| Field | Type | Required | Constraints / Rules |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Opaque unique identifier (`<16hex>` for `sk_*` keys or `ak_<16hex>` for custom keys) |
| `name` | `string` | Yes | Non-empty human-readable label (trimmed, max `100` chars, no ASCII control chars) |
| `hash` | `Buffer` | Yes | 32-byte SHA-256 digest of the raw API key; verified exclusively via `crypto.timingSafeEqual` |

## 4. `ApiKeyInput` & `ApiKeyOptions` (Configured Key Sources — `API_KEY_OPTIONS` DI Token)

Provided via `API_KEY_OPTIONS` DI token in `AppModule.forRoot(...)` (replacing `AUTH_OPTIONS`).

| Entity / Field | Type | Required | Source / Validation |
| --- | --- | --- | --- |
| `ApiKeyInput.name` | `string` | Yes | Non-empty label (`"default"` for `SPECKIT_REST_API_KEY` / plain key file, `"key-1"`..`"key-N"` for unnamed `SPECKIT_REST_API_KEYS` entries, or explicit `name` from `name:key` / JSON file) |
| `ApiKeyInput.key` | `string` | Yes | Raw API key (`>= 16` chars, trimmed, no whitespace); hashed immediately at provider initialization |
| `ApiKeyOptions.keys` | `ApiKeyInput[]` | Yes | Non-empty array (`length >= 1`) resolved from `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, or `SPECKIT_REST_API_KEY_FILE` (auto-created with mode `0600` inside `0700` dir as `sk_<16hex>_<43base64url>` when no env keys exist) |

## 5. `BearerHeaderParseResult` (Credential Extraction Value)

Returned by pure helper `parseBearerHeader(header: string | undefined)` (unchanged from `014`):

| Input | Result | Provider Action |
| --- | --- | --- |
| Missing / blank header | `{ kind: "absent" }` | Provider returns `null` (guard fails `401` + `WWW-Authenticate` unless `@Public()`) |
| Non-Bearer scheme (e.g., `Basic ...`) | `{ kind: "other-scheme" }` | Provider returns `null` (guard fails `401` + `WWW-Authenticate`) |
| `Bearer` with empty/whitespace/multi-segment value | `{ kind: "malformed" }` | Provider throws `AuthenticationError` (`401` + `WWW-Authenticate`) |
| `Bearer <api-key>` (case-insensitive scheme, trimmed) | `{ kind: "token", token: string }` | Provider hashes and verifies against all `ApiKeyRecord.hash` entries in constant time; throws `AuthenticationError` on miss |

## 6. `TelemetryEntry` (Updated Request Log Schema)

Append-only JSONL entry written once per HTTP request on response `finish` (no `scope` field, zero raw secrets):

| Field | Type | Required | Constraints / Rules |
| --- | --- | --- | --- |
| `ts` | `string` | Yes | ISO-8601 UTC timestamp |
| `keyId` | `string` | Yes | Authenticated `ApiKeyIdentity.keyId` or `"anonymous"` |
| `keyName` | `string` | Yes | Authenticated `ApiKeyIdentity.name` or `"anonymous"` |
| `method` | `string` | Yes | Uppercase HTTP verb |
| `url` | `string` | Yes | Request pathname (query string stripped) |
| `status` | `number` | Yes | Final HTTP status code |
| `durationMs` | `number` | Yes | Elapsed wall-clock duration in ms |
