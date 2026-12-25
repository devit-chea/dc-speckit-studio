# Feature Specification: Agent Session Registry

**Feature Branch**: `002-agent-session-registry`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "let persistent agent session in sqlite with drizzle." Refined: "Claude Code and Antigravity CLI already keep their own session history. We only store the agent's conversation/session id with the project in our SQLite so it isn't lost on server restart."

## Clarifications

### Session 2026-11-28

- Q: What should Studio do for agents that can't reopen saved conversations? → A: Follow what the agent declares over the agent protocol. Replay if supported, else continue without replay, else list the session as "can't be reopened" with Rename/Archive/Delete only. Never fall back to storing messages in Studio.
- Q: What happens to sessions saved by feature 001 (no agent conversation id recorded)? → A: Not imported, because the agent protocol has no reliable way to link them. Their files are left on disk untouched and are not reported.

## User Scenarios & Testing *(mandatory)*

Context: the coding agents that Spec Kit Studio drives (for example Claude Code and Antigravity CLI) already save their own conversation history. Spec Kit Studio does not need its own copy of every message. It needs to remember **which agent conversation belongs to which project and which Studio session**, so the user can find it and reopen it after the gateway restarts. Today that link exists only in the gateway's memory. When the gateway restarts, running sessions are cut off and cannot be continued, even though the agent still has the full conversation.

### User Story 1 - Continue an agent conversation after the gateway restarts (Priority: P1)

A user is working with Claude Code in a project. The gateway restarts (an update, a crash, or a machine reboot). The user opens the project's agent page, sees the same session in the list, opens it, sees the conversation so far, and sends the next message. The agent answers with full memory of the earlier conversation.

**Why this priority**: This is the problem the feature exists to solve. Losing the thread of a long agent conversation because the server restarted is the main pain.

**Independent Test**: Start a session, have a few exchanges, restart the gateway, reopen the session, ask the agent "what did I ask you first?", and check that it answers correctly from the earlier conversation.

**Acceptance Scenarios**:

1. **Given** a session with an agent that can reopen saved conversations, **When** the gateway restarts and the user opens that session, **Then** the conversation so far is shown and the user can send a new message that the agent answers in the same conversation.
2. **Given** the gateway has restarted, **When** the user opens a project's agent page, **Then** every session that existed before the restart is listed with the same title, agent, project, archive state, and timestamps.
3. **Given** a session was mid-reply when the gateway restarted, **When** the user reopens it, **Then** the reply that was cut off is shown as interrupted, and the session can be continued.
4. **Given** the user has not opened a session since the restart, **When** they look at the session list, **Then** no agent process has been started for it. Agents start only when a session is opened.

---

### User Story 2 - Sessions stay tied to the right project (Priority: P1)

A user works in several projects. Each project's sidebar and Sessions list shows only that project's sessions, before and after restarts. Reopening a session always runs the agent in that session's own project folder.

**Why this priority**: Equal to Story 1. Reopening a conversation in the wrong project folder would let an agent act on the wrong code.

**Independent Test**: Create sessions in two projects, restart, and check each project lists only its own sessions and that a reopened session's agent runs in its original folder.

**Acceptance Scenarios**:

1. **Given** sessions in projects A and B, **When** the gateway restarts, **Then** project A's list contains only A's sessions and B's only B's.
2. **Given** a session from project A, **When** it is reopened, **Then** the agent works in project A's folder, with the same Spec Kit tools setting as when the session was created.
3. **Given** a project has been removed from Studio or its folder no longer exists, **When** the user tries to reopen one of its sessions, **Then** the session is not reopened and the user is told why.

---

### User Story 3 - Manage the session list across restarts (Priority: P2)

A user renames, archives, unarchives, ends, and deletes sessions. These choices are still in effect after the gateway restarts.

**Why this priority**: Without this, restarts would undo the user's organization of their sessions. It builds on Stories 1 and 2.

**Independent Test**: Rename one session, archive another, delete a third, restart, and check all three changes are still in effect.

**Acceptance Scenarios**:

