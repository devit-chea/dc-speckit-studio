# Implementation Plan: Agent Chat Image Attachments & Vision Capability Gating

**Branch**: `005-agent-image-attachments` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-agent-image-attachments/spec.md`

## Summary

Spec Kit Studio's Agent chat currently sends text-only prompts and does not check whether an agent or selected model supports vision. This feature adds end-to-end user image attachments—adding, previewing, removing, sending, and inspecting images—gated by agent and model vision capabilities:

- **Gateway (`apps/speckit-acp`)**:
  - Read `agentCapabilities.promptCapabilities.image` during ACP `initialize` (fail-closed) and expose `promptCapabilities: { image: boolean }` on `SessionSummary` and `session_config` SSE events.
  - Extend `POST /v1/acp/sessions/:id/prompt` additively to accept `{ text?, images? }` with a route-scoped 32 MiB `bodyLimit` (all other routes stay at 256 KiB).
  - Authoritatively validate image MIME allowlist (`image/png`, `image/jpeg`, `image/gif`, `image/webp`), base64 syntax, magic-byte signatures, count (≤ 5), per-image size (≤ 10 MiB), combined size (≤ 20 MiB), and session vision capability (`409 image_not_supported`) in a dedicated pure module (`src/images.ts`).
  - Forward validated images to ACP `session/prompt` as `ImageContent` blocks alongside optional `text`, derive a fallback session title for image-only first turns, broadcast `images` in `turn_started`, and enforce a per-session live image memory budget (40 MiB decoded, FIFO eviction to `evicted: true`) with zero disk/SQLite persistence and zero raw image logging.
- **Web (`apps/speckit-web`)**:
  - Resolve vision availability from agent `promptCapabilities` and active model `_meta` capability metadata (`src/acp/vision-capability.ts`), preserving staged images with an incompatibility warning (and blocking send) whenever the user switches to a non-vision agent or model.
  - Validate and stage images client-side (`src/acp/image-attachments.ts`) via file chooser, clipboard paste, and drag-and-drop, revoking local object URLs on remove, send, session switch, and unmount.
  - Compose the UI strictly from `@astryxdesign/core` components (`ChatComposer` `drawer` + `headerActions` + `status` + `ChatSendButton`, `ChatComposerDrawer`, `Thumbnail`, `Lightbox`) so both the full Agent workspace (`AgentChatPage`) and the compact Focus Assistant rail (`FocusAssistant`) share one cohesive implementation.
  - Render sent images (both live `turn_started` and replayed `user_message_chunk` image blocks, plus graceful placeholders for evicted images) in `ConversationView` with fullscreen `Lightbox` inspection.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM), Node.js `>= 22` (`apps/speckit-acp`), React 19 + Vite 6 (`apps/speckit-web`)

**Primary Dependencies**: `@agentclientprotocol/sdk@2.12.0` (pinned; `PromptCapabilities` and `ImageContent` are in the stable v1 entry point, research R1), Fastify 5 (`apps/speckit-acp`), `@astryxdesign/core@0.7.17` (`ChatComposer`, `ChatComposerDrawer`, `ChatComposerInput`, `ChatSendButton`, `Thumbnail`, `Lightbox`, `IconButton`, `Tooltip`, `HStack`, `VStack`, `Text`, research R8). **No new third-party dependencies.**

**Storage**: None new. No SQLite schema changes or migrations; live session images stay in bounded gateway memory (`40 MiB` decoded per live session) and conversation history remains owned by each agent runtime (Constitution §Security: "No transcript hoarding").

**Testing**: Vitest 5 in both `apps/speckit-acp` and `apps/speckit-web`. Gateway uses the in-process fake ACP agent (`test/fixtures/fake-agent.mjs`) + Fastify HTTP/SSE integration tests (`test/gateway.test.ts`) + pure unit tests (`test/images.test.ts`). Web tests pure logic (`image-attachments.test.ts`, `vision-capability.test.ts`, `transcript.test.ts`) and runs `pnpm exec astryx doctor --built dist`.

**Target Platform**: Localhost gateway on loopback (`127.0.0.1:8766`) + modern desktop browser (`http://127.0.0.1:5173` / `4173`)

