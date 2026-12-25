---

description: "Actionable, dependency-ordered task list for Agent Chat Image Attachments & Vision Capability Gating"
---

# Tasks: Agent Chat Image Attachments & Vision Capability Gating

**Input**: Design documents from `/specs/005-agent-image-attachments/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/gateway-images-api.md](./contracts/gateway-images-api.md), [quickstart.md](./quickstart.md)

**Tests**: Required (Spec Kit Studio Constitution Principle III — Test-First Verification is NON-NEGOTIABLE). Write failing tests first in each phase before implementing the corresponding behavior.

**Organization**: Tasks are grouped by user story in priority order (`US1` P1 → `US2` P1 → `US3` P2 → `US4` P3) so each increment is independently testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — user story phases only
- Exact repository-relative file paths are included in every task

---

## Phase 1: Setup (Shared Test Fixtures & Protocol Types)

**Purpose**: Prepare the deterministic fake ACP agent fixture and additive gateway/browser wire types shared by all stories.

- [X] T001 Extend fake ACP agent fixture in `apps/speckit-acp/test/fixtures/fake-agent.mjs` to support configurable `promptCapabilities.image`, model `_meta` vision choices (vision-capable, explicitly non-vision, metadata-absent), recording/echoing received ACP `ImageContent` blocks, and replaying `user_message_chunk` image blocks on `session/load`
- [X] T002 [P] Add shared gateway protocol types (`AllowedImageMimeType`, `PromptImageInput`, `TurnImage`, `PromptCapabilitiesSummary`) and additive fields on `SessionSummary`, `session_config`, and `turn_started` in `apps/speckit-acp/src/protocol.ts` per `data-model.md` (`PromptImageInput.mimeType`, `PromptImageInput.data`, `PromptImageInput.name`, `TurnImage.id`, `TurnImage.mimeType`, `TurnImage.byteSize`, `TurnImage.name`, `TurnImage.data`, `TurnImage.evicted`, `PromptCapabilitiesSummary.image`)
- [X] T003 [P] Mirror additive browser gateway types (`AllowedImageMimeType`, `PromptImageInput`, `TurnImage`, `PromptCapabilitiesSummary`, `ConfigChoice._meta`, `ImageContentBlock`) in `apps/speckit-web/src/acp/types.ts` per `data-model.md` (`PromptImageInput.mimeType`, `PromptImageInput.data`, `PromptImageInput.name`, `TurnImage.id`, `TurnImage.mimeType`, `TurnImage.byteSize`, `TurnImage.name`, `TurnImage.data`, `TurnImage.evicted`, `PromptCapabilitiesSummary.image`)

---

## Phase 2: Foundational (Authoritative Image Validation Modules)

**Purpose**: Build and test-verify the pure gateway and browser image validation modules that enforce format, magic-byte, and size/count boundaries for every story.

**⚠️ CRITICAL**: No user story implementation may begin until this phase is complete.

- [X] T004 [P] Write failing unit tests for the shared validation case table (`contracts/gateway-images-api.md` §D cases V1–V16) and image-only `deriveTitle` fallbacks in `apps/speckit-acp/test/images.test.ts`
- [X] T005 [P] Write failing unit tests for the shared validation case table (`contracts/gateway-images-api.md` §D cases V1–V16), mixed valid/invalid batch staging, and pasted image naming in `apps/speckit-web/src/acp/image-attachments.test.ts`
- [X] T006 [P] Implement pure gateway image validation (`validatePromptImages`, magic-byte verification, base64/size/count/name checks) and constants (`data-model.md` §1 `ALLOWED_IMAGE_MIME_TYPES`, `MAX_IMAGES_PER_PROMPT`, `MAX_IMAGE_BYTES`, `MAX_TOTAL_IMAGE_BYTES`, `MAX_IMAGE_NAME_CHARS`, `PROMPT_BODY_LIMIT_BYTES`, `MAX_SESSION_IMAGE_BYTES`) in `apps/speckit-acp/src/images.ts` per `data-model.md` §2 (`PromptImageInput.mimeType`, `PromptImageInput.data`, `PromptImageInput.name`, `ValidatedPromptImage.id`, `ValidatedPromptImage.mimeType`, `ValidatedPromptImage.data`, `ValidatedPromptImage.byteSize`, `ValidatedPromptImage.name`)
- [X] T007 [P] Implement pure browser image validation, magic-byte/decodability checks, base64 encoding, mixed-batch staging, pasted filename generation, and byte formatting in `apps/speckit-web/src/acp/image-attachments.ts` per `data-model.md` §1 & §5 (`StagedImage.id`, `StagedImage.name`, `StagedImage.mimeType`, `StagedImage.byteSize`, `StagedImage.data`, `StagedImage.previewUrl`)

**Checkpoint**: Gateway (`images.test.ts`) and browser (`image-attachments.test.ts`) validation suites pass green; user story implementation can proceed.

---

## Phase 3: User Story 1 - Attach images to an agent prompt and send them (Priority: P1) 🎯 MVP

**Goal**: Users can attach one or more PNG/JPEG/GIF/WebP images via file chooser, clipboard paste, or drag-and-drop in both the full Agent workspace and the compact Focus Assistant rail, preview staged thumbnails, and submit text+images or image-only prompts to vision-capable agents.

**Independent Test**: Start a session with a vision-capable agent, attach images via file picker, clipboard paste, and drag-and-drop, send both text+image and image-only prompts, and verify ACP `ImageContent` delivery and `turn_started` rendering in the conversation.

### Tests for User Story 1 ⚠️

> **NOTE**: Write these tests FIRST and confirm they FAIL before implementing T010–T018.

- [X] T008 [P] [US1] Write failing gateway HTTP/SSE integration tests in `apps/speckit-acp/test/gateway.test.ts` for text+image prompts, image-only prompts, `400 invalid_image` structured errors, route-scoped 32 MiB `/prompt` body limit vs 256 KiB on other routes, read-only `403` / invisible-project `404` checks, and zero raw base64 in SQLite or gateway logs
- [X] T009 [P] [US1] Write failing transcript reducer tests in `apps/speckit-web/src/acp/transcript.test.ts` for `turn_started` events carrying `images` (both text+images and image-only turns)

### Implementation for User Story 1

- [X] T010 [US1] Extend `AgentSession.prompt()` and `runTurn()` in `apps/speckit-acp/src/session.ts` to accept validated images, forward ACP `ImageContent` blocks (omitting empty text blocks), and emit `turn_started.images` per `data-model.md` §3 (`TurnImage.id`, `TurnImage.mimeType`, `TurnImage.byteSize`, `TurnImage.name`, `TurnImage.data`)
- [X] T011 [US1] Extend `POST /v1/acp/sessions/:id/prompt` in `apps/speckit-acp/src/server.ts` with route-scoped `PROMPT_BODY_LIMIT_BYTES` (`data-model.md` §1), additive `{ text?, images? }` parsing via `validatePromptImages()`, and structured `400 invalid_image` / `400 invalid_input` responses per `contracts/gateway-images-api.md` §A
- [X] T012 [P] [US1] Extend `AcpGatewayClient.prompt()` in `apps/speckit-web/src/acp/gateway-client.ts` and `useAgentSession().send()` in `apps/speckit-web/src/acp/use-agent-session.ts` to accept and transmit optional `images?: PromptImageInput[]`
- [X] T013 [P] [US1] Update `reduceTranscript()` in `apps/speckit-web/src/acp/transcript.ts` to attach `images` onto `user` `TranscriptItem`s from `turn_started` events per `data-model.md` §3 (`TurnImage.id`, `TurnImage.mimeType`, `TurnImage.byteSize`, `TurnImage.name`, `TurnImage.data`)
- [X] T014 [P] [US1] Add token-only drag-over drop highlight style (`.sk-composer-drop-active`) in `apps/speckit-web/src/styles.css` using Astryx `--color-accent` and `--radius-*` tokens
- [X] T015 [US1] Create `ComposerImageDrawer` in `apps/speckit-web/src/components/agent/composer-image-drawer.tsx` using Astryx `ChatComposerDrawer`, `HStack`, and `Thumbnail` to render staged image previews per `data-model.md` §5 (`StagedImage.id`, `StagedImage.name`, `StagedImage.byteSize`, `StagedImage.previewUrl`)
- [X] T016 [US1] Add `stagedImages` state, file-intake staging (`addFiles` with mixed-batch validation feedback), clear-on-accepted-send, and `URL.revokeObjectURL` lifecycle cleanup in `apps/speckit-web/src/components/agent/use-agent-chat.ts`
- [X] T017 [US1] Wire attach button (`headerActions` `IconButton` + hidden file input), `ChatComposerInput` `onFiles` paste/drop + outer `VStack` drag-over drop target, `ComposerImageDrawer` in `drawer`, validation feedback in `status`, and image-only `ChatSendButton` + `Enter` submit in `apps/speckit-web/src/components/agent/agent-composer.tsx`
- [X] T018 [P] [US1] Pass image attachment props from `useAgentChat` into `AgentComposer` in `apps/speckit-web/src/components/agent/agent-chat-page.tsx` and `apps/speckit-web/src/components/focus/focus-assistant.tsx`

**Checkpoint**: User Story 1 (MVP) works end-to-end across gateway, full Agent workspace, and Focus Assistant rail.

---

## Phase 4: User Story 2 - Review and remove staged images before sending (Priority: P1)

**Goal**: Users can inspect and remove any individual staged image (via pointer or keyboard) without affecting typed draft text or remaining staged images, and failed submissions preserve both draft text and staged images.

**Independent Test**: Stage multiple images alongside draft text, remove individual images via pointer and keyboard, verify removing the only image with empty text disables Send, and confirm failed sends retain draft text and staged images intact.

### Tests for User Story 2 ⚠️

> **NOTE**: Write these tests FIRST and confirm they FAIL before implementing T020–T021.

- [X] T019 [P] [US2] Write failing unit tests in `apps/speckit-web/src/acp/image-attachments.test.ts` covering individual staged image removal (preserving remaining items), object URL revocation on remove/clear, and draft-preservation behavior on submit failure

### Implementation for User Story 2

- [X] T020 [US2] Implement individual `removeImage` with immediate `URL.revokeObjectURL`, clear-on-session-switch/unmount, and draft + staged-image preservation on `sendDraft` failure in `apps/speckit-web/src/components/agent/use-agent-chat.ts`
- [X] T021 [US2] Wire `showRemoveOn="always"`, accessible per-image remove labels (`onRemove`), keyboard focus navigation, and pre-send `Lightbox` inspection on thumbnail click in `apps/speckit-web/src/components/agent/composer-image-drawer.tsx` and `apps/speckit-web/src/components/agent/agent-composer.tsx`

**Checkpoint**: User Stories 1 and 2 work independently and together (full add/preview/remove/send cycle with safe rollback on error).

---

## Phase 5: User Story 3 - Enforce vision support across agents and models (Priority: P2)

**Goal**: Studio detects agent `promptCapabilities.image` and active model `_meta` vision metadata, disables/explains attachment for non-vision targets, preserves staged images with a clear incompatibility warning (blocking send) when switching to a non-vision agent or model, and enforces `409 image_not_supported` authoritatively on the gateway.

**Independent Test**: Verify a non-vision agent (`promptCapabilities.image: false`) and a non-vision model (`_meta.vision: false`) disable attachment with clear reasons and reject paste/drop, verify switching to a non-vision target while images are staged preserves images with a warning and blocks Send, and verify `409 image_not_supported` on direct gateway calls.

### Tests for User Story 3 ⚠️

> **NOTE**: Write these tests FIRST and confirm they FAIL before implementing T024–T027.

- [X] T022 [P] [US3] Write failing gateway tests in `apps/speckit-acp/test/gateway.test.ts` for `promptCapabilities: { image: true | false }` in `SessionSummary` and `session_config` SSE events, fail-closed handling of omitted/malformed `initialize` capabilities, and `409 image_not_supported` rejection on image prompts to non-vision agents
- [X] T023 [P] [US3] Write failing unit tests in `apps/speckit-web/src/acp/vision-capability.test.ts` covering all rows of the `SessionVisionState` matrix (`data-model.md` §4: connecting, agent unsupported, model `_meta.vision: false` / `_meta.capabilities.image: false` / `_meta.modalities.input: ["text"]`, model supported, absent metadata fallback) and `session_config.promptCapabilities` folding in `apps/speckit-web/src/acp/transcript.test.ts`

### Implementation for User Story 3

- [X] T024 [US3] Implement fail-closed `readPromptCapabilities()` in `apps/speckit-acp/src/session.ts` to populate `PromptCapabilitiesSummary.image` (`data-model.md` §4) on `summary()` and `session_config` events, and enforce `409 image_not_supported` in `apps/speckit-acp/src/server.ts` per `contracts/gateway-images-api.md` §A–§C
- [X] T025 [P] [US3] Implement pure `resolveModelVision()` and `resolveSessionVision()` in `apps/speckit-web/src/acp/vision-capability.ts` per `data-model.md` §4 (`SessionVisionState.agentSupportsImages`, `SessionVisionState.modelSupport`, `SessionVisionState.isSupported`, `SessionVisionState.reason`)
- [X] T026 [P] [US3] Fold `session_config.promptCapabilities` into `Transcript.promptCapabilities` in `apps/speckit-web/src/acp/transcript.ts` per `data-model.md` §4 (`PromptCapabilitiesSummary.image`)
- [X] T027 [US3] Compute `vision` via `resolveSessionVision()` in `apps/speckit-web/src/components/agent/use-agent-chat.ts` (preserving `stagedImages` across unused-session agent switches and model switches, rejecting paste/drop with a notice when unsupported), and wire disabled attach button, tooltip explanation, `status` incompatibility warning, and send blocking in `apps/speckit-web/src/components/agent/agent-composer.tsx`

**Checkpoint**: Agent-level and model-level vision gating are enforced consistently in both gateway and web UI.

---

## Phase 6: User Story 4 - Inspect sent images in the conversation and across reloads (Priority: P3)

**Goal**: Sent user messages display image thumbnails with a fullscreen `Lightbox` preview, persist across live reloads and multi-tab sync within a bounded 40 MiB per-session memory budget (with graceful evicted placeholders), render replayed `user_message_chunk` images on reopen, and generate a fallback session title for image-only first turns.

**Independent Test**: Send images, open fullscreen preview and dismiss with Escape, reload during a live session, verify gateway FIFO eviction sets `evicted: true`, reopen a session via `session/load` with image replay, and verify fallback title generation on an image-only first turn.

### Tests for User Story 4 ⚠️

> **NOTE**: Write these tests FIRST and confirm they FAIL before implementing T030–T033.

- [X] T028 [P] [US4] Write failing gateway tests in `apps/speckit-acp/test/gateway.test.ts` covering SSE replay of `turn_started.images`, per-session `MAX_SESSION_IMAGE_BYTES` FIFO eviction (`evicted: true`, `data` stripped while latest turn kept), `session/load` replay of `user_message_chunk` image blocks, and fallback session title derivation on image-only first turns
- [X] T029 [P] [US4] Write failing transcript reducer tests in `apps/speckit-web/src/acp/transcript.test.ts` for evicted `TurnImage` (`evicted: true`) and replayed `user_message_chunk` image blocks (image-only, interleaved with text, and ignoring unsupported MIME types)

### Implementation for User Story 4

- [X] T030 [US4] Implement per-session `MAX_SESSION_IMAGE_BYTES` (`data-model.md` §1) FIFO image buffer eviction (clearing `TurnImage.data` and setting `TurnImage.evicted = true`, `data-model.md` §3) and image-only `deriveTitle(text, images)` fallback in `apps/speckit-acp/src/session.ts`
- [X] T031 [P] [US4] Extend `applyUpdate()` in `apps/speckit-web/src/acp/transcript.ts` to fold allowed `user_message_chunk` `{ type: "image", data, mimeType }` blocks into `user` `TranscriptItem.images` (`data-model.md` §3) while ignoring disallowed MIME types
- [X] T032 [P] [US4] Create `MessageImages` component in `apps/speckit-web/src/components/agent/message-images.tsx` using Astryx `HStack`, `Thumbnail`, gallery `Lightbox` (`hasZoom`, Escape/close dismissal), `Icon` (`ImageOff`), and `Text` for evicted placeholders per `data-model.md` §3 (`TurnImage.id`, `TurnImage.mimeType`, `TurnImage.name`, `TurnImage.data`, `TurnImage.evicted`)
- [X] T033 [US4] Render `MessageImages` inside user `ChatMessageBubble` in `apps/speckit-web/src/components/agent/conversation-view.tsx` (omitting `AgentMarkdown` when user text is empty)

**Checkpoint**: All 4 user stories are independently functional, tested, and verified.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates and full-workspace verification ladder.

- [X] T034 [P] Update `apps/speckit-acp/README.md` to document extended `POST /v1/acp/sessions/:id/prompt` (`{ text?, images? }`, 32 MiB limit, `409 image_not_supported`), `promptCapabilities`, live image memory budget, and remove the outdated "Only text prompts are sent" known limit
- [X] T035 Run the full verification ladder from `specs/005-agent-image-attachments/quickstart.md` (`pnpm --filter speckit-acp test`, `pnpm --filter @speckit-rest/web test`, `pnpm typecheck`, `pnpm build`, `pnpm test`, and `cd apps/speckit-web && pnpm exec astryx doctor --built dist`) and verify zero regressions or Astryx violations

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — start immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T001`–`T003`) — BLOCKS all user stories.
- **Phase 3 (US1, P1 🎯 MVP)**: Depends on Phase 2 (`T004`–`T007`).
- **Phase 4 (US2, P1)**: Depends on US1 composer/hook scaffolding (`T015`–`T017`); its test task (`T019`) can start right after Phase 2.
- **Phase 5 (US3, P2)**: Gateway capability work (`T022`, `T024`) depends on US1 gateway wiring (`T010`–`T011`); web pure logic (`T023`, `T025`, `T026`) can run in parallel right after Phase 1; composer wiring (`T027`) integrates with `T017`/`T020`.
- **Phase 6 (US4, P3)**: Gateway eviction/title (`T028`, `T030`) depends on `T010`; web `MessageImages` (`T032`) and replay reducer (`T029`, `T031`) can run in parallel once `T003`/`T013` complete; `ConversationView` (`T033`) depends on `T031`–`T032`.
- **Phase 7 (Polish)**: Depends on all desired user story phases being complete.

