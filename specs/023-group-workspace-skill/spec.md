# Feature Specification: Project Group Workspace Agent Skill

**Feature Branch**: `023-group-workspace-skill`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "rework on group feature to have agent skill of teaching agent that every member linked project are symlink and teaching agent to browse file correctly and open shell script and run command correctly if needed."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Automatic Group Workspace Skill Provisioning & Symlink Awareness (Priority: P1)

A developer creates a Project Group (or opens an existing Project Group) and links multiple local project repositories into it. Spec Kit Studio automatically provisions and maintains a dedicated **Group Workspace Agent Skill** for that group so that whenever a coding agent starts a session in the group workspace, the agent is immediately taught the structure of the workspace: the group root is a Studio-managed virtual workspace, every linked member folder inside it is a symbolic link pointing to an independent external project directory on disk, and an always-current member inventory maps each member alias to its real target location, specification availability, and link health.

**Why this priority**: Without automatic discovery of the symlinked workspace layout and current member inventory, coding agents frequently misinterpret a Project Group as an empty or monolithic repository and fail before doing useful work.

**Independent Test**: Create a new Project Group, link two external project folders into it, verify that the group workspace skill and up-to-date member inventory are automatically present and discoverable by coding agents, then rename and unlink a member and verify the member inventory updates automatically to match. Also verify that an existing Project Group created prior to this change receives the skill without disturbing its existing member links or user files.

**Acceptance Scenarios**:

1. **Given** a user creates a new Project Group in Spec Kit Studio, **When** group creation finishes, **Then** Studio automatically provisions the Group Workspace Agent Skill inside the group workspace and makes the skill discoverable to coding agents without any manual setup by the user.
2. **Given** an existing Project Group with linked member projects, **When** the user links a new member, renames a member alias, relinks a member to a new target path, repairs a drifted link, or unlinks a member, **Then** Studio automatically updates the group's managed member inventory so coding agents always see accurate alias-to-target mappings, specification availability, and health status.
3. **Given** an existing Project Group that was created before this rework and does not yet contain the managed skill, **When** the group is accessed, updated, or refreshed in Studio, **Then** Studio provisions the Group Workspace Agent Skill automatically while preserving all existing member symlinks, group-level specifications, and user-created files.
4. **Given** a developer starts a coding agent session inside a Project Group using any coding agent harness supported by Studio, **When** the agent begins inspecting the workspace or its available skills, **Then** the agent discovers the Group Workspace Agent Skill automatically without the user needing to explain the symlink layout in chat.

---

### User Story 2 - Reliable File Browsing & Searching Across Symlinked Member Projects (Priority: P1)

A developer asks a coding agent in a Project Group to explore code, locate files, or search for symbols across all linked member projects. Because many file-listing and code-search behaviors ignore symbolic links by default—causing agents to falsely conclude that member projects are empty or that matching files do not exist—the Group Workspace Agent Skill teaches the agent concrete rules for browsing and searching symlinked member projects reliably, distinguishing group-level specifications from member-level specifications, handling unhealthy links gracefully, and staying strictly within allowed workspace boundaries.

**Why this priority**: Accurate file discovery and reading across linked sub-projects is the prerequisite for every cross-repository analysis, planning, or editing task in a Project Group.

**Independent Test**: Open an agent session on a Project Group containing at least two linked member projects (one with its own specifications and one without) plus one intentionally broken link, ask the agent to search for specific files and content across all members, and verify that by following the skill the agent locates every matching file in healthy members, distinguishes group vs. member specifications, reports the broken link clearly, and never strays outside registered member boundaries.

**Acceptance Scenarios**:

1. **Given** a Project Group with multiple linked member projects containing source files, **When** an agent follows the Group Workspace Agent Skill to list files or search for text/patterns across the group, **Then** the agent deliberately follows top-level member symlinks or targets each linked member directory directly, finding matching files across all healthy members instead of returning empty results.
2. **Given** a Project Group where both the group root and one or more linked member projects own independent specification workspaces, **When** an agent follows the skill to locate or read specification documents, **Then** the agent distinguishes group-level specifications from each member project's specifications without mixing or overwriting them.
3. **Given** a Project Group with a broken or inaccessible member symlink alongside healthy member projects, **When** an agent follows the skill to browse the workspace, **Then** the agent recognizes the unhealthy member from the skill's member context and link inspection, reports the broken link clearly to the user, and continues working across healthy members without fabricating missing directories.
4. **Given** a Project Group with linked member projects that may themselves contain internal symbolic links, **When** an agent follows the skill during traversal, **Then** the agent avoids unbounded recursive symlink traversal and remains confined to the group root and explicitly registered linked member directories.

---

### User Story 3 - Safe Shell Script Inspection & Command Execution in Linked Projects (Priority: P1)

