# Feature Specification: Project Groups (Virtual Monorepo Workspaces)

**Feature Branch**: `008-project-groups`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "I want to have group project together by group root folder can optional own the .specify spec and group are folder in speckit-studio in the same location as database live so group can let agent perform task such tools use, and group need other project folder that mean we can let group create symlink to that project. and each project can have its own .specify spec if needed. the is like visual monorepo like but group have it own folder with sub symlink project so agent can modify those sub project within group."

## Clarifications

### Session 2026-12-03

- Q: Which local folders can be linked into a Project Group, and how should grouped projects appear relative to the top-level Projects list? → A: Option C — Allow linking any local folder (with or without `.specify/`) alongside already-registered Spec Kit projects, and hide projects that belong to a group from the top-level ungrouped Projects list so every project appears cleanly under either its Group(s) or Ungrouped.
- Q: How should a user turn on optional `.specify` specifications inside a Project Group's root folder? → A: Option A — Provide an optional toggle at group creation and an on-demand action later that initializes `.specify/` using Spec Kit's standard initialization workflow so full Spec Kit templates, scripts, and SDD phase workflows work immediately.
- Q: How should Docker Sandbox agent sessions behave for Project Groups in v1? → A: Sandbox mode is not supported for Project Groups at this time — support Host-mode agent sessions only in v1, and fail closed with a clear explanation if sandboxed execution is requested for a group (never silently falling back to unsandboxed execution).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create a Project Group & Link Member Projects (Priority: P1)

A developer working across several related repositories (such as a frontend app, a backend service, and a shared library) creates a **Project Group** in Spec Kit Studio. Studio creates a dedicated managed root folder for that group inside Studio's local data directory (alongside where Studio stores its local database). The user then links existing local project folders into the group; for each linked project, Studio creates a subdirectory symlink inside the group's root folder pointing to that project's real directory on disk. The result behaves like a virtual monorepo without moving or copying any of the user's real repositories.

**Why this priority**: Forming a managed group root directory populated with symlinks to real project folders is the foundational capability that makes cross-project organization and agent workflows possible.

**Independent Test**: Create a new group, link two separate local project folders into it, verify that Studio creates the group folder inside Studio's local data area with one symlink per linked project pointing to each target directory, verify the group and its members persist across restarts, and verify that unlinking a project removes only the symlink without touching the original project folder.

**Acceptance Scenarios**:

1. **Given** a user in Spec Kit Studio, **When** they create a new Project Group with a name (e.g., `commerce-platform`), **Then** Studio creates a dedicated group workspace folder inside Studio's local data area (co-located with Studio's local database) and displays the new group in Studio's navigation.
2. **Given** an existing Project Group, **When** the user adds any existing local project folder (either an already-registered Spec Kit project or any local folder without `.specify/`) with a default or custom alias name, **Then** Studio creates a subdirectory symlink inside the group root (`<group-root>/<alias> -> <project-path>`), displays that project nested under the group, and hides it from the top-level ungrouped Projects list so it does not duplicate in navigation.
3. **Given** a group with linked member projects, **When** the user removes a member project from the group, **Then** Studio removes only the symlink inside the group folder and updates the group membership while leaving the original project folder and all its files completely untouched (and if the removed member was a registered Spec Kit project belonging to no other groups, it reappears in the ungrouped Projects list).
4. **Given** a user attempts to add a project whose default folder name collides with an existing entry or symlink in the group root, **When** the user links the project, **Then** Studio detects the collision and prompts for (or validates) a distinct alias name instead of overwriting an existing entry.

---

### User Story 2 - Run an Agent Across All Linked Sub-Projects in a Group (Priority: P1)

A developer opens a Project Group and starts an agent session scoped to the group's root folder. Because the group root is a real directory containing subdirectory symlinks to every linked member project, the coding agent can search, read, edit, run tools, and coordinate multi-repository changes across all linked sub-projects from a single conversation.

**Why this priority**: Letting an agent work across multiple related repositories as a single workspace is the core reason a group needs a real managed folder with symlinks rather than being a purely visual tag or label.

**Independent Test**: Start an agent session targeting a Project Group with two linked sub-projects, ask the agent to inspect files in both sub-projects and make an edit in one of them, and verify that the edits land in the real target repository on disk while Studio's safety boundaries prevent access to unrelated folders outside the group and its linked members.

**Acceptance Scenarios**:

1. **Given** a Project Group with two linked member projects (`api` and `web`), **When** the user launches an agent session on the group, **Then** the agent runs with the group's root folder as its working directory and can discover, read, and modify files inside both `api/` and `web/`.
2. **Given** an agent running inside a Project Group workspace, **When** the agent edits a file through a member symlink (e.g., `web/README.md`), **Then** the change is written directly to the real linked project directory on disk.
3. **Given** a Project Group with linked member projects, **When** a user or tool attempts to traverse a symlink that was not explicitly registered as a member of the group or attempts path traversal outside the group root and its linked member directories, **Then** Studio rejects the access with a clear security error.
4. **Given** an agent session created for a Project Group, **When** the user closes and reopens Studio, **Then** the group's session history remains associated with that group and can be resumed like any project session.
5. **Given** a user viewing or attempting to launch an agent session on a Project Group, **When** sandboxed execution (Docker Sandbox) is requested or selected, **Then** Studio clearly communicates that sandboxed execution is not supported for Project Groups yet and fails closed without falling back to an unsandboxed session.

---

### User Story 3 - Optional Group-Level `.specify` Specifications Alongside Per-Project `.specify` Specs (Priority: P2)

A developer wants flexibility in where specifications live: a Project Group can optionally own its own `.specify` specification workspace for cross-project architecture, constitutions, and multi-repo feature specs, while each linked member project can independently own (or omit) its own `.specify` specifications. Users can seamlessly view and work with the group's own specs (when enabled) as well as drill into any member project's individual specs without the two interfering with each other.

**Why this priority**: Supporting optional `.specify` at both the group level and the individual sub-project level allows teams to coordinate cross-cutting specs at the group root while preserving autonomous per-repo specs where needed.

**Independent Test**: Create a group without `.specify` and confirm it works for grouping and agent sessions; then enable `.specify` on the group root and verify group-level specs, features, and tasks work independently of a linked member project that also has its own `.specify` directory and features.

**Acceptance Scenarios**:

1. **Given** a newly created Project Group without a `.specify` directory, **When** the user opens the group, **Then** Studio clearly shows that group-level Spec Kit specifications are not yet enabled, while still providing full access to the group's linked projects and agent sessions.
2. **Given** a user creating a new Project Group or viewing an existing Project Group without `.specify`, **When** the user enables the optional `.specify` toggle at creation or triggers the on-demand initialization action later, **Then** Studio runs Spec Kit's standard initialization workflow inside the group root so the group immediately gains a complete `.specify` workspace (templates, scripts, constitution, features, specs, plans, tasks, and document editing) scoped to the group root.
3. **Given** a Project Group that owns a `.specify` directory and contains Member A (which has its own `.specify` directory) and Member B (which has no `.specify` directory), **When** the user views the group, **Then** Studio clearly distinguishes the group's own specifications from Member A's specifications, allows opening Member A's own Spec Kit workspace independently, and shows Member B as a linked code repository without requiring it to have `.specify`.
4. **Given** an agent session running in a Project Group where both the group and a member project own `.specify` directories, **When** the user asks the agent to reference or update specs in either the group root or a specific member project, **Then** both specification trees are reachable from the group workspace without colliding.

---

### User Story 4 - Manage Group Lifecycle, Health & Safe Deletion (Priority: P3)

A developer renames a group, updates a member's symlink alias, detects when an external linked project has been moved or deleted on disk (broken symlink), repairs or unlinks stale members, or deletes a group cleanly without risking data loss in any linked project repository.

**Why this priority**: Because symlinks point to user-managed directories outside Studio's control, resilient health detection and safe cleanup prevent broken workspaces and accidental data loss over time.

**Independent Test**: Move or delete a linked target directory on disk and verify Studio reports the broken link without crashing the group; repair or unlink it; then delete a group containing both symlinks and group-owned files and verify explicit confirmation is required and no linked external repository is modified or deleted.

**Acceptance Scenarios**:

1. **Given** a Project Group whose linked project folder was moved or deleted externally on disk, **When** the user views the group or opens its workspace, **Then** Studio flags that member with a clear "Missing target" / broken-link status (using both visual indicator and text) and offers actions to relink to a new path or remove the broken link, while keeping the rest of the group usable.
2. **Given** a user requests to delete a Project Group, **When** the deletion dialog appears, **Then** Studio explicitly clarifies that linked external project folders will NOT be deleted, warns clearly if the group root contains group-owned files (such as a group `.specify` directory or user-created notes), and requires explicit confirmation before deleting the group folder and its symlinks.
3. **Given** a Project Group whose managed root folder is missing a previously registered member symlink (for example, removed externally), **When** the user opens or reconciles the group, **Then** Studio detects the drift and lets the user repair/recreate the symlink or remove the member entry cleanly.

---

### Edge Cases

