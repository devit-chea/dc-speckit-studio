# Feature Specification: Agent Chat Image Attachments & Vision Capability Gating

**Feature Branch**: `005-agent-image-attachments`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "currently our speckit-studio not yet support add/remove images to agent and model that support vision."

## Context: What exists today

- The Agent chat (both the full Agent workspace and the compact Focus Assistant side rail) lets users pick an agent and configure its session settings (such as mode, reasoning level, and model), mention project files, and invoke slash commands.
- Prompts sent to agents currently support **text only**. Users cannot attach screenshots, UI mockups, error captures, or diagrams to their messages, and there is no way to inspect or remove staged image attachments before sending.
- Studio does not currently inspect or surface whether a connected agent or its selected model supports vision inputs.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Attach images to an agent prompt and send them (Priority: P1)

While working with a vision-capable agent and model in Studio, a user wants to share visual context—such as a broken layout screenshot, an error dialog, or a wireframe—so the agent can inspect it directly. The user adds one or more images to the message composer using the attach button, clipboard paste, or drag-and-drop, sees thumbnail previews before sending, and submits the message (with or without accompanying text). The sent message displays the attached images in the conversation, and the agent responds using the visual information.

**Why this priority**: Sharing visual context is the primary missing capability. Without attaching and transmitting images, users must manually describe visual bugs and designs in text.

**Independent Test**: Start a session with a vision-capable agent and model, attach an image using the file picker, clipboard paste, and drag-and-drop, submit a prompt referencing the image, and verify the image appears on the sent message in the conversation and reaches the agent intact.

**Acceptance Scenarios**:

1. **Given** a ready session with an agent and model that support vision, **When** the user chooses one or more supported image files via the attach control, **Then** each image appears as a staged thumbnail preview in the composer showing its name and file size before sending.
2. **Given** the message composer is focused in a vision-capable session, **When** the user pastes an image from the clipboard, **Then** the image is added as a staged attachment without replacing or clearing existing draft text.
3. **Given** a vision-capable session, **When** the user drags supported image files over the composer and drops them, **Then** the composer shows a clear drop target cue while dragging and adds the dropped images as staged attachments on release.
4. **Given** one or more staged images and optional prompt text, **When** the user submits the message, **Then** the text and all staged images are delivered together to the agent, the composer clears its draft text and staged images, the user's message in the conversation displays the sent images, and the agent replies using them.
5. **Given** one or more staged images and no typed text in the composer, **When** the user submits the message, **Then** the image-only prompt is accepted and delivered to the agent.
6. **Given** the user works in either the full Agent workspace or the compact Focus Assistant side rail, **When** attaching and sending images, **Then** both views provide the same attach, preview, send, and sent-message display behavior.

---

### User Story 2 - Review and remove staged images before sending (Priority: P1)

Before submitting a prompt, a user realizes they attached the wrong screenshot, pasted a duplicate, or accidentally captured sensitive information. They review the staged image previews in the composer and remove one or more individual images—using either a pointer or a keyboard—without losing their typed message or the remaining staged images.

**Why this priority**: Safe, reversible attachment management is inseparable from adding images; users must be able to remove unintended screenshots before they are sent to an agent.

**Independent Test**: Stage three images alongside draft text in the composer, remove the second image using its remove action (and verify keyboard-only removal on another image), submit the prompt, and confirm only the remaining image and intact draft text are delivered to the agent.

**Acceptance Scenarios**:

1. **Given** multiple images are staged alongside draft text, **When** the user activates the remove control on one specific image, **Then** only that image is removed while the draft text and all other staged images remain unchanged.
2. **Given** a single image is staged and the text input is empty, **When** the user removes that image, **Then** the staged attachment area disappears and the Send action becomes disabled.
3. **Given** images are staged in the composer, **When** the user operates the composer with a keyboard only, **Then** each staged image's remove control is reachable via focus navigation, announces which image it removes, and removes the image when activated.
4. **Given** prompt submission fails (for example due to a rejected request or session error), **When** the error is displayed, **Then** the user's draft text and staged images remain in the composer so they can remove an image or retry without re-attaching files.

---

### User Story 3 - Enforce vision support across agents and models (Priority: P2)