A developer asks a coding agent in a Project Group to inspect a helper shell script, run a project's test suite or build, check version-control status, or run a repository script inside a linked member project. Because invoking commands from the group root—or from an ambiguous symlinked working path—frequently breaks relative file lookups, script self-location, package resolution, and version-control root detection, the Group Workspace Agent Skill teaches the agent to always open and inspect shell scripts before running them, verify expected working directories and inputs, and execute member-specific commands and scripts from within the target member project's resolved real directory.

**Why this priority**: Running builds, tests, repository commands, and shell scripts across linked projects is one of the highest-failure operations in symlinked workspaces; executing from the wrong directory or running uninspected scripts causes broken builds, confusing errors, or unintended side effects.

**Independent Test**: Place a shell script and a project-scoped build or verification command inside a linked member project that relies on its own directory structure and relative paths, ask an agent working in the group to inspect and execute the script and run a project command, and verify that the agent reads the script first, runs the script and command from the member's resolved canonical directory, succeeds cleanly, and leaves the group root and sibling member projects untouched.

**Acceptance Scenarios**:

1. **Given** a linked member project containing a shell script (such as a build, setup, migration, or verification script), **When** an agent needs to use or diagnose that script, **Then** following the skill, the agent first locates and opens the script to read its contents, arguments, working-directory assumptions, and side effects before deciding whether and how to execute it.
2. **Given** a linked member project with its own version-control repository, dependencies, or scripts relying on relative paths, **When** an agent runs a command or shell script for that member following the skill, **Then** the agent enters and runs the command from that member project's resolved canonical directory on disk (with safe path quoting), ensuring relative paths, dependency resolution, and repository root detection work reliably.
3. **Given** a cross-project task requiring commands in multiple linked member projects (for example, building a shared library member and then running tests in an application member), **When** the agent follows the skill, **Then** each command executes isolated within its respective member's resolved directory without polluting the group root or altering unrelated sibling members.
4. **Given** a shell script whose inspection reveals destructive operations, irreversible side effects, or ambiguous requirements, **When** the agent follows the skill, **Then** the agent reports what the script does and asks the user for confirmation before executing it rather than running it blindly.

---

### User Story 4 - Seamless Coexistence with Group Lifecycle, Specifications & Deletion Safety (Priority: P2)

A developer manages a Project Group over its full lifecycle: initializing optional group-level specifications, adding personal notes or custom skills to the group, checking whether the managed group skill is healthy and up to date, repairing it if someone accidentally removes or alters it on disk, and eventually deleting the group. Studio ensures the managed Group Workspace Agent Skill coexists cleanly with specification initialization and user-created content, surfaces clear sync status with one-action recovery, and separates Studio-managed skill files from user-owned files when confirming group deletion.

**Why this priority**: Managing skill files inside a user-visible group workspace must never break existing Project Group features, erase user work, or trigger misleading data-loss warnings during routine lifecycle actions.

**Independent Test**: Create a group with the managed skill, initialize group-level specifications with agent integrations and verify both survive intact; add a user-owned note file and confirm skill refresh preserves it; delete the managed skill on disk and verify Studio flags it as missing and restores it cleanly via sync/repair; preview deletion on both a clean group (no user files) and a group with user files and verify accurate separation of Studio-managed vs. user-owned entries.

**Acceptance Scenarios**:

1. **Given** a Project Group with an active Group Workspace Agent Skill, **When** the user initializes optional group-level specifications (with one or more agent integrations), **Then** initialization succeeds without failing over pre-existing skill directories, preserves the Group Workspace Agent Skill intact, and updates the skill's context to reflect that group-level specifications are now enabled.
2. **Given** a Project Group whose managed skill files were accidentally deleted or drifted out of sync with the current member list on disk, **When** the user views the group, **Then** Studio clearly surfaces the out-of-sync or missing skill status (using both visual indicators and accessible text, never color alone) and provides a single action to synchronize and restore the managed skill files.
3. **Given** a user requests to delete a Project Group containing only member symlinks and Studio-managed skill files, **When** the deletion preview is displayed, **Then** Studio distinguishes Studio-managed skill files from user-owned files so the user is not falsely warned about losing personal work—while still explicitly warning about any real user-created files or group-level specifications before confirming deletion.
4. **Given** a Project Group containing user-created documentation or custom agent skills alongside the Studio-managed skill, **When** Studio refreshes or repairs the Group Workspace Agent Skill, **Then** Studio updates only its own managed skill files and leaves all user-created files completely untouched.

---

### Edge Cases