**Project Type**: pnpm monorepo (local gateway service + React web dashboard)

**Performance Goals**: Staged thumbnail preview appears in `< 1 s` for images up to 10 MiB locally (SC-001); single-action removal (SC-002); zero memory leaks from object URLs or unbounded gateway event buffering.

**Constraints**: Loopback-only with existing bearer token / Host / Origin / per-project authorization; route-scoped 32 MiB body limit on `/prompt` only (256 KiB elsewhere); magic-byte verification (SVG excluded); no raw image bytes in logs or SQLite; full keyboard & screen-reader accessibility (WCAG AA) using Astryx components and design tokens only.

**Scale/Scope**: Up to `SPECKIT_ACP_MAX_SESSIONS = 8` concurrent live sessions; ≤ 5 images per turn; ≤ 10 MiB/image; ≤ 20 MiB/turn; ≤ 40 MiB retained decoded images per live session (≤ 320 MiB worst-case across 8 sessions).

## Constitution Check

*GATE: Evaluated against [Spec Kit Studio Constitution](../../.specify/memory/constitution.md) v1.0.0 before Phase 0 research and re-checked after Phase 1 design.*

| Principle / Gate | Pre-Design | Post-Design | Notes |
|---|---|---|---|
| **I. Spec-First & Contract-Driven Development** | ✅ Pass | ✅ Pass | `spec.md` ratified with 20 FRs and 7 SCs; additive HTTP/SSE contract written in `contracts/gateway-images-api.md` with structured `{ error: { code, message, details? } }` responses and exact HTTP status codes (`400`, `403`, `404`, `409`, `413`). (`speckit-rest` OpenAPI / `packages/client` are unaffected because Agent chat lives in `speckit-acp` + `speckit-web`.) |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | ✅ Pass | ✅ Pass | Loopback, `Host`, `Origin`, bearer write-scope, and per-project checks remain enforced on `/prompt`. Route-scoped 32 MiB `bodyLimit` applies only to `/prompt`; all other routes keep 256 KiB. Authoritative MIME allowlist + base64 + magic-byte + byte-limit validation at gateway entry point. Untrusted `initialize` capabilities fail closed (`image: false`). Inline ACP `ImageContent` preserves Docker Sandbox filesystem isolation. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | ✅ Pass | ✅ Pass | Shared validation case table (contract §D, V1–V16) drives failing tests first in both `apps/speckit-acp/test/images.test.ts` and `apps/speckit-web/src/acp/image-attachments.test.ts`, plus deterministic `fake-agent.mjs` gateway/SSE tests and `vision-capability.test.ts` / `transcript.test.ts`. No live external daemons or network access required. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | ✅ Pass | ✅ Pass | No DB migrations or disk persistence of image bytes ("No transcript hoarding"). Purely additive, stateless rollback. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | ⚠️ Watch | ✅ Pass | No new dependencies; no premature shared package ("write it twice" guarded by contract §D). New logic is extracted into cohesive small modules (`images.ts`, `image-attachments.ts`, `vision-capability.ts`, `composer-image-drawer.tsx`, `message-images.tsx`) so existing `session.ts` and `agent-composer.tsx` receive minimal wiring (see Complexity Tracking). UI uses Astryx `ChatComposer`, `ChatComposerDrawer`, `Thumbnail`, `Lightbox`, tokens only, keyboard-operable + screen-reader labelled, validated via `astryx doctor`. |
| **VI. Observability, Auditability & Bounded Execution** | ✅ Pass | ✅ Pass | Logs record counts, sizes, session IDs, and error codes only—never raw image base64. Per-session 40 MiB live image buffer budget with FIFO eviction prevents unbounded memory growth. |

**Post-design re-check**: All gates pass. Ready for `/speckit-tasks`.

## Project Structure

### Documentation (this feature)