Not every agent or selectable model supports vision inputs. Studio checks whether the active agent and selected model support vision, enables image attachment only when vision is supported, and clearly explains when it is unavailable. If a user stages images and then switches to an agent or model that does not support vision, Studio warns them clearly and prevents sending until they either remove the images or switch back to a vision-capable option.

**Why this priority**: Directly enforces the requirement to support images only for agents and models that support vision, avoiding silent attachment drops or confusing mid-turn failures.

**Independent Test**: Open a session with an agent that does not declare vision support (and separately switch to a non-vision model within a vision-capable agent), verify attachment controls are disabled with an explanation and paste/drop is rejected cleanly, and verify staging an image then switching to a non-vision target warns the user and blocks submission without deleting the staged image.

**Acceptance Scenarios**:

1. **Given** a session with an agent that does not support image inputs, **When** the user views the composer, **Then** the attach image control is disabled with a clear explanation that the current agent does not support images, and pasting or dropping an image displays a clear notice instead of attaching it.
2. **Given** a session with a vision-capable agent where the selected model is declared as not supporting vision, **When** the user views the composer, **Then** image attachment is disabled with a clear explanation that the selected model does not support vision.
3. **Given** one or more images are staged in the composer, **When** the user switches to an agent or model known not to support vision, **Then** Studio preserves the staged images, shows a clear warning that the selected agent or model does not support images, and blocks sending until the user removes the staged images or switches back to a vision-capable selection.
4. **Given** an agent declares image support but does not report per-model vision metadata, **When** the user selects any model offered by that agent, **Then** Studio allows attaching images; if the agent or model rejects an image at submission time, Studio shows a clear error message and keeps the draft text and staged images intact so the user can remove the images or change models.
5. **Given** an attempt to submit image attachments to a session whose agent does not support vision, **When** the request is validated by Studio independently of the browser interface, **Then** the request is rejected with a clear error explaining that the agent does not support images rather than forwarding unsupported content to the agent.

---

### User Story 4 - Inspect sent images in the conversation and across reloads (Priority: P3)

After sending images in a conversation, a user wants to inspect a screenshot at full size to verify details, and expects sent images to remain visible if they refresh the browser or open the live session in another tab. When reopening an ended session whose agent replays history with images, those images also appear in the conversation.

**Why this priority**: Completes the end-to-end visual conversation experience and preserves continuity across refreshes without blocking the core attach/remove/gating workflow.

**Independent Test**: Send a message with two images, open one image in the larger preview and dismiss it via Escape, refresh the browser while the session is live, and verify both images remain visible on the sent message.

**Acceptance Scenarios**:

1. **Given** a sent user message containing one or more images, **When** the user clicks or keyboard-activates an image thumbnail in the conversation, **Then** a larger preview opens showing the image and its label, and can be dismissed with a close button or the Escape key.
2. **Given** a live session where the user has sent images, **When** the user refreshes the page or opens the session in another tab, **Then** the sent images remain displayed on those user messages.
3. **Given** an ended session is reopened, **When** the agent replays conversation history containing image blocks, **Then** those images are rendered on their corresponding messages; when the agent resumes without replay or replays text only, the conversation loads cleanly without errors.
4. **Given** a brand-new session whose first prompt contains only images and no text, **When** the session title is automatically generated, **Then** Studio assigns a meaningful fallback title (such as the first image's filename or "Image attachment") rather than leaving the title blank.

---

### Edge Cases

- **Unsupported file type**: User selects, pastes, or drops a non-image or unsupported file (such as a PDF, video, SVG, or archive). Studio rejects it with an explicit notice stating the supported formats (PNG, JPEG, GIF, WebP) and keeps any already-staged valid images intact.
- **Mixed valid and invalid batch**: User adds several files at once where some are valid images and some fail validation (wrong type or oversized). Studio attaches all valid images and reports the specific reasons the skipped files were rejected.
- **Oversized single image**: User tries to attach an image exceeding the per-image size limit (10 MB). Studio rejects it with a clear message stating the limit before transmission.
- **Count or combined size limit exceeded**: User tries to attach more than 5 images to a single message or exceeds the 20 MB combined attachment limit for a message. Studio blocks the excess image(s) and explains the active limit.
- **Corrupted or mislabelled file**: User attaches a file whose extension claims PNG or JPEG but whose actual content is unreadable or not a valid image. Studio detects the mismatch or decode failure, rejects the file with a clear error, and never forwards invalid image content to the agent.
- **Session not ready, busy, ended, or read-only**: While a session is starting, actively running a turn, ended, or opened in read-only mode, image attachment and removal actions are disabled or blocked from submission, matching text prompt rules.
- **Sandboxed sessions**: When a session runs inside an isolated sandbox, attached images are transmitted directly through the agent session channel without exposing host file paths, so vision works identically inside sandboxes while preserving filesystem isolation.
- **Browser resource cleanup**: Removing a staged image, sending a message, switching sessions, or leaving the view releases local preview resources so repeated attachment/removal does not accumulate browser memory.
- **Memory-bounded live replay**: If a long-running live session accumulates many large image turns and older image previews are evicted from the active session memory budget to stay within resource limits, the affected historical message renders gracefully with a placeholder explaining that the image preview is no longer available, without breaking the conversation view.
- **Multiple tabs**: If a user views the same live session in two browser tabs and submits an image prompt from one tab, the other tab receives and renders the sent user message with its image thumbnails in real time.

## Requirements *(mandatory)*

### Functional Requirements

**Vision Capability Detection & Gating**

- **FR-001**: Studio MUST determine from each live agent session whether the connected agent declares support for image prompts and expose that capability to the user interface as soon as the session is ready.
- **FR-002**: When an agent exposes per-model vision capability metadata for its selectable models, Studio MUST evaluate vision support for the active model in addition to the agent and update attachment availability immediately whenever the model selection changes.
- **FR-003**: When an agent declares image prompt support but does not expose per-model vision metadata, Studio MUST allow attaching images while that agent is active and surface a clear, user-readable error if the agent or model rejects the image at submission time.
- **FR-004**: When the active agent or active model is known not to support vision, Studio MUST disable image attachment controls, show a clear explanation of why images cannot be attached, and reject image paste or drag-and-drop attempts with a visible notice.
- **FR-005**: When images are already staged in the composer and the user switches to an agent or model known not to support vision, Studio MUST preserve the staged images, display a clear incompatibility warning, and prevent prompt submission until the user removes the staged images or switches to a vision-capable agent and model.

**Adding, Previewing & Removing Staged Images**

- **FR-006**: In a vision-capable session, users MUST be able to add images to a draft prompt via all three methods: (a) an attach button opening a file chooser, (b) pasting an image from the clipboard, and (c) dragging and dropping image files onto the composer.
- **FR-007**: Studio MUST display each staged image in the composer before sending as a thumbnail preview with its filename (or a descriptive label for pasted images) and human-readable file size.
- **FR-008**: Users MUST be able to remove any individual staged image before sending without altering typed draft text or other staged images.
- **FR-009**: Studio MUST accept PNG, JPEG, GIF, and WebP images and MUST validate both image format integrity and attachment limits before staging or sending, showing a specific user-readable error for any rejected file.
- **FR-010**: Studio MUST enforce bounded attachment limits of at most 5 images per message, at most 10 MB per individual image, and at most 20 MB combined image payload per message.
- **FR-011**: When multiple files are added in one action and some are valid while others fail validation, Studio MUST stage the valid images and display a clear explanation of why the invalid file(s) were skipped.

**Prompt Submission & Conversation Display**

- **FR-012**: Users MUST be able to submit a prompt containing text plus one or more staged images, or one or more staged images with no text. Upon accepted submission, Studio MUST clear the composer's draft text and staged images.
- **FR-013**: If prompt submission fails, Studio MUST retain the user's draft text and staged images in the composer and display a clear error message so the user can remove images, switch models, or retry.
- **FR-014**: Image attachment, removal, vision gating, and sent-image display MUST work consistently in both the full Agent workspace and the compact Focus Assistant side rail.
- **FR-015**: Sent user messages containing images MUST render image thumbnails alongside any message text in the conversation, and users MUST be able to open a larger preview of any sent image and dismiss it with a close button or the Escape key.
- **FR-016**: Sent images MUST remain visible across browser reloads and concurrent tabs during a live session within a bounded active-session memory budget (falling back to a clear placeholder if evicted), and MUST display when an ended session is reopened and the agent replays image content.
- **FR-017**: When the first prompt of a new session contains images with no text, Studio MUST derive a meaningful non-empty fallback session title automatically.

**Security, Authorization & Accessibility**

- **FR-018**: Studio's session service MUST independently enforce vision capability gating (rejecting image prompts when the session's agent does not declare image support), validate image format and size/count limits, enforce existing write-scope and per-project access checks, and return a clear error when a request is rejected.
- **FR-019**: Studio MUST NOT write raw image data into application logs, audit trails, or the persistent session metadata store.
- **FR-020**: All image attachment controls, drop feedback, staged previews, remove actions, incompatibility warnings, and full-size image previews MUST be keyboard-operable, screen-reader labelled, and communicate status using text and icons rather than color alone.