- **Empty Project Group (zero linked members)**: When a group has no linked members yet, the Group Workspace Agent Skill is still provisioned and clearly states that no member projects are linked yet, then updates automatically as soon as members are linked.
- **External changes to linked targets**: If a linked project folder is moved, deleted, or loses read permissions outside Studio, refreshing or inspecting the group reflects that member's unhealthy status in the member context so agents avoid futile file lookups or broken command executions.
- **Target paths with spaces or special characters**: Linked project paths containing spaces or special characters are accurately represented in the member context, and the skill teaches agents to quote resolved paths safely when browsing or executing commands.
- **Nested symlinks inside linked member projects**: Member repositories may contain internal symbolic links (such as dependency links or monorepo package links). The skill teaches agents to follow the group's top-level member symlinks deliberately while guarding against unbounded recursive symlink traversal and never following symlinks outside allowed workspace boundaries.
- **Read-only mode**: When Studio is running in read-only mode, Studio MUST NOT create, modify, or synchronize group skill files on disk; users can still view skill sync status, and agents can still read the general Group Workspace Agent Skill from Studio's read-only skill catalog.
- **Concurrent group updates**: Rapid consecutive member links, unlinks, renames, or specification initializations on the same group MUST serialize skill updates and replace managed files cleanly so coding agents never read partial or corrupted skill content.
- **Alias collision with managed skill locations**: Linking or renaming a member project to an alias that collides with reserved workspace skill locations MUST remain rejected with a clear validation error.
- **Unwritable group workspace directory**: If filesystem permissions prevent writing or updating the managed skill inside a group root, Studio reports an explicit, actionable error or degraded skill status without corrupting persisted group metadata or existing member symlinks.
- **Sensitive information exclusion**: Generated skill content and member context references MUST NEVER include API keys, secrets, tokens, or unrelated host environment data.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST provide a standards-compliant **Group Workspace Agent Skill** with clear discovery metadata, structured primary instructions, and supporting reference guidance tailored to Studio Project Groups.
- **FR-002**: The Group Workspace Agent Skill MUST explicitly teach coding agents that the group root is a Studio-managed virtual workspace where every linked member subdirectory is a symbolic link pointing to an independent external project directory on disk, each with its own repository state, dependencies, tooling, and optional specification workspace.
- **FR-003**: The Group Workspace Agent Skill MUST explicitly teach coding agents how to browse, list, search, and read files across symlinked member projects reliably, including:
  - recognizing that default file-discovery and text-search behaviors often skip symbolic links and return false empty results;
  - explicitly inspecting top-level member links and browsing or searching within each healthy linked member directory;
  - distinguishing group-level specifications from member-level specifications;
  - recognizing and reporting broken or inaccessible member links rather than creating stray folders; and
  - avoiding infinite symlink loops or traversing outside registered group and member boundaries.
- **FR-004**: The Group Workspace Agent Skill MUST explicitly teach coding agents how to inspect shell scripts and execute commands safely and accurately in a symlinked group workspace, including:
  - locating and opening/reading any shell script before executing it to verify its behavior, arguments, expected working directory, and potential side effects;
  - running project-scoped commands, tests, builds, version-control operations, and shell scripts inside the target member project's resolved canonical directory rather than from the group root or an ambiguous symlinked path;
  - quoting resolved paths safely when paths contain spaces or special characters;
  - isolating multi-project command sequences to each intended member directory without cross-contaminating sibling projects or the group root; and
  - pausing to request user confirmation before running destructive, irreversible, or unverified scripts.