1. **Given** a renamed or archived session, **When** the gateway restarts, **Then** the new name and archive state are kept.
2. **Given** the user deletes a session, **When** the deletion completes, **Then** Studio no longer lists or reopens it. If the agent can delete its own saved conversation, Studio asks it to; otherwise the agent's own history is left as it is, and the user is told so.
3. **Given** the user ends a running session, **When** they open it again later, **Then** it reopens and can be continued, the same way as after a restart.

---

### User Story 4 - Clear behavior for agents that can't reopen conversations (Priority: P3)

A user has a session with an agent that cannot reopen saved conversations. After a restart the session is still listed, and the user understands what they can and cannot do with it.

**Why this priority**: Not all agents offer reopening, but the main agents are expected to. This story makes the gap clear instead of failing silently.

**Independent Test**: Use an agent that does not offer reopening, restart, open its session, and check the message and the available actions.

**Acceptance Scenarios**:

1. **Given** a session with an agent that declares neither replaying nor continuing saved conversations, **When** the gateway restarts and the user opens it, **Then** the session is shown as "can't be reopened with this agent", no agent is started, and only Rename, Archive or Unarchive, and Delete are offered. Studio does not keep its own copy of the messages to make up for it.
2. **Given** an agent can continue a conversation but cannot replay its earlier messages, **When** the user reopens a session after a restart, **Then** the user is told that earlier messages can't be shown, and can still send new messages that the agent answers with its memory of the conversation.

---

### Edge Cases

- The agent's saved conversation was removed outside Studio (for example, the user cleared the agent's history): reopening fails with a clear message, and the session stays listed so the user can delete it.
- The agent program was uninstalled or is no longer available: the session stays listed, and reopening says the agent isn't available.
- The agent reports an error while reopening: the error is shown, the session stays listed, and the user can try again.
- Two browser tabs open the same session at the same time after a restart: the conversation is reopened once, and both tabs see the same live conversation.
- The user opens many old sessions one after another: the existing limit on agents running at once still applies, and the user is told when it is reached.
- A pending permission request was open when the gateway restarted: after reopening it is shown as cancelled, not as still waiting.
- The registry storage is missing at startup: it is created empty with owner-only access.
- The registry storage exists but cannot be opened, or was created by a newer gateway version: the gateway refuses to start with a clear error, and never starts with an empty session list in its place.
- The registry storage was created by an older gateway version: it is upgraded in place before requests are served, without losing any sessions.

## Requirements *(mandatory)*

### Functional Requirements

**Session registry**

- **FR-001**: System MUST keep a durable record of every Studio session: its Studio identifier, project, agent, working folder, the agent's own conversation identifier, whether Spec Kit tools were attached, title (and whether the user set it), archive state, status and end reason, created and last-activity times.
- **FR-002**: System MUST save the agent's own conversation identifier as soon as the agent has created the conversation, before the user's first message is sent.
- **FR-003**: System MUST NOT store a full copy of conversation messages. The agent's own history is the source of truth for message content.
- **FR-004**: System MUST keep the registry across gateway restarts, crashes, and machine reboots.
- **FR-005**: System MUST create the registry storage with owner-only access, inside the gateway's existing state directory.

**Reopening**

- **FR-020**: System MUST decide how to reopen each session from what its agent declares it supports over the agent protocol, checked when the agent starts: replay the conversation (FR-007), continue it without replay (FR-008), or neither (User Story 4). System MUST NOT assume a capability the agent did not declare.
- **FR-006**: When a user opens a session that has no running agent, System MUST start the agent in the session's project folder with the session's original Spec Kit tools setting, and ask the agent to reopen the saved conversation.
- **FR-007**: When the agent can replay the conversation, System MUST show the replayed messages to the user and then continue the session live. The existing behavior of showing replayed history in one pass, not as a live stream, applies.
- **FR-008**: When the agent can continue the conversation but not replay it, System MUST continue the session and tell the user that earlier messages can't be shown.
- **FR-009**: System MUST start agents only when a session is opened, never for every listed session at startup.
- **FR-010**: Reopening a session MUST count toward the existing limit on agents running at once.
- **FR-011**: System MUST NOT reopen a session whose project is no longer accessible to the user or whose folder no longer exists, and MUST tell the user why.