### Key Entities

- **Staged Image Attachment**: An image held in the user's unsent prompt draft. Key attributes: unique local identifier, display label/filename, image format (PNG, JPEG, GIF, or WebP), file size, preview representation.
- **Prompt Image Attachment**: A validated image submitted as part of a prompt turn and forwarded to the agent. Key attributes: image format, image data, file size, optional label/filename.
- **Session Vision Capability**: The resolved vision-support state for an active session. Key attributes: agent image support (supported or unsupported), active model vision support (supported, unsupported, or unknown), effective attachment availability (enabled or disabled), explanation reason when disabled.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Users can attach an image up to 10 MB via file picker, clipboard paste, or drag-and-drop and see its staged thumbnail preview in under 1 second under normal local conditions.
- **SC-002**: Users can remove any individual staged image in a single click or keyboard activation while preserving 100% of typed draft text and remaining staged images.
- **SC-003**: 100% of valid image prompts (both text-plus-images and image-only) submitted to vision-capable sessions deliver all attached images intact to the agent and display them on the user's message in the conversation.
- **SC-004**: 100% of attempts to attach or submit images to an agent or model known not to support vision are prevented with a clear explanation, with zero silent attachment drops.
- **SC-005**: 100% of invalid attachments (unsupported file types, corrupted files, files over 10 MB, or batches exceeding 5 images or 20 MB combined) are rejected with an actionable error message before reaching the agent, without discarding valid staged images.
- **SC-006**: Sent images remain visible after a browser reload in 100% of live sessions within the active memory budget, and 0 bytes of raw image data appear in Studio logs or persistent session metadata storage.
- **SC-007**: 100% of image attachment, removal, and full-size preview workflows can be completed end-to-end using only a keyboard with visible focus indicators and descriptive accessible labels.

## Assumptions

- **Scope boundary**: This feature covers adding, previewing, removing, sending, and viewing **user-supplied images** in Agent chat prompts (both the full Agent workspace and Focus Assistant side rail). Non-image file attachments (PDF, audio, video, arbitrary files), in-composer image editing/cropping/annotation, and rendering agent-generated output images are out of scope for this iteration.
- **Protocol-driven capability detection**: Vision support is determined from the capabilities declared by each connected agent session (and per-model metadata when the agent provides it) rather than a hardcoded static list of agents, so built-in and custom agents work automatically. During planning, we will verify what per-model vision metadata each built-in agent harness exposes today and document any gaps.
- **Accepted image formats**: PNG, JPEG, GIF, and WebP are accepted as standard raster web image formats widely supported by vision models; SVG is excluded to prevent script-injection hazards and inconsistent vision model handling.
- **Default size and count bounds**: Limits of 5 images per message, 10 MB per image, and 20 MB combined per message provide generous headroom for desktop screenshots and architecture diagrams while enforcing bounded payloads; planning may refine these bounds if specific harnesses impose stricter protocol limits.
- **No persistent transcript storage**: Consistent with Studio's constitution, Studio stores session metadata only and does not hoard conversation transcripts or raw image bytes on disk. Live sessions retain sent images in bounded memory for page refreshes and multi-tab viewing, while reopened ended sessions rely on the agent's own history replay.
- **Sandboxed sessions**: Because images travel over the agent session communication channel rather than via local filesystem paths, sandboxed sessions inherit vision support with no additional host filesystem exposure.
