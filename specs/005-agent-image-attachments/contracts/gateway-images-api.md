# Contract: Gateway Image Prompts & Vision Capabilities

**Feature**: `005-agent-image-attachments` | **Date**: 2026-12-01

All changes to `apps/speckit-acp` are **strictly additive**. Existing `{ text }` prompt callers, SSE consumers, and registry rows remain fully backward compatible.

All HTTP routes require `Authorization: Bearer <speckit-rest token>`, loopback `Host`, and allow-listed `Origin`. All error responses use `{ "error": { "code": string, "message": string, "details"?: object } }`.

---

## A. `POST /v1/acp/sessions/:id/prompt` (Extended)

- **Scope**: Write token on a writable `speckit-rest` server, plus visibility of the session's project.
- **Route body limit**: `32 * 1024 * 1024` bytes (32 MiB). All other routes retain the `256 KiB` global limit.

### Request Body (`application/json`)

```json
{
  "text": "Explain what is broken in this layout.",
  "images": [
    {
      "mimeType": "image/png",
      "data": "iVBORw0KGgoAAAANSUhEUgAA...",
      "name": "layout-bug.png"
    }
  ]
}
```

| Field | Type | Required | Rules |
|---|---|---|---|
| `text` | `string` | Optional if `images` is non-empty | When present, `0..config.maxPromptChars` characters. At least one of `text.trim().length > 0` (or non-empty `text` when `images` is absent) or `images.length > 0` MUST hold. |
| `images` | `PromptImageInput[]` | Optional if `text` is non-empty | Array of `0..5` items. Each item MUST have valid `mimeType` ∈ `{image/png, image/jpeg, image/gif, image/webp}`, valid raw base64 `data` whose decoded bytes are `1..10 MiB` and match the magic bytes of `mimeType`, and optional single-line `name` (≤ 120 chars, no control characters). Combined decoded bytes across all items MUST be `<= 20 MiB`. |

### Responses

| Status | `error.code` | When | Example `details` |
|---|---|---|---|
| `202` | — | Accepted (`{ "accepted": true }`). Turn streams over SSE. | — |
| `400` | `invalid_input` | Session id is not a UUID, both `text` and `images` are empty/missing, `text` exceeds `maxPromptChars`, or `images` is not an array. | — |
| `400` | `invalid_image` | An image fails MIME allowlist, base64 syntax, magic-byte check, filename check, count (> 5), per-image size (> 10 MiB), or total size (> 20 MiB). | `{ "index": 0, "reason": "magic_mismatch" \| "unsupported_mime" \| "too_large" \| "too_many" \| "total_too_large" \| "invalid_base64" \| "invalid_name" }` |
| `401` | `unauthorized` | Missing or invalid bearer token. | — |
| `403` | `forbidden` | Read-only token or read-only `speckit-rest`. | — |
| `404` | `session_not_found` | Unknown session or project not visible to caller. | — |
| `409` | `session_ended` | Session is not currently running (must reopen first). | — |
| `409` | `session_not_ready` | Live run is still starting or closed/failed. | — |
| `409` | `turn_in_progress` | Another turn is currently executing on this session. | — |
| `409` | `image_not_supported` | `images.length > 0` and the live session's agent did not declare `promptCapabilities.image === true`. | `{ "agentId": "my-agent" }` |
| `413` | `bad_request` | Raw HTTP request body exceeds 32 MiB. | — |

### ACP Forwarding Contract

When accepted, the gateway sends ACP `session/prompt` with `prompt: ContentBlock[]`:
- For each validated image (preserving user order): `{ type: "image", data, mimeType }`
- If `text.length > 0`: `{ type: "text", text }`

---

## B. `SessionSummary` (Additive Field)

Returned by `POST /v1/acp/sessions`, `GET /v1/acp/sessions`, `GET /v1/acp/sessions/:id`, `POST /v1/acp/sessions/:id/reopen`, `PATCH /v1/acp/sessions/:id`, `POST /v1/acp/sessions/:id/close`.

```ts
promptCapabilities?: {
  image: boolean;
};
```

- Present on live runs once initialized (`false` if the agent did not declare `promptCapabilities.image: true`).
- Omitted on non-live history rows from SQLite (older clients and history queries remain unaffected).

