# Feature Specification: Deferred Project Session Spin-Up & Smooth Landing Transition

**Feature Branch**: `022-agent-landing-transition`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "when select project should not auto jump to open project should wait til user submit the first message to agent and agent doing full sping up and has smooth transition from agent landing to project session open view that has right sidebar."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Stage Project Selection on Agent Landing Without Auto-Jumping (Priority: P1)

As a Spec Kit Studio user starting on the Agent landing view (`#/`), when I pick a project or project group in the composer's project selector, I want to stay on the clean Agent landing view instead of being immediately jumped into the open project view with the right-hand sidebar, so I can choose or change my target workspace, write my first prompt, and configure agent options calmly before starting a session.

**Why this priority**: Eliminating the unexpected auto-jump upon project selection is the core behavioral change requested by the user and establishes the foundation for the deferred spin-up and transition flow.

**Independent Test**: Can be fully tested by opening the Agent landing view (`#/`), selecting a project in the composer's project selector, confirming the view remains on `#/` with no right-hand workspace sidebar and no started agent session, switching to another project or project group while preserving a typed draft, and verifying submission becomes enabled only once a workspace and message (or attachment) are ready.

**Acceptance Scenarios**:

1. **Given** a user opens the Agent landing view (`#/`) with no workspace selected, **When** the page loads, **Then** the composer displays the project selector placeholder ("Select a project…") with guidance to choose a project, message submission is disabled, and no right-hand workspace sidebar is visible.
2. **Given** a user is on the Agent landing view (`#/`), **When** they select a project (or project group) from the composer's project selector, **Then** the user stays on the Agent landing view (`#/`), the page URL does not jump to the project page, the right-hand workspace sidebar does not open yet, no agent session is created or started yet, and the composer selector clearly shows the chosen workspace with updated readiness text.
3. **Given** a user has selected a project on the Agent landing view and typed a draft message (or clicked a starter suggestion), **When** they change the composer selector to a different project or project group before submitting, **Then** they remain on the Agent landing view, their typed draft is preserved, workspace-contextual cues (such as starter suggestions, file mention suggestions, and sandbox availability for projects vs. groups) update for the newly chosen workspace, and still no agent session is created.
4. **Given** a user has staged a project or project group on the Agent landing view and entered a non-empty message (or staged valid attachments), **When** they inspect the composer, **Then** the submit control is enabled and ready to launch the agent session upon submission.

---

### User Story 2 - Full Agent Spin-Up on First Message Submission (Priority: P1)

As a Spec Kit Studio user who has selected a project and written my first message on the Agent landing view, I want submitting that message to start the full agent spin-up for the chosen workspace—showing immediate progress feedback and my submitted prompt—and only transition into the open project session view once the agent session is spun up and ready, while recovering cleanly if spin-up fails.

**Why this priority**: Waiting until the first message is submitted and the agent completes full spin-up ensures users never land in a half-initialized or broken project session, and guarantees that their first message, attachments, and agent configuration are faithfully delivered.

**Independent Test**: Can be fully tested by staging a project on `#/`, entering a prompt (optionally with attachments and chosen agent/model/mode/sandbox settings), submitting it, verifying immediate spin-up feedback with duplicate submission prevention, confirming the agent spins up and receives the first prompt before the view transitions into the opened session, and testing a simulated spin-up failure to verify the user stays on the landing view with their draft preserved and an actionable error shown.

**Acceptance Scenarios**:

