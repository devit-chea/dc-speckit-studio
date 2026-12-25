# Feature Specification: Persistent Agent Sessions

**Feature Branch**: `001-persistent-agent-sessions`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "currently every we refresh the web agents session are lost from web and cannot have mutiple session at once per project as well and cannot view history list of sessions as well."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Agent chat survives a page refresh (Priority: P1)

A user is chatting with an agent about a project in the web studio. They refresh the page, the browser tab reloads, or they open the studio in a new tab. They come back to the same chat with the whole conversation visible. If the agent was still working, it keeps going and its output keeps streaming in.

**Why this priority**: Losing a conversation on refresh throws away the user's work and the agent's context. It is the most painful of the three problems, and the other two stories build on sessions that last.

**Independent Test**: Start a chat and send a prompt. Refresh while the agent is replying. The same chat reopens with every earlier message plus the reply as it continues, and the user can send another prompt into it.

**Acceptance Scenarios**:

1. **Given** an open chat with several exchanges, **When** the user refreshes the page, **Then** the same chat reopens automatically with every earlier message, tool call, and permission decision shown in order.
2. **Given** the agent is mid-reply, **When** the user refreshes, **Then** the reply carries on from where it got to, without duplicated or missing content.
3. **Given** an open chat in one tab, **When** the user opens the same project's agent page in a second tab, **Then** the chat is listed there and opening it shows the same conversation.
4. **Given** a pending permission request, **When** the user refreshes, **Then** the request is still shown and can still be answered.

---

### User Story 2 - Run several agent sessions at once in one project (Priority: P2)

A user wants two or more agent conversations going in the same project at the same time, for example one drafting a spec while another reviews code. They can start a new session without ending the current one, switch between running sessions, and each session keeps its own conversation and agent state.

**Why this priority**: This removes a workflow limit. It only works once sessions survive refreshes and switching (P1).

**Independent Test**: In one project, start session A and send a prompt. Start session B and send a different prompt. Switch back and forth: each keeps its own transcript, both make progress, and neither is ended by the switch.

**Acceptance Scenarios**:

1. **Given** a running session in a project, **When** the user starts a new session, **Then** the new session opens and the first keeps running in the background.
2. **Given** two running sessions, **When** the user switches from one to the other, **Then** each shows only its own conversation and anything that happened while it was out of view.
3. **Given** a background session that needs attention (waiting on a permission, finished, or failed), **When** the user is viewing another session, **Then** the session list marks the background session so the user can see it needs them.
4. **Given** the limit on running sessions has been reached, **When** the user tries to start another, **Then** they get a clear message naming the limit and how to free a slot (end a running session).

---

### User Story 3 - Browse and reopen past sessions (Priority: P3)

A user wants to find an earlier agent conversation for a project, including ones that have ended. They open a session history list for the project, scan it by title, agent, and time, and open any entry to read the full conversation.

**Why this priority**: History is valuable for recall and auditing. It depends on sessions being stored (P1) and is less urgent than not losing current work.

**Independent Test**: Run and end two sessions in a project. Open the history list: both appear, newest first, with title, agent, start time, and status. Opening one shows its full transcript.

**Acceptance Scenarios**:

1. **Given** a project with past and running sessions, **When** the user opens the session history, **Then** they see every session for that project, newest activity first, each with a title, agent name, start time, last activity time, and status (running, ended, failed).
2. **Given** an ended session in the list, **When** the user opens it, **Then** the full transcript is shown and clearly marked as ended. It is read-only (FR-012), and the user can start a new session from there.
3. **Given** sessions in several projects, **When** the user views one project's history, **Then** only that project's sessions appear.
4. **Given** a session the user no longer wants, **When** they delete it from history and confirm, **Then** it disappears from the list and cannot be opened again.

---

### Edge Cases

- **The service hosting agents restarts**: stored transcripts are kept and shown as ended and read-only. They are never silently lost.
- **An agent process crashes mid-session**: the session is marked failed, the transcript up to the crash is kept, and the user sees why it failed.
- **A refresh happens while a prompt is being sent**: the prompt is either recorded once or visibly not sent, never sent twice.
- **A refresh happens while the agent is waiting for permission**: the request stays answerable (Story 1, scenario 4).
- **A session was opened in another tab and then ended or deleted there**: the other tab shows it as ended or removed on its next update, with no error loop.
- **A very long transcript (thousands of events)**: the most recent part shows quickly, and the user can scroll back through the rest.
- **The project is removed or unregistered**: its sessions no longer appear in any list.
- **The stored record of the last-open session points to one that no longer exists**: the page falls back to the most recent session, or to an empty "start a session" state, without an error.