- **Cyclic or nested symlinks**: What happens if a user tries to link a group's own root folder, a parent directory containing Studio's data directory, or another group folder into a group? Studio MUST detect and reject self-referential, ancestor, or nested-group links to prevent infinite directory recursion by agents or file watchers.
- **Duplicate link to the same target**: What happens if a user tries to link the exact same target project folder twice into the same group? Studio MUST reject duplicate links to the same canonical target path within a single group and explain which alias already points to it.
- **Same project in multiple groups**: What happens if a user links the same project folder (e.g., `shared-ui`) into two different groups (`storefront` and `admin`)? Both groups hold independent symlinks to the same target directory; removing the link from one group has no effect on the other group or the target directory.
- **Invalid or unsafe alias names**: What happens if a user supplies an alias containing path separators (`/`, `\`), parent traversal (`..`), reserved names (`.`, `.specify`, `specs`), leading dots, or OS-illegal characters? Studio MUST reject the alias with an actionable validation error before creating any symlink.
- **Group root contains non-symlink files**: What happens if an agent or user creates shared documentation, scripts, or `.specify/` files directly inside the group root alongside member symlinks? Unlinking a member only removes that member's symlink; deleting the entire group warns specifically about group-owned content and requires explicit confirmation before removing the group directory.
- **Read-only mode**: What happens when Studio is running in read-only mode? Users can inspect groups, their linked member lists, link health status, and group/member specs, while creating, modifying, linking, unlinking, initializing, or deleting groups is blocked with a clear read-only error.
- **External project folder becomes unreadable**: What happens when filesystem permissions on a linked project folder are revoked? Studio reports the member as inaccessible without exposing sensitive host details or crashing group listing.
- **Platform symlink permissions**: What happens if the host OS restricts symlink creation (for example, on environments where symlink privileges are disabled)? Studio MUST surface an explicit, actionable error explaining why the link could not be created rather than silently copying files or leaving half-created state.
- **Group `.specify` initialization failure**: What happens if initializing `.specify/` in a group root fails (for example, the Spec Kit tool is unavailable, offline, or times out)? Studio MUST surface a clear, actionable error with retry guidance, leave the group and all existing member symlinks intact, and avoid leaving the group stuck in a broken state.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST allow users to create, list, view, rename, and delete **Project Groups**, where each group has a unique identifier, a display name, optional description, lifecycle timestamps, and a dedicated managed root directory on disk.
- **FR-002**: System MUST store each Project Group's managed root directory inside Spec Kit Studio's local state/data directory alongside where Studio's local database resides (using owner-only directory permissions), so every group has a real filesystem workspace directory without requiring users to manually organize a physical monorepo folder.
- **FR-003**: System MUST allow users to link existing local project directories into a Project Group by creating a subdirectory symlink inside the group's root folder (`<group-root>/<alias> -> <canonical-target-path>`) and persisting the member relationship.
- **FR-004**: System MUST allow linking both already-registered Spec Kit projects and arbitrary local directories (with or without `.specify/`) into a Project Group; projects that belong to one or more groups MUST appear under each group they belong to and MUST be hidden from the top-level ungrouped Projects list (returning to the ungrouped Projects list only if unlinked from all groups while still registered as a standalone Spec Kit project).
- **FR-005**: System MUST support optional `.specify` specifications at both levels independently: a Project Group MUST be usable with or without its own `.specify` directory at the group root, AND each linked member project MUST be usable within the group whether or not that member project owns its own `.specify` directory.
- **FR-006**: System MUST allow enabling group-level `.specify` specifications via an optional toggle during group creation and via an on-demand initialization action on any group without `.specify`, executing Spec Kit's standard initialization workflow inside the group's managed root folder so full templates, scripts, and SDD phase workflows are immediately available.
- **FR-007**: When a Project Group owns a `.specify` directory at its root, the system MUST expose Spec Kit specification capabilities (constitution, features, specs, plans, tasks, checklists, and document editing) scoped to the group root, independently of any linked member project's `.specify` directory.
- **FR-008**: When a linked member project owns its own `.specify` directory, the system MUST allow users to view and navigate to that member project's own specification workspace without confusing its specs with the group's specs.
- **FR-009**: System MUST allow users to launch and resume host-mode coding agent sessions scoped to a Project Group's root directory so the agent can discover, read, edit, and run tools across all linked member sub-projects within the group workspace.
- **FR-010**: System MUST NOT support Docker Sandbox execution for Project Groups in v1: sandbox controls MUST indicate that sandbox mode is unavailable for groups, and any request to start a sandboxed agent session on a Project Group MUST fail closed with an explicit error explaining that sandboxed group sessions are not supported yet (never silently falling back to unsandboxed host execution).
- **FR-011**: System MUST enforce strict workspace path boundaries for Project Groups: Studio-managed operations within a group MUST permit traversal across explicitly registered member symlinks to their registered target directories, while rejecting arbitrary/unregistered symlinks, ancestor or nested-group cycles, and path traversal outside the group root and its declared member roots.
- **FR-012**: System MUST validate every member symlink alias to prevent path traversal, collisions with existing entries or reserved names (such as `.specify`, `specs`, `.`, `..`), and duplicate links to the same canonical target directory within the same group.
- **FR-013**: System MUST allow the same project directory to be linked into multiple Project Groups simultaneously via independent symlinks without interfering with one another.
- **FR-014**: System MUST allow users to unlink a member project from a group and MUST guarantee that unlinking removes only the symlink inside the group folder and never modifies or deletes files inside the real target project directory.
- **FR-015**: System MUST require explicit user confirmation before deleting a Project Group, MUST clearly disclose any group-owned files (including a group `.specify` directory) that will be deleted, and MUST guarantee that deleting a group removes only the group's managed directory and symlinks while never deleting or modifying any linked external project directory.
- **FR-016**: System MUST continuously detect and surface member link health (valid, missing target / broken symlink, missing symlink on disk, inaccessible target) using both semantic visual indicators and accessible text (never color alone), and provide recovery actions to relink, repair, or remove unhealthy links.
- **FR-017**: System MUST allow users to add, browse, and select member project folders using Studio's existing folder-selection and project-picking flows, and MUST support keyboard navigation and WCAG AA accessibility across all group management views.
- **FR-018**: System MUST record structured audit entries for security-relevant group lifecycle events (group created, group deleted, member linked, member unlinked, group `.specify` initialized) without logging sensitive file contents or credentials.
- **FR-019**: System MUST respect read-only mode by permitting inspection of groups, member health, and specifications while blocking all group mutations (create, rename, delete, link, unlink, repair, initialize).

### Key Entities

- **Project Group**: A Studio-managed virtual monorepo workspace with a unique ID, display name, optional description, managed root directory path (located inside Studio's local state/data area), optional `.specify` specification status, and creation/update timestamps.
- **Group Member Link**: An association between a Project Group and a target project directory, consisting of an alias (the symlink directory name inside the group root), the canonical target directory path on disk, optional reference to an existing registered Studio project, whether the target currently owns a `.specify` directory, and current link health status (`healthy`, `broken_target`, `missing_link`, `inaccessible`).
- **Group Agent Session**: An agent conversation session whose working workspace is a Project Group's root directory, giving the agent unified tool access to both the group root (including any group-level `.specify`) and all linked member sub-projects.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Users can create a Project Group and link 3 existing local project folders into it in under 60 seconds without moving, copying, or reconfiguring any of the underlying repositories.
- **SC-002**: An agent session started on a Project Group can read and edit files across at least 3 distinct linked sub-projects in a single task, with 100% of file edits persisting directly in the respective target project directories on disk.
- **SC-003**: 100% of member unlink and group deletion operations leave all linked external project directories completely intact (zero files modified or deleted in any linked target directory).
- **SC-004**: 100% of invalid or unsafe link attempts (self-links, nested group cycles, duplicate targets, reserved/traversal aliases, or unregistered symlinks escaping the group boundary) are blocked before filesystem mutation with a clear, actionable error message.
- **SC-005**: Users can independently inspect and manage specifications in a group-level `.specify` workspace and in each linked member project's own `.specify` workspace without cross-contamination between group features and member features.
- **SC-006**: When a linked project directory is moved or deleted externally, Studio surfaces the broken link status within 1 page load or refresh and allows the user to relink or remove it in 2 clicks or fewer without losing access to healthy members of the group.

## Assumptions

- **Managed storage location**: Group workspace directories live in a dedicated subdirectory (e.g., `groups/<group-id>`) inside Studio's configured local state/data directory alongside Studio's local database, so moving or configuring the Studio data directory automatically keeps group workspaces co-located with Studio's persisted state.
- **Multi-group membership**: A single local project directory may be linked into more than one Project Group (for example, a shared library used by two different product stacks).
- **No automatic file copying**: Linking a project always uses a filesystem symbolic link (never copies or mirrors source files), so git history, branches, IDEs, and external tools continue to operate on the single canonical repository on disk.
- **Git independence**: Each linked sub-project retains its own independent version control repository; Studio does not require the group root itself to be a git repository (though users or tools may initialize one if desired).
- **Host platform support**: Primary target environments are macOS and Linux (where standard directory symlinks work without elevated privileges); environments with restricted symlink permissions receive an explicit error rather than silent fallback to file copies.
- **Flat member links**: Member links live as direct subdirectories of the group root (`<group-root>/<alias>`), keeping workspace paths predictable, flat, and unambiguous for both humans and coding agents.