1. **Given** a user has staged a project or project group and composed a first message on the Agent landing view, **When** they submit the message (by clicking Send or pressing Enter), **Then** duplicate concurrent submissions are blocked, the user's submitted prompt and an accessible agent spin-up progress state appear immediately, and the system initiates full agent session spin-up and first-message delivery for the staged workspace using the user's chosen agent, model, mode, tools, and sandbox settings.
2. **Given** agent spin-up is underway after submitting the first message, **When** the agent finishes spinning up the session and accepts the first prompt, **Then** the selected project (or group) and newly created session become the active workspace session, the page URL updates to that project/group session address, the left navigation sidebar reflects the active project and session, the composer's landing project-picker drawer is dismissed, and the live conversation continues seamlessly without losing the submitted prompt or streaming output.
3. **Given** agent spin-up or initial prompt delivery fails (for example, the selected agent is unavailable, the agent service is unreachable, or the staged workspace was removed), **When** the failure occurs, **Then** the view does not jump to an open project view or open the right-hand sidebar; instead, the user remains on the landing view with a clear actionable error message and their staged workspace, message draft, and staged attachments preserved so they can retry or adjust their selection.
4. **Given** a user clicks a starter suggestion chip on the Agent landing view, **When** the chip is clicked, **Then** the suggestion populates the composer draft without auto-submitting or jumping away from the landing view.

---

### User Story 3 - Smooth Transition from Agent Landing to Project Session Open View with Right Sidebar (Priority: P2)

As a Spec Kit Studio user whose first message has spun up an agent session from the Agent landing view, I want the shift from the centered Agent landing canvas to the open project session view (including the right-hand Spec, Agent & Skills sidebar) to transition smoothly rather than abruptly snapping or flashing, so the workspace feels calm, continuous, and spatially clear.

**Why this priority**: A smooth, flash-free transition directly addresses the user's expectation of moving gracefully from the focused landing view into the full project session layout with its right-hand sidebar.

**Independent Test**: Can be fully tested by submitting a first message from `#/` and observing that once spin-up completes, the right-hand workspace sidebar glides open while the conversation column smoothly reflows without flashing the empty landing screen, remounting the active transcript, or causing horizontal scrollbars; and by verifying that when reduced-motion preferences are enabled, the transition completes cleanly without motion animations.

**Acceptance Scenarios**:

1. **Given** the user submitted their first message from the Agent landing view and the agent has completed full spin-up, **When** the application transitions into the project (or group) session open view, **Then** the right-hand workspace sidebar (Spec, Agent & Skills panel—and Members tab for project groups) smoothly slides/expands into view while the conversation column smoothly reflows beside it, with zero flash back to the empty Agent landing view, zero loss of transcript or streaming state, and zero horizontal overflow.
2. **Given** the transition into the project session open view has finished, **When** the user interacts with the right-hand workspace sidebar, **Then** it is fully interactive (populated with the active project's or group's Specs, Agent, Skills, and Members context, resizable, and collapsible on demand).
3. **Given** a user has reduced-motion preferences enabled in their operating system or browser, **When** the transition from Agent landing to the project session open view occurs, **Then** animated motion is suppressed so the layout settles immediately and cleanly without flicker or visual disruption.

---

### User Story 4 - Preserve Direct Sidebar Navigation and Deep-Link Session Opening (Priority: P3)

As a Spec Kit Studio user opening an existing project, group, or conversation directly from the left navigation sidebar, command palette, or a bookmarked URL, I want those direct navigation actions to open the workspace view immediately as before without being routed through the deferred landing picker.

**Why this priority**: Keeps established navigation and bookmark workflows predictable while scoping the deferred open behavior strictly to the Agent landing composer flow.

**Independent Test**: Can be fully tested by clicking a project or existing session in the left navigation sidebar, selecting a project via the command palette, and opening a direct project or session URL—verifying each opens the corresponding workspace view with its right-hand sidebar immediately.

**Acceptance Scenarios**:

1. **Given** a user is on the Agent landing view (`#/`), **When** they click a project, project group, or existing session in the left navigation sidebar (or pick a project from the command palette), **Then** the application navigates immediately to that workspace view with its right-hand sidebar as usual.
2. **Given** a user refreshes the page or opens a direct link to an active project or group session (e.g., `#/projects/<id>/agent?session=<sessionId>`), **When** the page loads, **Then** it opens directly into that project session view with the right-hand workspace sidebar without showing the Agent landing project picker or replaying the landing transition.

---

### Edge Cases