### Parallel Opportunities

- **Phase 1**: `T002` (gateway types) and `T003` (web types) run in parallel with `T001` (fake agent).
- **Phase 2**: `T004` + `T005` (failing tests) run in parallel, followed by `T006` (gateway `images.ts`) + `T007` (web `image-attachments.ts`) in parallel.
- **Phase 3 (US1)**: `T008` + `T009` in parallel; then gateway (`T010` → `T011`) in parallel with web client/reducer/styles/drawer (`T012`, `T013`, `T014`, `T015`).
- **Phase 5 (US3)**: `T022` + `T023` in parallel; then `T024` (gateway), `T025` (`vision-capability.ts`), and `T026` (`transcript.ts`) in parallel.
- **Phase 6 (US4)**: `T028` + `T029` in parallel; then `T030` (gateway), `T031` (`transcript.ts`), and `T032` (`message-images.tsx`) in parallel.

---

## Parallel Example: User Story 1

```bash
# 1. Failing tests first (in parallel):
Task T008: Gateway HTTP/SSE image prompt tests in apps/speckit-acp/test/gateway.test.ts
Task T009: Transcript reducer turn_started image tests in apps/speckit-web/src/acp/transcript.test.ts

# 2. Independent gateway & web layers (in parallel):
Task T010: AgentSession.prompt/runTurn in apps/speckit-acp/src/session.ts
Task T012: AcpGatewayClient.prompt + useAgentSession.send in apps/speckit-web/src/acp/gateway-client.ts & use-agent-session.ts
Task T013: Transcript reducer update in apps/speckit-web/src/acp/transcript.ts
Task T014: Token-only drop highlight in apps/speckit-web/src/styles.css
Task T015: ComposerImageDrawer in apps/speckit-web/src/components/agent/composer-image-drawer.tsx
```