- **FR-005**: System MUST automatically provision the Group Workspace Agent Skill inside every Project Group's managed root directory upon group creation, placed in agent-discoverable workspace locations compatible with all coding agent harnesses supported by Studio.
- **FR-006**: System MUST expose the Group Workspace Agent Skill in Studio's shared Agent Skills catalog so agents that discover skills through Studio's skill registry can inspect and load it on demand.
- **FR-007**: System MUST generate and maintain a per-group **Member Context Reference** alongside the Group Workspace Agent Skill containing the group's name, identifier, optional description, group-level specification status, and an up-to-date table of all linked members (alias, canonical target path, member specification availability, and current link health).
- **FR-008**: System MUST automatically synchronize the Group Workspace Agent Skill and its Member Context Reference whenever a Project Group is created, updated (name or description changed), initialized with group-level specifications, or modified via linking, unlinking, renaming, relinking, or repairing a member project.
- **FR-009**: System MUST automatically provision or upgrade existing Project Groups created prior to this capability so they receive the Group Workspace Agent Skill and current Member Context Reference without altering existing member symlinks, group-level specifications, or user-created files.
- **FR-010**: System MUST ensure that initializing optional group-level specifications (with any combination of supported agent integrations) succeeds cleanly on a group that already contains the managed Group Workspace Agent Skill, preserving both the initialized specifications and the Group Workspace Agent Skill without collision or overwrite.
- **FR-011**: System MUST detect and expose each Project Group's skill synchronization health (`synced`, `missing`, `outdated`, or `error`) using accessible indicators and descriptive text (never color alone), and provide an on-demand sync/repair action to restore missing or outdated managed skill files.
- **FR-012**: System MUST update managed skill files safely and privately—serializing concurrent updates per group so agents never read partially written files, restricting file access to the workspace owner, and strictly scoping writes to Studio-managed skill files so user-created documentation, custom skills, and linked member directories are never modified or overwritten.
- **FR-013**: System MUST distinguish Studio-managed group skill files from user-owned files in group deletion previews and confirmation dialogs—preventing false data-loss warnings when only Studio-managed skill files exist while still explicitly listing all user-owned files and group-level specifications—and MUST cleanly remove managed skill files when the group is deleted without touching any linked external project directory.
- **FR-014**: System MUST enforce read-only mode by blocking all writes, creation, or synchronization of group skill files on disk when Studio is running in read-only mode, while still allowing read-only inspection of skill status and read-only access to the catalog skill.
- **FR-015**: System MUST preserve all existing Project Group workspace boundary rules and reserved alias protections, and MUST NEVER include secrets, credentials, API keys, or unrelated host environment details in managed skill files or member context references.
- **FR-016**: System MUST record structured audit entries for explicit skill sync/repair actions and skill synchronization failures without logging sensitive content.

### Key Entities

- **Group Workspace Agent Skill**: A Studio-managed, standards-compliant Agent Skill package containing discovery metadata, primary instructions (covering symlinked member structure, file browsing and searching, shell script inspection, and resolved-directory command execution), and supporting references.
- **Group Member Context Reference**: A Studio-managed per-group reference document paired with the Group Workspace Agent Skill that reflects current group metadata (identifier, name, description, group specification status) and every linked member's alias, canonical target path, specification presence, and health status.
- **Group Skill Sync Status**: The observable synchronization state of a Project Group's on-disk managed skill (`synced`, `missing`, `outdated`, or `error`), together with an actionable status message when attention or repair is needed.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of newly created Project Groups and upgraded existing Project Groups have an up-to-date, agent-discoverable Group Workspace Agent Skill provisioned automatically with zero manual configuration steps required from the user.
- **SC-002**: Across multi-member Project Group evaluation tasks (groups with at least 3 symlinked member projects), coding agents equipped with the Group Workspace Agent Skill locate target files across all healthy linked members on the first search attempt in at least 95% of runs, eliminating false "empty directory" or "no matches found" failures caused by unfollowed symlinks.
- **SC-003**: Across shell-script and project-command evaluation tasks in linked member projects, coding agents equipped with the Group Workspace Agent Skill open and inspect the relevant shell script before running it and execute commands in the intended member's resolved canonical directory in at least 95% of runs, with zero commands accidentally mutating the group root or an unintended sibling project.
- **SC-004**: 100% of group lifecycle mutations (member link, unlink, alias rename, target relink, link repair, group rename, and group specification initialization) synchronize the group's Member Context Reference within 1 second of completion, leaving zero stale aliases or target paths.
- **SC-005**: 100% of group-level specification initializations on Project Groups with an active Group Workspace Agent Skill complete without error and retain both the initialized specifications and the Group Workspace Agent Skill intact.
- **SC-006**: 100% of skill provisioning, refresh, and repair operations leave all linked member symlinks, linked external project files, and user-created group files completely untouched, and 100% of group deletion previews accurately separate Studio-managed skill files from user-owned files.

## Assumptions

- **Extends existing Project Groups**: This rework enhances the existing Project Groups workspace architecture (host-mode Studio-managed group directories with direct-child member symlinks). Sandboxed group execution remains out of scope until separately specified.
- **Multi-harness workspace discovery**: Coding agents supported by Studio automatically discover project-local Agent Skills from standard workspace skill directories as well as Studio's shared skill catalog. Provisioning into the group workspace ensures immediate discovery without modifying user-global machine configuration.
- **Studio ownership of managed skill files**: The core Group Workspace Agent Skill and its generated Member Context Reference are managed and kept current by Studio. Users who want custom group guidelines or additional skills can add separate user-owned documentation or custom skills in the group workspace without Studio overwriting them.
- **Host platform scope**: Consistent with Project Groups, primary target platforms are macOS and Linux where standard directory symbolic links and shell scripts are used; guidance addresses symlink and shell script behavior cleanly without requiring platform-specific host policy changes.
- **Guidance, not automatic execution**: Provisioning or refreshing the Group Workspace Agent Skill never executes any member project's shell scripts; it only equips coding agents with accurate instructions and live workspace context for when a user asks the agent to browse files, inspect scripts, or run commands.