```text
specs/005-agent-image-attachments/
├── plan.md                         # This file (/speckit-plan)
├── research.md                     # Phase 0 research decisions (R1–R8)
├── data-model.md                   # Phase 1 entities, limits, state transitions
├── quickstart.md                   # Phase 1 validation & smoke-test guide
├── contracts/
│   └── gateway-images-api.md       # Phase 1 HTTP/SSE contract + shared validation table
├── checklists/
│   └── requirements.md             # Spec quality checklist
└── tasks.md                        # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-acp/
├── src/
│   ├── images.ts                   # NEW: MIME allowlist, base64 + magic-byte validation, size/count bounds, name sanitization (pure)
│   ├── protocol.ts                 # CHANGED: AllowedImageMimeType, PromptCapabilitiesSummary, TurnImage, PromptImageInput;
│   │                               #   additive fields on SessionSummary, session_config, turn_started
│   ├── session.ts                  # CHANGED: readPromptCapabilities() (fail-closed); prompt(text, images?);
│   │                               #   ACP ImageContent forwarding; deriveTitle fallback for image-only first turn;
│   │                               #   per-session 40 MiB FIFO image buffer eviction; promptCapabilities in summary & session_config
│   ├── server.ts                   # CHANGED: route-scoped 32 MiB bodyLimit on POST /prompt; validate images via images.ts;
│   │                               #   enforce 409 image_not_supported when agent lacks promptCapabilities.image
│   └── (README.md)                 # CHANGED: update Known limits & POST /prompt contract documentation
└── test/
    ├── images.test.ts              # NEW: unit tests for shared validation case table (V1–V16) + deriveTitle fallbacks
    ├── gateway.test.ts             # CHANGED: end-to-end HTTP/SSE image prompts, vision gating (409), body limits,
    │                               #   memory eviction, replay on reopen, auth checks, zero raw image logging/persistence
    └── fixtures/
        └── fake-agent.mjs          # CHANGED: promptCapabilities.image flag, model _meta vision fixtures,
                                    #   ImageContent prompt echo/recording, user_message_chunk image replay

apps/speckit-web/
├── src/
│   ├── acp/
│   │   ├── types.ts                # CHANGED: AllowedImageMimeType, PromptCapabilitiesSummary, PromptImageInput,
│   │   │                           #   TurnImage, ConfigChoice._meta, ImageContentBlock; additive fields on SessionSummary & events
│   │   ├── image-attachments.ts    # NEW: client-side MIME/magic-byte/decodability/size/count validation, base64 encoding,
│   │   │                           #   mixed-batch staging, pasted filename generation, byte formatting (pure + File helpers)
│   │   ├── image-attachments.test.ts # NEW: shared validation case table (V1–V16) + mixed-batch & naming tests
│   │   ├── vision-capability.ts    # NEW: resolveModelVision() + resolveSessionVision() pure resolver
│   │   ├── vision-capability.test.ts # NEW: agent/model vision gating matrix tests
│   │   ├── gateway-client.ts       # CHANGED: prompt(sessionId, text, images?) additive signature
│   │   ├── transcript.ts (+test)   # CHANGED: promptCapabilities on Transcript; images on user TranscriptItem;
│   │   │                           #   fold turn_started.images + user_message_chunk image blocks
│   │   └── use-agent-session.ts    # CHANGED: send(text, images?) forwarding to gateway.prompt
│   ├── components/
│   │   ├── agent/
│   │   │   ├── composer-image-drawer.tsx # NEW: Astryx ChatComposerDrawer + Thumbnail strip + remove + pre-send Lightbox
│   │   │   ├── message-images.tsx        # NEW: sent-message Thumbnail grid + evicted placeholder + gallery Lightbox
│   │   │   ├── use-agent-chat.ts         # CHANGED: stagedImages state, add/remove/clear + ObjectURL cleanup,
│   │   │   │                             #   preserve stagedImages on unused-session agent switch & failed submit,
│   │   │   │                             #   compute vision state via resolveSessionVision()
│   │   │   ├── agent-composer.tsx        # CHANGED: wire headerActions attach button + hidden file input,
│   │   │   │                             #   drawer slot (ComposerImageDrawer), drag-and-drop & paste onFiles,
│   │   │   │                             #   status warning/error, image-only ChatSendButton + Enter handling
│   │   │   ├── agent-chat-page.tsx       # CHANGED: pass image attachment props from useAgentChat to AgentComposer
│   │   │   └── conversation-view.tsx     # CHANGED: render MessageImages inside user ChatMessageBubble
│   │   └── focus/
│   │       └── focus-assistant.tsx       # CHANGED: pass image attachment props from useAgentChat to compact AgentComposer
│   └── styles.css                        # CHANGED: token-only drag-over drop target highlight class (`.sk-composer-drop-active`)
```

