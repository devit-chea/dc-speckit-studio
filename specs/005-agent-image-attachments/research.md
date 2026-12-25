# Research: Agent Chat Image Attachments & Vision Capability Gating

**Feature**: `005-agent-image-attachments` | **Date**: 2026-12-01

All protocol findings were verified against the pinned SDK in the repo, `@agentclientprotocol/sdk@2.12.0` (`node_modules/.pnpm/@agentclientprotocol+sdk@2.12.0_zod@4.6.7/.../dist/v1/schema/types.gen.d.ts`), and all UI components were verified via `pnpm exec astryx` against `@astryxdesign/core@0.7.17`. **No new third-party dependencies are required.**

---

## R1. ACP Image Prompt Capability & Content Wire Format

- **Decision**:
  - Read `init.agentCapabilities?.promptCapabilities?.image === true` during ACP `initialize` in `apps/speckit-acp/src/session.ts`. Treat omitted, `null`, `false`, or non-boolean values as `false` (fail-closed).
  - Forward validated prompt images to ACP `session/prompt` as standard `ImageContent` blocks (`{ type: "image", data: "<raw base64>", mimeType: "image/png" | "image/jpeg" | "image/gif" | "image/webp" }`) alongside `{ type: "text", text }` (omitting the text block when `text` is empty so image-only turns send only image blocks).
  - Extend `apps/speckit-web/src/acp/transcript.ts` to handle `{ type: "image", data, mimeType }` inside `user_message_chunk` updates replayed by agents during `session/load`.
- **Rationale**:
  - `PromptCapabilities.image` and `ImageContent` are part of the stable ACP v1 schema already shipped in `@agentclientprotocol/sdk@2.12.0`.
  - Using inline base64 `ImageContent` (rather than `resource_link` / local file URIs) works identically for both unsandboxed sessions and Docker Sandbox microVM sessions without exposing host filesystem paths.
- **Alternatives considered**:
  - *Writing images to a temp folder in the project workspace and passing file paths*: rejected. Pollutes git working trees, breaks Docker Sandbox `clone` mode isolation, and requires cleanup on crash.
  - *Hardcoding a list of vision-capable agent IDs*: rejected. Fails for custom agents configured via `SPECKIT_ACP_AGENTS_FILE` and drifts when harnesses add or remove vision support.

---

## R2. Per-Model Vision Metadata Resolution

