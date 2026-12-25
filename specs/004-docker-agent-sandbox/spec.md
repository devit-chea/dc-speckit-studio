# Feature Specification: Docker Agent Teams & Sandboxed Agent Sessions

**Feature Branch**: `004-docker-agent-sandbox`

**Created**: 2026-11-29

**Status**: Draft

**Input**: User description: "Integrate Docker Agent and Docker Sandboxes into Spec Kit Studio. (1) Docker Agent: let users pick a Docker Agent multi-agent "SDD team" (root lead + sub-agents for specify/clarify/plan/tasks/implement/analyze, each with its own instructions/model, Spec Kit tools via speckit-mcp, optional OCI-registry-shared team configs, model fallbacks) as an agent in the ACP gateway chat, launched via `docker agent serve acp <config>`. (2) Docker Sandboxes: optionally run ACP agent sessions (especially implement) inside an isolated microVM via the sbx CLI, with network policy, credential proxy, optional clone mode so parallel features don't collide, optional sandboxed verify/implement jobs in speckit-rest, and agents inside the sandbox still able to reach speckit-rest through a scoped token. Sandboxing is opt-in, not default."

## Context: What exists today

- The agent chat offers a fixed set of agents (Claude Code, opencode, Google Antigravity) plus any the user adds through an agents file. Each session is **one** agent.
- Every agent runs **directly on the user's machine**, inside the project folder, with the user's own environment (Studio's own access tokens are removed). An agent that implements tasks can run any command, install packages and touch any file the user can.
- Verify and workflow jobs started from Studio also run directly on the user's machine.
- Agents reach Spec Kit data (specs, plans, tasks, bugs, assessments) through Studio's Spec Kit tools.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Chat with a multi-agent SDD team (Priority: P1)

A user starts a new chat and picks "SDD Team" from the agent list. They describe a feature. The team's lead hands the work to specialist members (specify, clarify, plan, tasks, implement, analyze), each with its own instructions and model. The user sees in the conversation which member is working, and all members read and write the project's Spec Kit documents through Studio's tools.

**Why this priority**: This adds a new, more capable way to drive the whole Spec Kit workflow from one conversation, and it needs no isolation work to deliver value.

**Independent Test**: With the team runtime installed, start an "SDD Team" session on a registered project, ask for a small feature spec, and verify that a spec document is created through Studio's tools and that the conversation shows which team member did the work.

**Acceptance Scenarios**:

1. **Given** the team runtime is installed, **When** the user opens the agent picker, **Then** "SDD Team" appears as available, with a description of its members.
2. **Given** the team runtime is not installed, **When** the user opens the agent picker, **Then** "SDD Team" appears as unavailable with install guidance, like other unavailable agents today.
3. **Given** an SDD Team session, **When** the lead delegates to a member, **Then** the conversation identifies the member that is producing output or calling tools.
4. **Given** an SDD Team session, **When** a member reads or writes specs, plans or tasks, **Then** it does so through Studio's Spec Kit tools and the change is visible in Studio's feature views.
5. **Given** a member's preferred model is unavailable, **When** that member is asked to work, **Then** it falls back to its configured backup model without failing the turn (and displays a notice if the team runtime reports a fallback event; amended per Spike S3).
6. **Given** an SDD Team session, **When** the user reloads the page or the session is resumed later, **Then** it behaves like any other persisted session (history, permissions, questions and plans all work as for single agents).

---

### User Story 2 - Run an agent session in an isolated sandbox (Priority: P2)

Before starting a session (with any agent, including the SDD Team), the user turns on "Run in sandbox". The agent then runs in an isolated machine that cannot see or modify anything on the user's computer outside the shared project, cannot reach network destinations the user has denied, and never holds the user's real API keys. The user can let the agent run commands freely inside the sandbox without worrying about their own machine.

**Why this priority**: Implement sessions run arbitrary commands. Isolation is the main safety gain, but Studio is useful without it, so it comes after the team.

**Independent Test**: Start a sandboxed session, ask the agent to list the user's home folder and to read a file outside the project, and verify it cannot; then ask it to edit a project file and verify the change appears in the user's project folder.

**Acceptance Scenarios**:

1. **Given** the sandbox runtime is installed, **When** the user starts a new session, **Then** a "Run in sandbox" option is offered and is **off** by default.
2. **Given** the sandbox runtime is not installed, **When** the user starts a new session, **Then** the sandbox option is shown as unavailable with install guidance, and sessions can still start unsandboxed.
3. **Given** a sandboxed session, **When** the agent tries to read or write outside the project, **Then** it cannot reach the user's own files.
4. **Given** a sandboxed session with the default policy, **When** the agent makes an outbound request, **Then** it is allowed.
5. **Given** a sandboxed session whose project deny list contains a destination, **When** the agent tries to reach it, **Then** the request is blocked and the block is visible to the user.
6. **Given** a sandboxed session, **When** the agent uses Studio's Spec Kit tools, **Then** those tools work, using access that is limited to that session's project and revoked when the session ends.
7. **Given** a sandboxed session is running, **When** the user views the session list or the session itself, **Then** the session is clearly marked as sandboxed.
8. **Given** a sandboxed session, **When** the user stops or deletes it, **Then** the sandbox is shut down and its resources are released.

---

### User Story 3 - Implement several features in parallel without collisions (Priority: P3)

The user starts two sandboxed sessions on the same project in "isolated copy" mode, one per feature. Each agent works on its own private copy of the repository, so their edits never collide. When an agent finishes, the user reviews its changes and brings them into the project.

**Why this priority**: It unlocks parallel work, but depends on User Story 2.

**Independent Test**: Start two isolated-copy sessions on the same project, have each change the same file differently, and verify that neither sees the other's change and that the user's project folder is untouched until the user brings the changes in.

**Acceptance Scenarios**:

1. **Given** sandboxing is on, **When** the user chooses "isolated copy" mode, **Then** the agent works on a private copy and the user's project folder is not modified during the session.
2. **Given** two isolated-copy sessions on the same project, **When** both edit the same file, **Then** neither session sees the other's edits.
3. **Given** an isolated-copy session has finished work, **When** the user asks to bring the changes in, **Then** the changes appear as a new git branch in the user's repository, the user's checked-out branch is unchanged, and nothing is merged automatically.
4. **Given** an isolated-copy session is deleted before its changes were brought in, **When** the user confirms deletion, **Then** Studio warns that unretrieved changes will be lost before deleting.

---

### User Story 4 - Share team setups across a team (Priority: P4)

A team lead publishes their tuned SDD Team setup to a registry. Colleagues add it to their Studio by reference (name and version) and get the same members, instructions and models.

**Why this priority**: Useful for teams, but a single user gets full value from the built-in team.

**Independent Test**: Add a published team by reference, start a session with it, and verify the members and instructions match the published version.

**Acceptance Scenarios**:

1. **Given** a published team reference, **When** the user adds it to their agent list, **Then** it appears in the agent picker under the name it was given.
2. **Given** a published team reference that cannot be fetched, **When** the user starts a session with it, **Then** the session fails to start with a clear message naming the reference.
3. **Given** a team reference pinned to a version, **When** a newer version is published, **Then** the user's sessions keep using the pinned version.

---

### User Story 5 - Run verify and workflow jobs in a sandbox (Priority: P5)

For a project the user does not fully trust, they turn on "sandbox jobs" in the project's settings. Verify runs (tests, lint, type checks) and workflow jobs started from Studio for that project then run in an isolated sandbox instead of on the user's machine, and their logs and results appear in Studio exactly as before.

**Why this priority**: Narrower audience (untrusted repos); the chat sessions carry most of the risk.

**Independent Test**: Enable sandbox jobs on a project, run a verify target that tries to write outside the project, and verify the write fails while the target's normal output and pass/fail result still appear in Studio.

**Acceptance Scenarios**:

1. **Given** sandbox jobs are off (default), **When** a job runs, **Then** it runs exactly as it does today.
2. **Given** sandbox jobs are on, **When** a verify or workflow job runs, **Then** it runs isolated, and its logs, exit status, timeout and cancel behave as for unsandboxed jobs.
3. **Given** sandbox jobs are on but the sandbox runtime is missing, **When** a job is started, **Then** it fails with a clear message instead of silently running unsandboxed.

---

### Edge Cases

- The sandbox runtime is installed but the user is not signed in to it: the session or job fails to start with a message telling the user to sign in.
- The sandbox fails to start (resources, timeout): the session shows a start error with the runtime's error detail; Studio never falls back to running the agent unsandboxed when the user asked for a sandbox.
- A sandboxed agent loses its connection to Studio's tools mid-session: tool calls fail with a visible error; the session itself is not corrupted.
- The team configuration file is invalid: the SDD Team is listed as unavailable with the validation error, and other agents are unaffected.
- A team member asks the user a question or requests a permission: it is handled exactly like the same request from a single agent.
- Studio restarts while sandboxed sessions are running: on restart, orphaned sandboxes started by Studio are detected and either reattached or shut down; none keep running unseen.
- The user deletes a project that has running sandboxed sessions: those sandboxes are shut down.
- The agent inside a sandbox tries to read Studio's own access tokens: they are never placed in the sandbox; only the session-scoped access exists there.

## Requirements *(mandatory)*

### Functional Requirements

**Docker Agent team**

- **FR-001**: Studio MUST ship a built-in "SDD Team" agent definition, consisting of a lead and members for specify, clarify, plan, tasks, implement and analyze, each with its own instructions and model.
- **FR-002**: The SDD Team MUST appear in the agent picker alongside existing agents, with availability detection and install guidance consistent with existing agents.
- **FR-003**: Every team member MUST have access to Studio's Spec Kit tools for the session's project, and to no other project.
- **FR-004**: Users MUST be able to override the built-in team definition (instructions, models, fallback models, members) without modifying Studio itself.
- **FR-005**: Users MUST be able to add a team by published registry reference (name and version) as an agent entry.
- **FR-006**: The conversation MUST identify which team member produced each message and tool call, when the team runtime reports it.
- **FR-007**: SDD Team sessions MUST support everything existing sessions support: persistence and resume, permission requests, agent questions, task plans and cancel.

**Sandboxed sessions**

- **FR-008**: Users MUST be able to choose, per session and before it starts, to run the session in a sandbox. The default MUST be off.
- **FR-009**: Users MUST be able to set a per-project default for the sandbox choice, which pre-fills the per-session option.
- **FR-010**: When the user asked for a sandbox, Studio MUST NOT run the agent unsandboxed under any failure; it MUST fail the session start with a clear reason instead.
- **FR-011**: A sandboxed agent MUST NOT be able to read or write the user's files outside the shared project.
- **FR-012**: A sandboxed agent MUST NOT hold the user's real model-provider credentials; model access MUST go through the sandbox's credential proxy.
- **FR-013**: A sandboxed agent MUST reach Studio's Spec Kit tools using an access grant that is limited to the session's project, cannot manage tokens or projects, and is revoked when the session ends or is deleted.
- **FR-014**: Sandboxed sessions MUST apply a network policy. The default policy MUST allow all outbound traffic; users MUST be able to add destinations to a deny list (per project, applied to new sessions). Users MUST be able to see which policy a session uses.
- **FR-015**: Sandboxed sessions MUST be visibly marked as sandboxed (including mode: shared folder or isolated copy) in the session list and session view.
- **FR-016**: Stopping, deleting or orphaning a sandboxed session MUST shut down its sandbox; Studio MUST detect and clean up sandboxes it started that no session owns.

**Isolated copy mode**

- **FR-017**: In isolated-copy mode the agent MUST work on a private copy and MUST NOT modify the user's project folder during the session. Bringing changes back MUST be a user action that delivers them as a git branch in the user's repository, named after the session's feature; Studio MUST NOT merge it or switch the user's checked-out branch. If a branch with that name already exists, Studio MUST NOT overwrite it and MUST ask the user for another name.
- **FR-018**: Studio MUST warn before deleting an isolated-copy session whose changes have not been brought back.
- **FR-019**: Multiple isolated-copy sessions on the same project MUST be able to run at the same time without seeing each other's changes.

**Sandboxed jobs**

- **FR-020**: Users MUST be able to turn on "sandbox jobs" per project (default off); when on, verify and workflow jobs for that project MUST run in a sandbox.
- **FR-021**: Sandboxed jobs MUST keep today's job behavior: streamed logs, exit status, timeouts, cancellation and results.
- **FR-022**: When sandbox jobs are on and a sandbox cannot be used, the job MUST fail with a clear message rather than run unsandboxed.

**Cross-cutting**

- **FR-023**: Studio MUST record, for each session and job, whether it ran sandboxed and with which mode and policy, in its audit log.
- **FR-024**: All new settings and options MUST be available through Studio's API as well as the web dashboard.

### Key Entities

- **Agent Team Definition**: A named team: lead, members, each member's role, instructions, primary model and fallback models, and the tools it may use. Source is built-in, a local override, or a published registry reference (with version).
- **Sandbox Setting**: Per-project default and per-session choice: enabled, mode (shared folder / isolated copy), network policy (allow all outbound by default, plus a per-project deny list).
- **Sandbox Instance**: The isolated machine running one session or job. Linked to its session or job; has a status (starting, running, stopped, failed) and the resources to clean up.
- **Scoped Access Grant**: Temporary Studio access given to one sandboxed session: limited to one project, Spec Kit read/write only, revoked at session end.
- **Isolated Changes**: The work produced in an isolated-copy session that has not yet been delivered as a branch to the user's repository; tracked so Studio can warn before it is lost.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can go from opening the agent picker to a spec created by the SDD Team in a single conversation without leaving Studio.
- **SC-002**: In a sandboxed session, 100% of attempts by the agent to read or write files outside the project fail, verified by a scripted test.
- **SC-003**: 0 occurrences of a session or job running unsandboxed after the user asked for a sandbox, across all tested failure modes (runtime missing, not signed in, start failure, timeout).
- **SC-004**: Two isolated-copy sessions on the same project can each complete a change to the same file with no interference, and the user's project folder is unchanged until the user brings changes back.
- **SC-005**: Starting a sandboxed session adds no more than 30 seconds before the agent is ready, compared to an unsandboxed session on the same machine.
- **SC-006**: After Studio restarts, no sandboxes started by Studio are left running without an owning session.
- **SC-007**: Users who have never used sandboxes see no change in how unsandboxed sessions and jobs behave (all existing session and job tests still pass).

## Assumptions

- Docker Agent and Docker Sandboxes are optional external tools the user installs; Studio detects them and never installs them itself.
- The team runtime speaks the same agent protocol Studio already uses for chat, so the SDD Team is "one more agent" from Studio's point of view.
- Whether the sandbox runtime can carry the agent protocol directly is unverified; finding a working connection is a planning concern, not a scope change. If it cannot be achieved, User Stories 2–3 are blocked and that is reported, not worked around by running unsandboxed.
- Studio remains a single-user, localhost tool; scoped access grants protect against the sandboxed agent, not against other users.
- Allowing all outbound traffic by default is a deliberate trade-off chosen by the user: less friction, weaker protection against data being sent out. The main isolation gains are file-system isolation and credential protection.
- Cloud-hosted sandboxes are out of scope for this feature.
- Sandbox jobs (User Story 5) reuse the same sandbox runtime and policies as sandboxed sessions.
- The built-in SDD Team uses models the user already has access to; Studio does not manage model-provider accounts.
