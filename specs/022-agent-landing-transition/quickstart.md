# Quickstart & Validation Guide: Deferred Project Session Spin-Up & Smooth Landing Transition

**Feature**: `022-agent-landing-transition`  
**Spec**: [spec.md](./spec.md) · **Data Model**: [data-model.md](./data-model.md) · **Contracts**: [landing-transition-contract.md](./contracts/landing-transition-contract.md)

## Prerequisites

- Node.js `>= 22`, pnpm workspace installed (`pnpm install`).
- For live browser visual verification: running `speckit-rest`, `speckit-acp`, and `speckit-web` (or dev servers with at least two registered projects and one project group).

## 1. Automated Verification Commands

Run the full verification ladder from the repository root:

```bash
# 1. Targeted unit & component tests for the landing transition feature
pnpm --filter speckit-web test -- landing-transition composer-project-drawer use-agent-chat

# 2. Full web test suite
pnpm --filter speckit-web test

# 3. Workspace typecheck, build, and full deterministic test suite
pnpm typecheck
pnpm build
pnpm test
```

## 2. Manual / Visual End-to-End Validation Scenarios

### Scenario A — Deferred Selection & Pre-Submit Workspace Switching (US1)
1. Open Spec Kit Studio at `#/` (Agent landing view).
2. Verify:
   - Composer shows `Select a project…` and `"Choose a project to start chatting"`.
   - Submit button is disabled even if you type text.
   - No right-hand workspace sidebar, resize divider, or reopen toggle is visible.
3. Choose Project A in the composer selector.
4. Verify:
   - URL stays `#/` (no jump).
   - Right-hand workspace sidebar stays hidden.
   - Left sidebar does not select Project A yet, and no session is created.
   - Selector displays Project A and helper text updates to ready state.
5. Type a draft message (and optionally attach an image), then switch the selector to Project B (and then to a Project Group).
6. Verify:
   - You stay on `#/`.
   - Your draft text (and compatible attachments) remain intact.
   - Sandbox toggle disables with group explanation when a Project Group is staged and re-enables when switching back to a Project.

### Scenario B — Full Spin-Up & Smooth Transition with Right Sidebar (US2 & US3)
1. With Project B (or a Project Group) staged and a message typed on `#/`, press `Enter` or click Send.
2. Verify immediately (<150 ms):
   - Your submitted message and `"Connecting to <Agent>…"` / `"Starting <Agent>…"` status appear immediately.
   - Pressing `Enter` again does not trigger a duplicate session.
   - URL remains `#/` and the right-hand workspace sidebar remains hidden while spin-up is in progress.
3. Wait for agent spin-up to complete.
4. Verify:
   - URL updates to `#/projects/<id>/sessions/<sessionId>` (or `#/groups/<id>/sessions/<sessionId>`).
   - The right-hand workspace sidebar (Spec, Agent & Skills—plus Members for groups) smoothly glides open while the conversation column reflows cleanly, with zero flash back to `"What are we building today?"` and zero lost transcript/streaming text.
   - The composer project-picker drawer disappears and the left sidebar highlights the opened project and new session.
5. Press the browser **Back** button: verify clean return to `#/` with no redirect loop. Reload on the session URL: verify the live session loads directly without replaying the landing transition.

### Scenario C — Spin-Up Failure Recovery (US2)
1. Stop `speckit-acp` (or trigger a simulated spin-up/prompt error) after staging a project and typing a draft on `#/`.
2. Submit the message.
3. Verify:
   - You remain on `#/` with no right-hand workspace sidebar opened.
   - An actionable error banner explains the failure.
   - Your staged project, typed draft, and staged attachments remain intact for retry.

### Scenario D — Reduced Motion & Direct Navigation (US3 & US4)
1. Enable OS/browser `prefers-reduced-motion: reduce` and repeat Scenario B: verify the right-hand sidebar opens instantaneously with zero layout flicker or animation glitches.
2. From `#/`, click a project or existing session directly in the left navigation sidebar (or via `⌘K` command palette): verify it opens the project/session view immediately with its right-hand workspace sidebar as before.