---

## C. SSE Event Additions (`GET /v1/acp/sessions/:id/events`)

### 1. `session_config` (Additive Field)

```json
{
  "type": "session_config",
  "modes": { "...": "..." },
  "configOptions": [ "..." ],
  "promptCapabilities": { "image": true },
  "seq": 2,
  "at": "2026-12-01T13:00:00.000Z"
}
```

- `configOptions` entries retain `_meta` verbatim from the agent so the browser can inspect per-model vision metadata when provided.

### 2. `turn_started` (Additive Field)

```json
{
  "type": "turn_started",
  "text": "Explain what is broken in this layout.",
  "images": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "mimeType": "image/png",
      "byteSize": 48210,
      "name": "layout-bug.png",
      "data": "iVBORw0KGgoAAAANSUhEUgAA..."
    }
  ],
  "seq": 5,
  "at": "2026-12-01T13:00:05.000Z"
}
```

- `images` is omitted when the turn has no images (existing text-only turns are unchanged on the wire).
- When an earlier turn's image payload is evicted to stay within `MAX_SESSION_IMAGE_BYTES` (40 MiB per live session), subsequent SSE replays emit that image without `data` and with `"evicted": true`:

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "mimeType": "image/png",
  "byteSize": 48210,
  "name": "layout-bug.png",
  "evicted": true
}
```

### 3. `update` (`user_message_chunk` Replay)

During `session/load`, agents may emit:

```json
{
  "type": "update",
  "update": {
    "sessionUpdate": "user_message_chunk",
    "content": {
      "type": "image",
      "mimeType": "image/png",
      "data": "iVBORw0KGgoAAAANSUhEUgAA..."
    }
  },
  "seq": 3,
  "at": "2026-12-01T13:00:01.000Z"
}
```

The gateway passes `session/update` through unchanged; the web transcript reducer validates `mimeType` against the allowlist before rendering it as a `TranscriptImage` on the user message.

---

## D. Shared Validation Case Table

Both `apps/speckit-acp/test/images.test.ts` and `apps/speckit-web/src/acp/image-attachments.test.ts` MUST test these identical boundary cases:

| Case | Input | Expected Outcome | Reason / Code |
|---|---|---|---|
| V1 | Valid 1x1 PNG (`image/png`) | Accept | — |
| V2 | Valid minimal JPEG (`FF D8 FF ...`, `image/jpeg`) | Accept | — |
| V3 | Valid minimal GIF89a (`image/gif`) | Accept | — |
| V4 | Valid minimal WebP (`RIFF....WEBP`, `image/webp`) | Accept | — |
| V5 | SVG payload (`image/svg+xml`) | Reject | `unsupported_mime` |
| V6 | PDF payload (`application/pdf`) | Reject | `unsupported_mime` |
| V7 | Plain text bytes claiming `image/png` | Reject | `magic_mismatch` |
| V8 | Valid JPEG bytes claiming `image/png` | Reject | `magic_mismatch` |
| V9 | Empty base64 / 0-byte file | Reject | `invalid_base64` / `empty` |
| V10 | Non-base64 characters (e.g. `data:image/png;base64,...` prefix or `!!!`) | Reject (gateway) | `invalid_base64` |
| V11 | Single image exactly 10 MiB (`10 * 1024 * 1024` bytes) | Accept | — |
| V12 | Single image 10 MiB + 1 byte | Reject | `too_large` |
| V13 | 5 valid images totaling ≤ 20 MiB | Accept | — |
| V14 | 6 valid images | Reject | `too_many` |
| V15 | 3 images of 7 MiB each (21 MiB total) | Reject | `total_too_large` |
| V16 | Image `name` with newline (`"a\nb.png"`) or > 120 chars | Reject (gateway) / sanitize (browser) | `invalid_name` |

---

## E. Privacy & Logging Invariants

- Gateway structured logs (`app.log` / `errorLog`) MUST NEVER include `images[].data` or base64 strings. Log entries may record only `{ sessionId, imageCount, totalBytes, code }`.
- SQLite `sessions.db` MUST NOT store any image payloads or base64 strings; only metadata (`title`, `turnCount`, `lastActivityAt`, etc.) is persisted.