**Structure Decision**: Preserve the existing monorepo layout (`apps/speckit-acp` and `apps/speckit-web`) with no new workspace packages. Isolate all image validation and vision-gating logic into dedicated pure modules (`images.ts`, `image-attachments.ts`, `vision-capability.ts`) and split the new UI into focused Astryx components (`composer-image-drawer.tsx`, `message-images.tsx`) so existing large files (`session.ts`, `agent-composer.tsx`, `conversation-view.tsx`) receive only thin wiring.

## Implementation Notes (Order of Work)

1. **Gateway validation & protocol (test-first)**:
   - Extend `fake-agent.mjs` with `promptCapabilities.image`, model `_meta` vision choices, image block echo/recording, and image replay on `session/load`.
   - Write failing tests in `apps/speckit-acp/test/images.test.ts` (contract §D cases V1–V16 + `deriveTitle`) and `apps/speckit-acp/test/gateway.test.ts`.
   - Implement `apps/speckit-acp/src/images.ts`, `protocol.ts`, `session.ts`, and `server.ts`.
2. **Web pure logic & client (test-first)**:
   - Write failing tests in `image-attachments.test.ts` (same V1–V16 matrix + mixed-batch handling), `vision-capability.test.ts`, and `transcript.test.ts`.
   - Implement `types.ts`, `image-attachments.ts`, `vision-capability.ts`, `transcript.ts`, `gateway-client.ts`, and `use-agent-session.ts`.
3. **Web UI (Astryx components)**:
   - Build `composer-image-drawer.tsx` and `message-images.tsx` using `@astryxdesign/core` (`ChatComposerDrawer`, `Thumbnail`, `Lightbox`, `HStack`, `Text`, `Icon`).
   - Wire `use-agent-chat.ts`, `agent-composer.tsx`, `agent-chat-page.tsx`, `focus-assistant.tsx`, `conversation-view.tsx`, and token-only drop highlight in `styles.css`.
4. **Docs & Verification**:
   - Update `apps/speckit-acp/README.md` (remove the "images not supported yet" known limit and document the extended `/prompt` payload & vision capability).
   - Run the full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm exec astryx doctor --built apps/speckit-web/dist`) and execute quickstart §3 live smoke checks.

**Rollback plan**: Purely additive and stateless (no DB schema migration, no new persistent files). Reverting the commits restores text-only prompts immediately with zero data cleanup.

## Complexity Tracking

| Watch Item | Why Needed | Mitigation / Why Simpler Alternative Rejected |
|---|---|---|
| Existing `apps/speckit-acp/src/session.ts` (661 lines) and `apps/speckit-web/src/components/agent/agent-composer.tsx` (479 lines) exceed the ~300-line guideline | Both files already coordinate session lifecycle and composer slots across features 001–004 | All new domain logic and UI are extracted into small cohesive files (`images.ts`, `image-attachments.ts`, `vision-capability.ts`, `composer-image-drawer.tsx`, `message-images.tsx`), keeping additions to `session.ts` (~40 lines) and `agent-composer.tsx` (~55 lines) minimal; refactoring unrelated pre-existing code in those files would violate focused-diff discipline. |
| Duplicating image validation rules in `apps/speckit-acp/src/images.ts` and `apps/speckit-web/src/acp/image-attachments.ts` | Gateway and web currently share no runtime package (same pattern as feature 003's `questions.ts` / `question-form.ts`) | Creating a new workspace package for ~100 lines of validation adds build/package overhead ("write it twice before abstracting", Constitution Principle V). Drift is prevented by running the identical validation case table (contract §D, V1–V16) in both test suites. |