- **Submitting without a staged project**: Pressing Enter or clicking Send on `#/` before choosing a project MUST keep submission disabled and clearly prompt the user to select a project—never silently falling back to an arbitrary default project.
- **Switching between a Project and a Project Group before submitting**: Because project groups do not support isolated sandbox execution, switching the staged workspace from a project (with sandbox enabled) to a project group MUST immediately update sandbox controls to reflect group limitations while keeping the typed draft intact.
- **Staged attachments across workspace switches**: Switching the staged project or group prior to submitting MUST preserve staged image attachments when the selected agent supports vision, and clear or explain any workspace-incompatible state cleanly.
- **Rapid / duplicate submissions during spin-up**: Pressing Enter repeatedly or clicking Send multiple times while agent spin-up is in progress MUST NOT spawn duplicate sessions or send duplicate copies of the first message.
- **Navigating away during in-flight spin-up**: If the user clicks another project, session, or section in the left navigation sidebar while landing spin-up is still running, the completing spin-up MUST NOT hijack navigation or unexpectedly pull the user back to the previously staged project.
- **Staged workspace deleted or unregistered before submit**: If the staged project or group is no longer available when the user submits, spin-up MUST fail gracefully on the landing view with a clear error message, keep the user's draft intact, and allow selecting another workspace.
- **Zero registered projects or groups**: When no projects or groups exist in Studio yet, the Agent landing view continues to guide the user to register a project without showing a broken or empty selector.
- **Browser Back/Forward history**: After transitioning from `#/` to the opened project session URL, refreshing reloads the live session cleanly, and pressing Back navigates cleanly without causing a redirect loop.
- **Keyboard-only and screen-reader operation**: Choosing or switching a workspace in the composer selector, drafting, submitting via keyboard, hearing spin-up progress or error announcements, and navigating into the opened right-hand sidebar MUST all work without a pointer and without relying on color alone to indicate state.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Selecting a project or project group in the composer's workspace selector on the Agent landing view (`#/`) MUST stage that workspace within the Agent landing view without navigating away, without changing the page URL, without opening the right-hand workspace sidebar, and without creating or starting an agent session.
- **FR-002**: The Agent landing composer's workspace selector MUST clearly display the currently staged project or project group, allow switching to any other available project or project group at any time prior to submission, and update the adjacent status/helper cue to indicate the workspace is ready to start chatting.
- **FR-003**: On the Agent landing view, message submission MUST remain disabled while no workspace is staged (with clear guidance to choose a project first) and MUST become enabled once a workspace is staged and the user has provided a non-empty message or valid staged attachments.
- **FR-004**: Staging or switching the selected project or project group on the Agent landing view before submission MUST preserve the user's typed draft and compatible staged attachments, while updating workspace-contextual landing details (workspace name in the landing prompt, relevant starter suggestions, file mention suggestions, and sandbox availability for projects vs. project groups).
- **FR-005**: Selecting a starter suggestion on the Agent landing view MUST populate the composer draft without auto-submitting or navigating away from the landing view.
- **FR-006**: Submitting the first message on the Agent landing view with a staged workspace MUST guard against duplicate concurrent submissions, immediately display the user's submitted prompt alongside an accessible agent spin-up progress state (communicated with text/status in addition to visual indicators), and perform full agent session spin-up and first-prompt delivery for the staged workspace using the user's selected agent, model, mode, tool, and sandbox options.
- **FR-007**: The system MUST wait for full agent session spin-up (session established and initial prompt accepted) before transitioning from the Agent landing view into the opened project or project group session view.
- **FR-008**: Once agent spin-up completes, the system MUST perform a smooth, visually continuous transition from the Agent landing view into the project (or group) session open view—smoothly revealing the right-hand workspace sidebar (Spec, Agent & Skills panel, plus Members tab for groups) and smoothly reflowing the conversation column—with no flash of the empty Agent landing view, no loss of the submitted message or streaming response, and no horizontal overflow.
- **FR-009**: Completing the transition into the project (or group) session open view MUST update the page URL to the active project/group session address, update left-sidebar selection to reflect the active project/group and session, and dismiss the landing composer's workspace-selection drawer so the composer operates as an active session composer.
- **FR-010**: If agent spin-up or first-prompt delivery fails, the system MUST NOT transition into an open project view or reveal the right-hand workspace sidebar; it MUST remain on the landing flow, display an actionable error message, and preserve the user's staged workspace, message draft, and staged attachments for retry or adjustment.
- **FR-011**: If the user explicitly navigates to another route while a landing spin-up is in flight, the pending landing transition MUST be cancelled for navigation purposes so it does not hijack the user's new view when the background request finishes.
- **FR-012**: The transition from the Agent landing view to the project session open view (including the right-hand sidebar entrance and layout reflow) MUST honor user reduced-motion preferences by suppressing decorative motion animations while maintaining layout continuity.
- **FR-013**: Direct navigation to a project, project group, or existing session via the left navigation sidebar, command palette, or direct URL MUST continue opening that workspace view and its right-hand sidebar immediately without going through the deferred landing flow.
- **FR-014**: The staging, spin-up, error recovery, and transition experience MUST satisfy WCAG AA accessibility requirements, including full keyboard operability, semantic landmarks and labels, accessible status announcements for spin-up progress and failures, and state cues that never rely on color alone.

