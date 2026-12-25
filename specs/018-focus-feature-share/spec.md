# Feature Specification: Read-Only Feature Share Mode in Project Focus

**Feature Branch**: `018-focus-feature-share`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "let explore to build share mode of project focus mode as ready only with uquie hash link with specific feature of a project."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create and Copy a Unique Read-Only Feature Share Link (Priority: P1)

A project owner working inside Project Focus Mode on a specific feature wants to share that feature's specifications, plan, and task progress with a stakeholder (such as a product manager, designer, client, or reviewer) without granting them access to the rest of the workspace or editing capabilities. From Focus Mode, the owner generates a unique, unguessable share link scoped strictly to the currently selected project and feature, and copies it to share externally.

**Why this priority**: Generating a scoped, unique share link is the entry point for the entire sharing workflow; without it, no stakeholder can be invited to review a feature.

**Independent Test**: Can be fully tested by opening any project feature in Focus Mode, invoking the Share action, generating a unique share link, confirming a copyable URL containing an unguessable hash token is presented, and confirming the link is persisted so it remains listed after reloading the workspace.

**Acceptance Scenarios**:

1. **Given** an authenticated user viewing a specific feature inside Project Focus Mode, **When** the user opens the Share control and creates a share link for that feature (optionally setting a label and/or expiration duration), **Then** the system creates a unique, unguessable share link bound exclusively to that project and feature and displays it with a one-click copy action.
2. **Given** a share link is created for Feature A of Project X, **When** a second share link is created for Feature B of Project X (or a new link is created for Feature A), **Then** each link receives its own distinct, unpredictable hash identifier that cannot be guessed from project names, feature names, or sequence numbers.
3. **Given** a user viewing a project with no feature selected or in a context without an active feature, **When** the user looks for the feature share control, **Then** creating a feature share link is unavailable with a clear explanation that a specific feature must be selected first.

---

### User Story 2 - Browse a Shared Feature in Read-Only Focus Mode (Priority: P1)

A stakeholder who receives a unique feature share link opens it in their browser to review the feature's specification documents, headings outline, and task completion progress. They experience a clean, read-only Focus Mode interface scoped exclusively to that single feature, with no ability to modify files, invoke AI agents, switch features, or discover other projects in the workspace.

**Why this priority**: Delivering the read-only stakeholder reading experience is the core end-user value of the feature. Together with User Story 1, it forms a complete, demonstrable MVP.

**Independent Test**: Can be fully tested by opening a valid share link in a fresh browser session with no workspace credentials, verifying that the feature's documents, outline, and task checklist render in read-only Focus Mode, and confirming that all editing, agent, project-switching, and cross-feature navigation actions are unavailable both in the interface and when attempting to request resources outside the shared feature.

**Acceptance Scenarios**:

1. **Given** a valid active share link for Feature A of Project X, **When** a recipient opens the link in a browser, **Then** the application opens directly into a read-only Focus Mode displaying Feature A's primary document (defaulting to the feature specification when present, otherwise the first available feature document) without prompting for workspace setup or editing credentials.
2. **Given** a recipient viewing a shared feature in read-only Focus Mode, **When** they browse the left Document Navigator, top artifact tabs, and right sidebar, **Then** they can switch between documents belonging to the shared feature, inspect the rendered Markdown, navigate via the Outline panel, view task completion status in the Tasks panel, toggle Zen mode, collapse or expand panels, and switch between light and dark color modes.
3. **Given** a recipient viewing a shared feature in read-only Focus Mode, **When** they inspect the workspace chrome, **Then** a clear read-only shared badge/indicator is visible, and all mutating or out-of-scope controls (Write/Split editor modes, Save, Create Feature, Create File, Feature Switcher, Back to Project List, Settings, and AI Agent chat) are hidden or inaccessible.
4. **Given** a recipient viewing a shared feature, **When** they attempt to access another feature, another project, workspace configuration/hooks, bug/idea folders outside the feature, or any editing/agent capability using the share token, **Then** the system denies access and never exposes out-of-scope filenames, content, or project metadata.

---

### User Story 3 - Revoke and Manage Active Feature Share Links (Priority: P2)

After a review cycle concludes—or if a link was accidentally sent to the wrong audience—the project owner wants to see which share links currently exist for a feature, check when they were created (and when they expire, if applicable), and revoke any link immediately so it can no longer be used.

**Why this priority**: Revocation is essential for safe external sharing and lifecycle hygiene, ensuring owners retain full control over who can view their specifications over time.

**Independent Test**: Can be fully tested by creating a share link, confirming a recipient can open it, revoking the link from the Share management dialog in Focus Mode, and verifying that reloading or reopening the link immediately shows an unavailable/revoked screen and refuses document reads.

**Acceptance Scenarios**:

1. **Given** one or more share links exist for the current feature, **When** the owner opens the Share dialog in Project Focus Mode, **Then** the owner sees a list of share links for that feature showing their label or truncated identifier, creation time, status (active, expired, or revoked), and actions to copy or revoke active links.
2. **Given** an active share link that a recipient can currently view, **When** the owner revokes that link and confirms the action, **Then** the link is immediately invalidated so any subsequent load or document fetch with that hash fails with an unavailable message.
3. **Given** a revoked or expired share link, **When** the owner wants to share the feature again later, **Then** the owner can generate a brand-new share link with a fresh unique hash rather than silently reactivating the compromised hash.

---

### User Story 4 - Deep-Link to a Specific Document Inside a Shared Feature (Priority: P3)

While reviewing a shared feature, a stakeholder finds a specific artifact (such as the implementation plan or an API contract document) and wants to copy the browser URL so another reviewer opens that exact document directly inside the same shared read-only view.

**Why this priority**: Improves reviewer collaboration once core sharing and revocation work, without blocking the initial MVP.

**Independent Test**: Can be fully tested by opening a shared feature link, navigating to a secondary document (such as `plan.md` or a nested contract file), copying the resulting URL from the address bar, opening it in a new tab, and verifying that exact document loads immediately while remaining strictly scoped to the shared feature.

**Acceptance Scenarios**:

1. **Given** a recipient browsing a shared feature in read-only Focus Mode, **When** they select a specific file within the shared feature (e.g., `plan.md` or `contracts/api.md`), **Then** the browser URL updates to include that document selection alongside the unique share hash.
2. **Given** a shared URL pointing to a specific file inside the shared feature, **When** another user opens that URL directly, **Then** read-only Focus Mode loads and opens that exact file immediately.
3. **Given** a shared URL whose document parameter references a missing file or a path traversal attempt outside the shared feature, **When** opened, **Then** the system rejects the invalid path safely and either displays a clear "document not found" notice or falls back to the feature's default document without revealing any outside paths.

---

### Edge Cases

- **Invalid, unknown, expired, or revoked share hash**: Opening a link with a malformed, non-existent, expired, or revoked hash displays a clear, uniform "This shared view is unavailable or has expired" screen without leaking whether the hash previously existed, or which project/feature it belonged to.
- **Underlying project unregistered or feature deleted**: If a project is unregistered or the shared feature directory is removed after a share link was created, opening the share link fails gracefully with an unavailable message rather than an unhandled error.
- **Empty feature or missing `spec.md`**: If the shared feature contains files other than `spec.md`, the shared view opens the first available readable file; if the feature directory currently has no files, the shared view displays a clear empty state within the read-only layout.
- **Nested feature files and non-Markdown documents**: Features often contain nested directories (such as `contracts/`, `checklists/`) and non-Markdown text files (such as YAML or JSON contracts). The navigator and reader MUST render nested feature files cleanly in read-only format while gracefully disabling Markdown-only features (such as the heading Outline) for non-Markdown files.
- **Path traversal and encoded path manipulation**: Crafted document paths (such as `../other-feature/spec.md`, absolute paths, or symlink escapes) MUST be rejected and never return content outside the shared feature's allowed boundary.
- **Workspace running in global read-only mode**: When the host Studio instance itself is in global read-only mode, existing active share links continue to work for viewing, while creating or revoking share links is appropriately disabled with an explanatory message.
- **Concurrent updates while browsing**: If an owner edits a feature file or revokes a link while a recipient has the shared view open, reloading the document or switching files reflects the latest saved feature content or transitions cleanly to the revoked/unavailable screen.
- **Keyboard accessibility and responsive viewing**: Shared readers using keyboard navigation or smaller viewports MUST be able to read documents, toggle panels, switch between artifacts, and inspect the outline without trapped focus or broken layouts.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST allow an authenticated workspace user in Project Focus Mode to create a unique share link scoped to a single specific feature of a specific project.
- **FR-002**: System MUST generate each share link using a high-entropy, cryptographically unguessable unique hash identifier that reveals no project identifier, feature name, file path, or sequential count.
- **FR-003**: System MUST present the generated share link as a copyable browser URL (including an optional human-readable label set by the creator) and allow one-click copying to the clipboard with confirmation feedback.
- **FR-004**: System MUST serve shared feature links as a live read-only view that reflects the current saved files and task progress of the shared feature whenever a recipient opens the link, switches documents, or triggers a reload.
- **FR-005**: System MUST allow any recipient holding an active, unexpired unique share hash link to view the shared feature without signing in or supplying workspace credentials, while allowing the owner to optionally configure an expiration duration (such as 24 hours, 7 days, 30 days, or no expiration) at creation time and revoke the link at any time.
- **FR-006**: System MUST scope readable content for a share link strictly to files residing within the single shared feature directory (such as `spec.md`, `plan.md`, `tasks.md`, `research.md`, `data-model.md`, `quickstart.md`, `contracts/*`, and `checklists/*`), and MUST NEVER expose `constitution.md`, `extensions.yml`, bug folders, idea assessments, other features, or other projects.
- **FR-007**: System MUST render the shared view as a read-only Project Focus Mode experience preserving core reading capabilities: document navigation scoped exclusively to the shared feature's files, feature artifact tabs (`Spec`, `Plan`, `Tasks`, without `Constitution`), rendered Markdown viewing, heading Outline navigation, feature Tasks progress inspection, document reload, Zen mode, panel collapsing/resizing, and light/dark theme switching.
- **FR-008**: System MUST visibly indicate that the viewer is in a read-only shared mode (showing the shared feature context without exposing sensitive host paths or unrelated workspace details) and MUST hide or remove all write, creation, workspace-navigation, settings, and AI agent controls.
- **FR-009**: System MUST enforce strict read-only and single-feature isolation at the server/data boundary—not merely by hiding interface controls—so a share hash can NEVER modify files, trigger workflows/jobs, interact with AI agents, list other projects or features, or read files outside its authorized scope.
- **FR-010**: System MUST prevent exposing raw share hashes in logs, error messages, or audit records, and MUST protect stored share link records with owner-restricted access so share credentials cannot be harvested by unauthorized users.
- **FR-011**: System MUST allow authenticated owners to list share links created for a feature (showing metadata such as optional label, creation timestamp, expiration status, and active/revoked status) and immediately revoke any active share link.
- **FR-012**: System MUST require explicit user confirmation before revoking an active share link and MUST immediately invalidate the link upon confirmation so subsequent requests fail closed.
- **FR-013**: System MUST record security audit events whenever a share link is created, revoked, or rejected due to invalid/expired/revoked access, capturing timestamp, actor/key identity (when applicable), project and feature identifiers, share record identifier, and outcome without logging raw share hashes.
- **FR-014**: System MUST display a clear, uniform unavailable state when a viewer opens an invalid, unknown, expired, or revoked share link, without disclosing whether the project, feature, or link previously existed.
- **FR-015**: System MUST support deep-linking to a specific document within the shared feature so updating the active document updates the browser URL and reloading or sharing that URL reopens the same document within the read-only shared view.
- **FR-016**: System MUST validate all document paths requested through a share link against traversal sequences, absolute paths, and symlink escapes, rejecting out-of-scope paths safely.

