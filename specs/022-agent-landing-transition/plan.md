# Implementation Plan: Deferred Project Session Spin-Up & Smooth Landing Transition

**Branch**: `022-agent-landing-transition` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/022-agent-landing-transition/spec.md`

## Summary

Defer opening a project (or project group) from the Agent landing view (`#/`) until the user submits their first message and the agent completes full session spin-up, then smoothly transition into the open project/group session view with its right-hand workspace sidebar (Spec, Agent & Skills—and Members for groups).

Technically, this is achieved cleanly within `apps/speckit-web` by:
1. Staging the selected project or group in `#/` landing state (via a small pure state helper `landing-transition.ts`) without mutating the hash route, opening the right sidebar, or spawning a session.
2. Keeping `<AgentChatPage>` mounted at a unified, transition-preserving React tree position across `#/`, project `agent`, and group `agent`/`members` routes so committing a landing transition never unmounts `ConversationView`, `useAgentSession`, or `<LayoutPanel>`.
3. Deferring session activation & route commit in `useGatewaySessions` / `useAgentChat` until both `gateway.createSession(...)` and `gateway.prompt(...)` succeed (with optimistic user-turn feedback, duplicate-submit guard, best-effort orphan session cleanup on prompt failure, and navigation-away cancellation).
4. Keeping Astryx's `<LayoutPanel resizable={canvasResize}>` mounted in collapsed (`0px`) state on `#/` (with right-edge chrome hidden) so flipping `isLandingMode` from `true` -> `false` natively glides the right-hand workspace sidebar open while reflowing the conversation column and respecting `prefers-reduced-motion`.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), React 19, Vite 6  
**Primary Dependencies**: `@astryxdesign/core` (`Layout`, `LayoutPanel`, `Resizable`/`useResizable`, `ChatLayout`, `ChatComposerDrawer`, `Selector`, `Banner`, `Text`, `Spinner`), `lucide-react`, `@speckit-studio/client/browser`  
**Storage**: N/A (transient client-side React state + existing browser `localStorage` active-session pointer and panel width `autoSaveId`)  
**Testing**: Vitest 5 (`apps/speckit-web` unit & SSR/DOM component tests with `react-dom/server` / React testing helpers, plus workspace `pnpm typecheck`, `pnpm build`, `pnpm test`)  
**Target Platform**: Modern desktop & responsive web browsers (Chromium, WebKit/Safari, Firefox)  
**Project Type**: Web application frontend (`apps/speckit-web` inside the `speckit-studio` pnpm monorepo)  
**Performance Goals**: Immediate (<150 ms) in-place feedback on first-message submit; smooth 200–400 ms right-sidebar glide and column reflow on transition (0 ms / instant under `prefers-reduced-motion: reduce`); 0 empty-landing flashes and 0 extra session creations before submit  
**Constraints**: Zero backend API or DB changes; zero new npm dependencies; strict WCAG AA accessibility (keyboard operability, `role="status"`/`aria-live="polite"`, non-color-only cues, reduced motion); Astryx token-only styling (`--duration-medium`, `--ease-entrance`)  
**Scale/Scope**: Single frontend feature slice touching ~6 existing files and 1 new pure helper module in `apps/speckit-web`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Pre-Research Gate | Post-Design Re-Check | Evidence / Notes |
|---|---|---|---|
| **I. Spec-First & Contract-Driven Development** | PASS | PASS | Spec validated (16/16 checklist items in `checklists/requirements.md`); no REST/ACP wire contract changes needed; internal UI/hook contracts documented in `contracts/landing-transition-contract.md`. Errors surface via structured user-facing banners and are never swallowed. |
| **II. Defense-in-Depth & Secure API-Key Boundaries** | PASS | PASS | Pure client-side presentation/state change inside `apps/speckit-web`; preserves API-key auth, origin/CSRF boundaries, and fail-closed sandbox rules (staging a Project Group immediately disables sandbox options). |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS | PASS | Deterministic Vitest unit and component tests planned for every user story and edge case (red-green-refactor) with mocked `AcpGatewayClient` and in-memory `Storage`—zero network or live daemon dependency. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS | PASS | No database schema/migration changes; best-effort cleanup on failed first-prompt delivery only removes the just-created 0-turn session with zero user-authored work. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | PASS | Reuses Astryx `LayoutPanel` + `useResizable` + `ChatComposerDrawer` + motion tokens (`--duration-medium`, `--ease-entrance`); zero new third-party dependencies; small cohesive modules (<300 lines for new `landing-transition.ts`); WCAG AA keyboard & screen-reader announcements + `prefers-reduced-motion`. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | PASS | No new subprocesses or unbounded timers; relies on existing bounded ACP gateway requests and deterministic epoch-based cancellation if user navigates away mid-spin-up. |

**Gate Decision**: PASS — Zero constitution violations.

## Project Structure

### Documentation (this feature)

```text
specs/022-agent-landing-transition/
├── plan.md                                      # This file (/speckit-plan output)
├── research.md                                  # Phase 0 research & architectural decisions
├── data-model.md                                # Phase 1 transient client-side state models
├── quickstart.md                                # Phase 1 automated & visual validation guide
├── checklists/
│   └── requirements.md                          # Spec quality checklist
├── contracts/
│   └── landing-transition-contract.md           # Phase 1 component, hook & motion contracts
└── tasks.md                                     # Phase 2 output (/speckit-tasks - not created here)
```

### Source Code (repository root)

```text
apps/speckit-web/src/
├── app.tsx                                      # Staged landing workspace state, unified AgentChatPage slot & transition-preserving surface key
├── styles.css                                   # Token-based .sk-spec-canvas-enter fade/slide animation with prefers-reduced-motion override
└── components/
    ├── project-page.tsx                         # Cleaned-up non-agent project routing (specs/workspaces) & props alignment
    ├── groups/
    │   └── group-page.tsx                       # Group non-agent routing (specs/workspaces) & shared groupWorkspace builder helper
    └── agent/
        ├── landing-transition.ts                # NEW: Pure state helpers (phase resolution, availability check, hash commit, surface key)
        ├── landing-transition.test.ts           # NEW: Unit tests for landing-transition helpers & state transitions
        ├── composer-project-drawer.tsx          # Controlled selectedTarget, disabled spin-up lock, accessible status text
        ├── composer-project-drawer.test.tsx     # Updated + new tests for staged selection, switching, and spinning-up state
        ├── use-gateway-sessions.ts              # deferActivation option on startSession + activateSession helper
        ├── use-agent-chat.ts                    # Deferred landing spin-up, pre-submit draft/image retention, failure cleanup, nav-away cancellation
        ├── use-agent-chat.test.tsx              # Component/hook tests for deferred spin-up, failure recovery, duplicate guard & smooth sidebar state
        └── agent-chat-page.tsx                  # Always-mounted collapsible LayoutPanel for smooth glide, landing drawer wiring, SpecCanvas enter wrapper
```

**Structure Decision**: Scoped strictly to the existing `apps/speckit-web` React frontend within the `speckit-studio` monorepo. Feature logic stays co-located in `apps/speckit-web/src/components/agent/` (with a small pure module `landing-transition.ts` for deterministic unit testing and minimal orchestration in `app.tsx`), avoiding speculative cross-package abstractions or backend churn.

## Complexity Tracking

No constitution violations to justify.