- **Decision**:
  - Forward `SessionConfigSelectOption._meta` untouched in `session_config` events (already preserved by ACP pass-through) and expose optional `_meta?: Record<string, unknown> | null` on `ConfigChoice` in `apps/speckit-web/src/acp/types.ts`.
  - Implement a pure resolver (`resolveSessionVision` in `apps/speckit-web/src/acp/vision-capability.ts`) that evaluates:
    1. **Agent capability** (`promptCapabilities.image`): if `false`, vision is **disabled** (`"This agent does not support image attachments."`).
    2. **Active model metadata** (from the `category === "model"` config option's currently selected `ConfigChoice._meta`):
       - Inspects conservative, explicit metadata conventions when present:
         - `_meta.vision` (boolean)
         - `_meta.supportsVision` (boolean)
         - `_meta.capabilities.image` or `_meta.capabilities.vision` (boolean)
         - `_meta.modalities.input` or `_meta.inputModalities` (string array: `"supported"` if includes `"image"`, `"unsupported"` if non-empty array without `"image"`)
       - If explicitly `"unsupported"`, vision is **disabled** (`"The selected model (<name>) does not support vision."`).
       - If `"supported"` or `"unknown"` (agent declared `promptCapabilities.image: true` and no per-model metadata is present), vision is **enabled**.
    3. If an agent/model with `"unknown"` per-model metadata rejects an image at submission time, the error surfaces clearly without losing the user's draft text or staged images on HTTP rejection.
- **Rationale**:
  - Verified in `@agentclientprotocol/sdk@2.12.0` (`SessionConfigSelectOption`): ACP v1 defines `{ value, name, description?, _meta? }` and does not yet standardize a top-level `supportsVision` field on model options. Checking `_meta` honors harnesses that publish per-model vision metadata today while avoiding a brittle hardcoded model allowlist that would constantly go stale across 100+ opencode/Anthropic/Google models.
  - During implementation, a quick inspection task will log what built-in harnesses (`claude-agent-acp`, `opencode`, `agy`) emit in `promptCapabilities` and model `_meta` (if installed locally) so any additional metadata key can be mapped cleanly.
- **Alternatives considered**:
  - *Hardcoded regex/allowlist of model IDs*: rejected. High maintenance burden, false negatives for newly released vision models, and breaks custom/local models.
  - *Blocking images whenever per-model metadata is absent*: rejected. Would break vision completely on harnesses that declare `promptCapabilities.image: true` without per-model `_meta`.

---

## R3. Prompt HTTP Transport & Route-Scoped Body Limit

- **Decision**:
  - Extend `POST /v1/acp/sessions/:id/prompt` additively with JSON body `{ text?: string; images?: PromptImageInput[] }`, requiring at least one non-empty `text` or at least one image in `images`.
  - Keep Fastify's app-wide `bodyLimit` at `256 * 1024` (256 KiB) for all routes, and configure a route-level `bodyLimit: 32 * 1024 * 1024` (32 MiB) **only** on `POST /v1/acp/sessions/:id/prompt`.
  - Vite dev/preview proxy (`apps/speckit-web/vite.config.ts`) streams request bodies directly without a lower body cap; no proxy change is needed.
- **Rationale**:
  - 20 MiB of decoded images expands to ~26.7 MiB in base64, plus up to 100 KB of prompt text and JSON framing (~27 MiB max), fitting comfortably under 32 MiB while rejecting abusive payloads at the HTTP parser layer with `413`.
  - Additive JSON keeps full backward compatibility with existing `{ text }` callers (Constitution Principle I) and avoids adding `@fastify/multipart` (Constitution Principle V).
  - ACP itself transports `ImageContent.data` as base64 strings over JSON-RPC, so JSON avoids multipart parsing + re-encoding overhead.
- **Alternatives considered**:
  - *`multipart/form-data` upload*: rejected. Requires adding `@fastify/multipart`, complicates `AcpGatewayClient`, breaks single-payload JSON symmetry with existing routes, and still has to base64-encode for ACP.
  - *Raising the global Fastify `bodyLimit`*: rejected. Violates defense-in-depth by enlarging attack surface on unrelated small JSON routes (permissions, questions, rename, mode/config).

---

## R4. Image Validation, Formats & Magic-Byte Sniffing

- **Decision**:
  - Strict format allowlist: `image/png`, `image/jpeg`, `image/gif`, `image/webp`. Explicitly reject `image/svg+xml` and all other MIME types.
  - Strict bounds (enforced identically on browser and gateway):
    - Max images per prompt: **5**
    - Max decoded bytes per image: **10 MiB** (`10 * 1024 * 1024`)
    - Max combined decoded bytes per prompt: **20 MiB** (`20 * 1024 * 1024`)
    - Optional image `name`: trimmed single-line string, max **120 chars**, control characters stripped/rejected.
  - **Magic-byte verification** (both browser pre-check and authoritative gateway check):
    - PNG: `89 50 4E 47 0D 0A 1A 0A`
    - JPEG: `FF D8 FF`
    - GIF: `GIF87a` (`47 49 46 38 37 61`) or `GIF89a` (`47 49 46 38 39 61`)
    - WebP: `RIFF` (`52 49 46 46`) at bytes 0–3 and `WEBP` (`57 45 42 50`) at bytes 8–11
  - Gateway also validates base64 syntax and checks expected decoded length *before* decoding the buffer, preventing oversized decode allocations. Browser additionally verifies image decodability via `createImageBitmap` (with graceful fallback when unavailable in non-DOM test environments) before staging.
  - Both apps keep small pure validation modules (`apps/speckit-acp/src/images.ts` and `apps/speckit-web/src/acp/image-attachments.ts`) verified against the same shared contract test table (matching feature 003's `questions.ts` / `question-form.ts` pattern — Constitution Principle V "write it twice before abstracting").
- **Rationale**:
  - Prevents spoofed extensions/MIME headers (e.g., renamed text or script file masquerading as `.png`) and eliminates SVG script-injection risk.
- **Alternatives considered**:
  - *Trusting browser `File.type` alone*: rejected. Clients can send arbitrary payloads; Constitution Principle II requires authoritative validation at the gateway entry point.
  - *Adding an image processing library (`sharp`, `file-type`)*: rejected. Magic-byte checks for 4 fixed raster formats take ~25 lines of zero-dependency code.

---

## R5. Live Session Event Replay & Memory Budget (No Transcript Hoarding)

- **Decision**:
  - Extend `turn_started` gateway event additively with optional `images?: TurnImage[]`, where each entry carries `{ id, mimeType, byteSize, name?, data?, evicted? }`.
  - Enforce a **per-session live image memory budget** in `AgentSession` (`MAX_SESSION_IMAGE_BYTES = 40 * 1024 * 1024`, i.e., 40 MiB decoded bytes, configurable via `AgentSessionOptions.imageBufferBytes` for tests):
    - When a new turn's images push a session's buffered image total over the budget, evict `data` (and set `evicted: true`) on the oldest buffered `turn_started` image entries first, while always retaining the newly submitted turn's images.
    - Across `SPECKIT_ACP_MAX_SESSIONS = 8`, worst-case live gateway image RAM is strictly bounded.
  - **No SQLite persistence**: Consistent with Constitution §Security, Isolation & Data Integrity ("No transcript hoarding"), `sessions.db` remains metadata-only (no schema migration). Reopened sessions display images if and only if the agent replays `user_message_chunk` image blocks during `session/load`.
  - **No logging of image data**: Structured logs and error details record only counts, MIME types, byte sizes, and session IDs—never raw base64 `data`.
- **Rationale**:
  - Avoids adding a separate image blob HTTP endpoint (which `<img>` tags couldn't call with `Authorization: Bearer` headers anyway without extra `fetch` + `ObjectURL` plumbing).
  - Live refresh, multi-tab real-time sync, and `session/load` replay all converge cleanly onto the same `TranscriptImage` type in `transcript.ts`.
- **Alternatives considered**:
  - *Separate `GET /v1/acp/sessions/:id/images/:imageId` endpoint*: rejected. Adds route/auth/lifecycle complexity because browser `<img>` elements cannot attach bearer tokens directly.
  - *Persisting images in SQLite or temp files*: rejected. Violates Studio's constitution ("No transcript hoarding") and introduces disk cleanup/privacy liability.

---

## R6. Capability Propagation (`SessionSummary` + `session_config`)

- **Decision**:
  - Add `PromptCapabilitiesSummary = { image: boolean }` to `apps/speckit-acp/src/protocol.ts` and `apps/speckit-web/src/acp/types.ts`.
  - Include `promptCapabilities?: PromptCapabilitiesSummary` on `SessionSummary` (populated on live runs after `initialize`, omitted on ended registry history rows—zero DB migration) AND include `promptCapabilities: PromptCapabilitiesSummary` on the `session_config` SSE event.
  - Store `promptCapabilities: PromptCapabilitiesSummary | null` on `Transcript` in `apps/speckit-web/src/acp/transcript.ts`.
- **Rationale**:
  - Including it in `session_config` guarantees the composer receives the live agent's exact vision capability immediately on session start/reopen alongside `modes` and `configOptions` without waiting for a session list refresh.
  - Including it on `SessionSummary` lets REST callers inspect session capabilities directly from `POST /v1/acp/sessions` and `GET /v1/acp/sessions/:id`.

---

## R7. Image-Only First Turn Session Title

- **Decision**:
  - Extend `deriveTitle(text: string, images: readonly { name?: string }[] = [])` in `apps/speckit-acp/src/session.ts`:
    - When `text.trim()` is non-empty: unchanged single-line truncation (max 60 chars).
    - When `text.trim()` is empty and `images.length === 1`: use sanitized `images[0].name` if present, else `"Image attachment"`.
    - When `text.trim()` is empty and `images.length > 1`: use `"<first name> (+N more)"` if the first image has a name, else `"<count> image attachments"` (truncated to 60 chars).
- **Rationale**:
  - Satisfies FR-017 cleanly while respecting single-line, control-char-free, ≤ 60-char title invariants already enforced by the session registry.

---

## R8. Astryx UI Composition & Accessibility

- **Decision**:
  - Reuse `@astryxdesign/core@0.7.17` components exclusively (zero raw `<div>`/`<span>`, zero hardcoded `#hex`/`px`):
    - **Attach button**: `<IconButton icon={<Icon icon={ImagePlus} size="sm" />} label="Attach images" size="sm" variant="ghost" />` in `ChatComposer`'s `headerActions` slot, paired with a visually hidden `<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple />`. Wrapped in `<Tooltip>` showing the disable reason when vision is unsupported.
    - **Staged image drawer**: `ChatComposer`'s `drawer` slot using `<ChatComposerDrawer label="Image attachments">` + `<HStack gap={1.5} wrap="wrap">` containing `<Thumbnail>` per staged image (`src={previewUrl}`, `alt={img.name}`, `label={`${img.name} (${formatBytes(img.byteSize)})`}`, `showRemoveOn="always"`, `onRemove={...}`, `onClick={...}`). Clicking a staged thumbnail opens `<Lightbox hasZoom>` for pre-send inspection.
    - **Paste & drag-and-drop**: Wire `ChatComposerInput`'s built-in `onFiles` callback AND wrap the composer in a token-styled drop surface (`VStack` with drag-over state class in `styles.css` using `--color-accent` / `--radius-*` tokens) so dropping anywhere on the composer works with a clear visual drop cue.
    - **Image-only Send & Enter**: Pass `<ChatSendButton isDisabled={!canSend} onSend={handleSubmit} />` to `ChatComposer.sendButton` when not busy (so sending works when `value` is empty and `stagedImages.length > 0`), and handle `Enter` (without Shift) in `ChatComposerInput.onKeyDown` for image-only drafts.
    - **Warnings & validation errors**: Surface via `ChatComposer`'s `status` prop (`{ type: "warning" | "error", message }`, `statusPosition="top"`), ensuring text + icon feedback (never color alone).
    - **Conversation display & full-size preview**: Render sent images inside `<ChatMessageBubble>` in `ConversationView` using `<HStack gap={1.5} wrap="wrap">` + `<Thumbnail>` (clickable to open `<Lightbox hasZoom>` in gallery mode with prev/next + Escape dismissal) and a clean `<HStack>` + `ImageOff` icon + `<Text type="supporting" color="secondary">` placeholder for `evicted` images.
    - **Draft & URL lifecycle**: Keep `stagedImages` in `useAgentChat` (so both `AgentChatPage` and `FocusAssistant` share identical behavior automatically). Preserve staged images when switching agents before the first message (`replaceUnusedSession`) so FR-005 incompatibility warnings trigger as specified; revoke `URL.createObjectURL` entries on individual remove, send success, session switch, and unmount.
- **Rationale**:
  - Matches Astryx's official `ChatComposerDrawerAttachments` block pattern and satisfies Constitution Principle V (Astryx reuse, design tokens, WCAG AA keyboard & screen-reader accessibility).