### Key Entities *(include if feature involves data)*

- **Feature Share Link**: A persisted authorization record binding a unique unguessable share hash to a single target project and a single target feature. Tracks record identifier, optional creator-supplied label, creation timestamp, last-updated timestamp, optional expiration timestamp, revocation timestamp, creator identity, and lifecycle status (`active`, `expired`, `revoked`).
- **Shared Feature Context**: The read-only projection returned to a validated share link recipient, containing the display name of the project (without host filesystem paths), the shared feature identifier, the list of readable documents within the share's authorized scope, and parsed task checklist progress for that feature.
- **Shared Document**: A single readable artifact (Markdown or plain text/structured contract file) within the shared feature context, served strictly read-only with its relative path and content.
- **Share Audit Entry**: An append-only record of share lifecycle and access-denial events (creation, revocation, unauthorized/expired access attempt) linking timestamp, share record identifier, target project/feature, actor identity (for management actions), and outcome.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An authenticated user in Project Focus Mode can create and copy a unique read-only share link for the active feature in under 15 seconds (3 or fewer user interactions).
- **SC-002**: A recipient opening a valid share link reaches a readable, rendered feature document in read-only Focus Mode in under 2 seconds on a standard connection, with zero configuration steps required.
- **SC-003**: 100% of out-of-scope access attempts using a share hash (attempting to edit documents, run agents, switch features, read other projects, or traverse outside the shared feature directory) are blocked at the server boundary.
- **SC-004**: Revoking an active share link takes effect immediately, with 100% of subsequent view or document-fetch attempts returning the unavailable state within 1 second of revocation confirmation.
- **SC-005**: Opening an invalid, revoked, or expired share link never leaks project existence, feature existence, host filesystem paths, or raw workspace tokens in the user interface or error responses.
- **SC-006**: 90% of first-time external reviewers can locate the specification, plan, and task progress of a shared feature on their first visit without instructions or assistance.

## Assumptions

- **Target users**: Creators are authenticated Spec Kit Studio users working in Project Focus Mode; recipients are collaborators or stakeholders with browser access to the Studio web interface URL.
- **Network reachability**: Recipients can reach the Studio instance's web URL (e.g., on a team network, tunnel, or cloud deployment); local-only `127.0.0.1` setups naturally restrict share links to the same machine until deployed or tunneled.
- **Feature-only initial scope**: Sharing is scoped to a single feature of a regular registered project in Project Focus Mode; sharing entire projects, Project Groups, ERD Schema Designer projects, or AI agent transcripts is out of scope for this iteration.
- **No external collaboration mutations**: Commenting, annotations, inline suggestions, or task toggling by read-only recipients are out of scope for v1; the shared view is strictly read-only.
- **Hash-based client routing**: The existing client application uses hash-based routes; the unique share link format will integrate cleanly with the application's routing model while keeping the unique hash token unguessable and easy to copy.
- **Existing authentication & audit infrastructure**: Authenticated owner actions (creating, listing, revoking share links) reuse Studio's existing API-key authentication and audit logging patterns.