---

## Implementation Strategy

### MVP First (User Stories 1 + 2)

1. Complete Phase 1 (Setup) + Phase 2 (Foundational validation).
2. Complete Phase 3 (**US1**: add, preview, send images) + Phase 4 (**US2**: remove staged images & preserve drafts on error).
3. **STOP and VALIDATE**: Run gateway & web tests + live smoke test for attaching, removing, and sending images.

### Incremental Delivery

1. Setup + Foundational → authoritative validation & fake agent ready.
2. Add **US1 + US2 (P1)** → full add/remove/send image flow in both Agent workspace and Focus Assistant rail.
3. Add **US3 (P2)** → agent + model vision capability gating and incompatibility switch warnings.
4. Add **US4 (P3)** → conversation `Lightbox` preview, live reload memory budget & eviction placeholder, `session/load` image replay, and image-only fallback titles.
5. Finish **Phase 7** → docs + full verification ladder + `astryx doctor`.

---

## Notes

- `[P]` tasks operate on disjoint files with no unfinished dependencies.
- Every task cites `data-model.md` (`Entity.field`) where canonical constraints apply; do not duplicate or contradict those constraints in code comments.
- Follow red-green-refactor (Constitution Principle III): verify each phase's test tasks fail before implementing production code.
- Commit in small, single-concern conventional commits (`feat(acp): ...`, `feat(web): ...`, `docs(acp): ...`).