### Key Entities

- **Staged Workspace Selection**: Transient landing-page selection capturing the target workspace kind (`project` or `group`) and workspace identifier chosen in the Agent landing composer prior to session creation; freely changeable without mutating routes or launching an agent.
- **Landing Spin-Up Lifecycle**: Ordered user-visible progression for launching a session from the Agent landing view (`awaiting_workspace` -> `workspace_staged` -> `spinning_up` -> `transitioning` -> `session_open`), with a recoverable error path returning cleanly from `spinning_up` to `workspace_staged` with draft and attachments preserved.
- **Project Session Open View**: The active conversation view for a bound project or project group session, combining the live conversation transcript, active-session composer, updated route and left-navigation state, and the collapsible right-hand workspace sidebar (Spec, Agent & Skills—plus Members for groups).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of project or group selections made in the Agent landing composer keep the user on `#/` until first-message submission—producing 0 premature route navigations, 0 premature right-sidebar opens, and 0 premature agent sessions before submit.
- **SC-002**: 100% of user-typed drafts are preserved when staging a workspace or switching between projects and project groups on the Agent landing view prior to submission.
- **SC-003**: Users receive visible and accessible confirmation of submission and active agent spin-up within 150 ms of submitting their first message, with 0 duplicate sessions created under rapid repeated submission attempts.
- **SC-004**: Following full agent spin-up, the transition from Agent landing to the project session open view (including right-hand sidebar reveal and conversation column reflow) completes smoothly within 200–400 ms (or instantaneously when reduced motion is enabled), with 0 flashes of the empty landing view and 0 lost or duplicated messages in the conversation transcript.
- **SC-005**: Across 100% of simulated spin-up failures (unavailable agent, agent service error, or removed workspace), the user remains on the landing view with no broken right-hand sidebar opened, receives a clear actionable error message, and retains their staged workspace, message draft, and attachments to retry immediately.

## Assumptions

- The deferred project-opening flow applies specifically to selecting a project or project group in the composer selector on the Agent landing view (`#/`). Clicking a project, group, or existing session directly in the left navigation sidebar or command palette remains an explicit navigation action that opens that workspace immediately.
- Both individual Spec Kit projects and Project Groups offered in the Agent landing composer selector follow this same deferred staging, full spin-up, and smooth transition flow.
- When transitioning into a newly opened project or group session from the Agent landing view, the right-hand workspace sidebar opens in its expanded state by default so the user sees the full project session view with right sidebar as requested, and remains resizable and collapsible thereafter.
- Pre-existing agent configuration capabilities (harness selection, model/mode/reasoning options, Spec Kit tools toggle, sandbox toggle for projects, and image attachments) continue to work on the landing view and are applied verbatim to the session spun up on first-message submission.
- Refreshing the browser after the transition completes reloads the active project or group session directly from its updated URL without replaying the landing-to-session transition.