**Session management**

- **FR-012**: Users MUST be able to rename, archive, unarchive, end, and delete sessions, and the results MUST be kept across restarts.
- **FR-013**: Ending a session MUST stop its agent but keep it reopenable later. This replaces feature 001's rule that ended sessions are read-only, for agents that can reopen conversations.
- **FR-014**: Deleting a session MUST remove it from the registry. If the agent can delete its own saved conversation, System MUST ask it to; otherwise System MUST tell the user that the agent's own history was kept.
- **FR-015**: Lists MUST show only the sessions of the project being viewed, and only to users who can access that project (unchanged from feature 001).

**Existing sessions**

- **FR-016**: System MUST NOT import, read, or report sessions saved by feature 001's file storage. They never recorded the agent's conversation identifier, and the agent protocol offers no reliable way to link them to the agent's conversations. Their files are left on disk untouched.

**Failure handling and upgrades**

- **FR-017**: System MUST refuse to start, with a clear error naming the storage and the reason, when the registry exists but cannot be opened, or was created by a newer version.
- **FR-018**: System MUST upgrade an older registry structure automatically at startup without losing sessions.
- **FR-019**: When reopening fails (agent missing, conversation gone, agent error), System MUST keep the session listed, show the reason, and let the user retry or delete it.

### Key Entities

- **Studio session**: One conversation as Spec Kit Studio knows it. Links one project to one agent conversation. Holds the attributes listed in FR-001. It never holds the message content itself.
- **Agent conversation**: The conversation as the agent saves it, in the agent's own history. Identified by the agent's conversation identifier. Owned by the agent, outside Studio's control.
- **Project**: A Spec Kit project registered in Studio. Has many Studio sessions.
- **Agent**: A supported coding agent (for example Claude Code or Antigravity CLI). Each agent may or may not be able to reopen, replay, or delete saved conversations.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of sessions created after release are still listed, under the right project, after a gateway restart.
- **SC-002**: For agents that can reopen conversations, 100% of sessions can be continued after a restart, with the agent correctly recalling the earlier conversation in a scripted check.
- **SC-003**: Reopening a session after a restart shows the conversation within 5 seconds for a conversation of up to 100 exchanges, not counting the agent's own startup time beyond Studio's control.
- **SC-004**: Restarting the gateway with 1,000 registered sessions starts no agent processes and lists any project's sessions as quickly as with an empty registry.
- **SC-005**: Studio's own storage grows by a small, fixed amount per session regardless of conversation length (no message content stored).
- **SC-006**: Reports from users of losing an agent conversation because the server restarted drop to zero.

## Assumptions

- **Stated technology constraint**: the requester chose SQLite as the registry's storage, accessed through the Drizzle ORM with versioned migrations. Requirements above are about behavior; the plan decides how to apply the choice.
- The agents connect over the Agent Client Protocol, which lets an agent declare whether it can reopen a saved conversation with its messages replayed, reopen it without replay, list its conversations, and delete one. Which of these Claude Code and Antigravity CLI support must be confirmed in planning.
- The registry stays local to the gateway, in the existing state directory (command-line option, then environment variable, then the platform default). One gateway process serves one state directory.
- The public gateway API and the web app keep their current shape. Small additions are expected, such as telling the web app that earlier messages can't be shown (FR-008) or why reopening failed (FR-019).
- While a session is running, the gateway keeps its recent events in memory, as today, so browser refreshes and reconnects keep working without asking the agent again.
- Importing conversations that were started outside Studio (for example, directly in the Claude Code terminal) is out of scope, even for agents that can list their conversations.
- Sessions created before this feature (feature 001's files) start fresh: they are not listed after the upgrade (FR-016). Their conversations may still be in the agent's own history, and the user can continue them in the agent directly.
- Search, export, and automatic expiry of sessions are out of scope.
- Dependency: the new database libraries must be checked before they are added (that they exist, are maintained, and that native parts build on macOS and Linux, x64 and arm64).
