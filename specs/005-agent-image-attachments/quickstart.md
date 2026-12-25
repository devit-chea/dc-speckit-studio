# Quickstart Validation Guide: Agent Chat Image Attachments & Vision Capability Gating

**Feature**: `005-agent-image-attachments` | **Date**: 2026-12-01

Use this guide to validate the feature end-to-end against automated deterministic suites and live Studio sessions. See [data-model.md](./data-model.md) for limits/entities and [contracts/gateway-images-api.md](./contracts/gateway-images-api.md) for exact HTTP/SSE shapes.

---

## Prerequisites

- Node.js `>= 22` and `pnpm`
- Workspace dependencies installed (`pnpm install`)
- Built workspace packages (`pnpm build`)
- *(For live manual check §3)* At least one installed ACP harness (e.g., `claude-agent-acp`, `opencode`, or `agy`) and a registered Spec Kit project

---

## 1. Automated Verification Ladder (Deterministic, Offline)

Run the full workspace verification ladder from the repository root:

```bash
pnpm --filter speckit-acp test
pnpm --filter @speckit-rest/web test
pnpm typecheck
pnpm build
pnpm test
```

### What must pass

1. **Gateway image validation & protocol tests** (`apps/speckit-acp/test/images.test.ts` and `apps/speckit-acp/test/gateway.test.ts`):
   - Shared validation table (contract §D cases V1–V16): PNG/JPEG/GIF/WebP accepted; SVG, PDF, magic-byte mismatches, > 10 MiB, > 5 images, > 20 MiB combined rejected with `400 invalid_image`.
   - Vision-capable fake agent accepts text + images and image-only prompts (`202`), receives ACP `ImageContent` blocks intact, derives a fallback title for image-only first turn, and emits `turn_started` with `images` over SSE.
   - Non-vision fake agent (`promptCapabilities.image: false`) reports `promptCapabilities: { image: false }` in `SessionSummary` and `session_config`, and rejects image prompts with `409 image_not_supported`.
   - Per-session memory budget evicts oldest `turn_started` image payloads (`evicted: true`) when exceeded while preserving the newest turn.
   - `session/load` replay forwards `user_message_chunk` image blocks.
   - Route body limit allows up to 32 MiB on `/prompt` while keeping 256 KiB on other routes; read-only tokens receive `403`.
   - Zero raw image base64 written to SQLite registry rows or gateway logs.
2. **Web pure logic tests** (`apps/speckit-web/src/acp/image-attachments.test.ts`, `vision-capability.test.ts`, `transcript.test.ts`):
   - Shared validation table (contract §D) + mixed valid/invalid batch reporting + pasted image naming.
   - `resolveSessionVision` gating for agent unsupported, model `_meta` unsupported, model `_meta` supported, and absent model `_meta` fallback.
   - Transcript reducer handles `turn_started.images`, evicted image placeholders, and replayed `user_message_chunk` image blocks.

---

## 2. Astryx Design-System & Accessibility Check

After building the web app, run Astryx's build check:

```bash
cd apps/speckit-web && pnpm exec astryx doctor --built dist
```

Expected: exits `0` with no errors (no raw `<div>`/`<span>`, no hardcoded colors/spacing, valid Astryx component usage).

---

## 3. Live Studio End-to-End Smoke Test

Start Studio locally:

```bash
pnpm dev
```

Open `http://127.0.0.1:5173` in a browser and open a registered project:

1. **Attach & send (Full Agent workspace)**:
   - Select a vision-capable agent (e.g., Claude Code, opencode, or Antigravity) and wait for `Ready`.
   - Attach a PNG via the **Attach images** button, paste a screenshot from clipboard, and drag-and-drop a JPEG onto the composer.
   - Verify all three appear as thumbnails in the composer drawer with filename and file size.
2. **Remove before sending**:
   - Remove one staged image via its remove button (and test keyboard Tab + Enter/Space on another). Verify draft text and remaining image(s) stay intact.
   - Submit the prompt (also test an image-only prompt with empty text).
   - Verify the sent message renders thumbnails in the conversation and the agent's reply describes the image.
3. **Full-size preview & live reload**:
   - Click a sent image thumbnail to open the fullscreen `Lightbox`; press `Escape` to close.
   - Reload the browser tab while the session is live; verify sent images still appear on the user message.
4. **Compact Focus Assistant parity**:
   - Open the project's Focus workspace → **Agent** rail tab; confirm attaching, removing, sending, and inspecting images work identically in compact layout.
5. **Vision gating & incompatibility switch**:
   - Stage an image, then switch to an agent (before first message) or a model known not to support vision (or test with a custom non-vision agent entry in `SPECKIT_ACP_AGENTS_FILE`).
   - Verify the staged image is preserved, an incompatibility warning is shown above the composer, Send is disabled, and removing the image re-enables text sending.
6. **Invalid file feedback**:
   - Drop a `.pdf` or `.svg` alongside a valid `.png`; verify the `.png` stages and an inline error explains why the unsupported file was skipped.