## Requirements *(mandatory)*

### Functional Requirements

**Persistence across refresh (P1)**

- **FR-001**: System MUST keep each agent session's full transcript (user prompts, agent messages, tool calls, plans, permission requests and decisions, status changes) independently of any browser tab, so reloading or opening a new tab does not lose it.
- **FR-002**: System MUST reopen the user's last-active session for a project automatically when they return to that project's agent page, in the same tab or a new one.
- **FR-003**: System MUST keep streaming a running session's live output after a reconnect, without duplicating or dropping events that came in while the user was disconnected.
- **FR-004**: System MUST keep pending permission requests answerable after a refresh or reconnect.
- **FR-005**: System MUST keep stored transcripts across a restart of the service that hosts agents. Sessions that were running at restart are marked ended and kept read-only, not removed.

**Concurrent sessions (P2)**

- **FR-006**: Users MUST be able to start a new session in a project while other sessions in that project are still running.
- **FR-007**: Users MUST be able to switch between a project's running sessions without ending, pausing, or disturbing any of them.
- **FR-008**: System MUST show, for every session in the list, whether it is working, waiting for the user (for example, a pending permission), idle, ended, or failed.
- **FR-009**: System MUST enforce a set limit on how many sessions run at once and tell the user clearly when it is reached. The existing gateway-wide limit is reused.
- **FR-010**: Users MUST be able to end a running session on purpose. Ending keeps its transcript in history.

**Session history (P3)**

- **FR-011**: Users MUST be able to view a list of all sessions for the current project, running and ended, sorted by most recent activity, showing title, agent, start time, last activity time, and status.
- **FR-012**: Users MUST be able to open any past session and read its full transcript. Ended sessions are read-only and cannot be resumed; to continue that work, the user starts a new session.
- **FR-013**: System MUST give each session a readable title by default, taken from its first prompt (shortened), and users MUST be able to rename it.
- **FR-014**: Users MUST be able to delete a session from history after confirming. Deletion permanently removes its transcript.
- **FR-015**: System MUST show only the sessions of the project being viewed.
- **FR-016**: System MUST keep session history until the user deletes it. Nothing expires automatically.

**Access**

- **FR-017**: System MUST let only callers who are allowed to access a project list, open, or delete that project's sessions.

### Key Entities

- **Agent Session**: One conversation between a user and one agent harness within one project. Attributes: identifier, project, agent, title, status (starting, working, waiting for user, idle, ended, failed), whether Spec Kit tools are on, created time, last activity time, end reason if any.
- **Transcript Event**: One ordered entry in a session's conversation. Types: user prompt, agent message chunk, tool call and its updates, plan, permission request and its decision, mode or config change, status change. Each event has a position in its session's sequence so a reconnecting viewer can pick up exactly where they left off.
- **Last-Active Session Pointer**: Per project, the session the user most recently had open. It is used to reopen that session on return.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of sessions keep their full transcript after a page refresh. In testing, no messages are lost or duplicated across 20 refreshes taken mid-reply.
- **SC-002**: After a refresh, the user is back in their previous session with the latest messages visible within 2 seconds.
- **SC-003**: A user can have at least 3 sessions running at once in one project, and switching between them takes under 1 second with no effect on the other sessions.
- **SC-004**: A user can find and open a past session from the history list in under 15 seconds for a project with up to 100 sessions.
- **SC-005**: 100% of transcripts are still readable after a restart of the service that hosts agents.
- **SC-006**: Reports from users of losing agent conversations drop to zero after release.

## Assumptions

- "Web" means the Spec Kit Studio web app's agent chat page. The CLI, MCP, and other clients are out of scope, but the stored sessions should not stop them being added later.
- Sessions are stored by the gateway service that already runs agent processes, not in the browser. That is what lets them outlive a tab, a new tab, or a service restart. Browser storage holds at most the last-active session pointer.
- This is a single-user or trusted-team tool. Project-level access control is enough, and sessions are not scoped per user within a project.
- Resuming ended sessions (continuing the same agent conversation) is out of scope for v1 and may be added later.
- Session history has no automatic expiry. Users delete sessions themselves (FR-014).
- The existing gateway-wide limit on running sessions stays in place. Ended sessions in history do not count toward it.
- Searching inside transcript text, exporting sessions, and sharing sessions are out of scope for this feature.
