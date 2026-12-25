# Implementation Plan: Project Group Workspace Agent Skill

**Branch**: `023-group-workspace-skill` | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/023-group-workspace-skill/spec.md`

## Summary

Rework Spec Kit Studio's Project Groups feature so every Project Group automatically provisions and maintains a standards-compliant **Group Workspace Agent Skill** (`project-group-workspace`) that teaches coding agents (1) that every linked member subdirectory is a symbolic link to an independent external repository, (2) how to browse and search files reliably across symlinked members without being tripped up by default symlink-skipping tools, and (3) how to inspect shell scripts before execution and run project-scoped commands from each member's resolved canonical directory.

Technical approach (from [research.md](./research.md)):
- Provision real, owner-only (`0700`/`0600`) atomic skill files into both `.agents/skills/project-group-workspace/` and `.claude/skills/project-group-workspace/` inside each group root (`SKILL.md`, `references/symlink-playbook.md`, and live per-group `references/members.md`), while also bundling the static skill in `apps/speckit-mcp/skills/project-group-workspace/` as `skill://` MCP resources.
- Automatically upgrade pre-existing groups on startup (in read-write mode via additive `skillProvisionedVersion` tracking), synchronize on every group/member mutation and `.specify` initialization inside `KeyedMutex`, expose pure-read drift detection (`synced` / `missing` / `outdated` / `error`) + `POST /v1/groups/:groupId/skill/sync`, and separate `managedEntries` from `ownedEntries` in group deletion previews and the Web UI.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 20` (`>= 22` for `apps/speckit-acp`)  
**Primary Dependencies**: NestJS 12 + Fastify 5 + Zod 4 (`apps/speckit-rest`), `@modelcontextprotocol/sdk` (`apps/speckit-mcp`), `@speckit-studio/client` (`packages/client`), React 19 + Vite 6 + `@astryxdesign/core` (`apps/speckit-web`) — zero new third-party dependencies  
**Storage**: Local filesystem (`<stateDir>/groups.json` atomic JSON state + managed skill files inside `<groupsDir>/<groupId>/.agents/skills/project-group-workspace` and `.claude/skills/project-group-workspace`)  
**Testing**: Vitest 5 deterministic unit/integration suites (no network, temp dirs, local `fake-specify.mjs` fixture, React Testing Library for `apps/speckit-web`)  
**Target Platform**: macOS and Linux host-mode Project Group workspaces  
**Project Type**: pnpm monorepo (REST backend, typed client SDK, MCP server, React web UI)  
**Performance Goals**: Skill sync completes in `< 50ms` locally (well within SC-004's `< 1s` target); pure-read hash inspection adds `< 5ms` per group  
**Constraints**: Zero writes in read-only mode; fail-closed symlink-escape checks (`lstat` on every managed path segment); `0700` dirs / `0600` files via atomic temp+rename; zero secrets or env vars in generated skill files; WCAG AA accessible Web UI  
**Scale/Scope**: Up to `MAX_GROUP_MEMBERS` (100) linked members per group; 4 workspace packages touched (`apps/speckit-rest`, `packages/client`, `apps/speckit-mcp`, `apps/speckit-web`)

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design.*

| Principle | Pre-Design Status | Post-Design Status | Notes |
| --- | --- | --- | --- |
| **I. Spec-First & Contract-Driven Development** | PASS | PASS | Spec validated ([spec.md](./spec.md)); additive REST, OpenAPI, Client SDK, MCP, and Skill Package contracts specified in [contracts/](./contracts/); structured error envelopes preserved. |
| **II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)** | PASS | PASS | New sync endpoint sits behind API-key auth + `@Mutating()`; every managed skill path component is checked with `lstat()` (never following symlinks, failing closed with `409 unexpected_skill_entry`); Markdown cell values are sanitized; zero secrets/env vars enter skill rendering; `shell: false` preserved. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS | PASS | Red-green-refactor deterministic tests planned across `speckit-rest`, `client`, `speckit-mcp` (including static skill parity test), and `speckit-web`, plus a real-symlink functional playbook verification test using temp directories and `fake-specify.mjs`. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS | PASS | `groups.json` gains only optional additive fields (`skillProvisionedVersion`, `skillSyncedAt`, schema `version: 1` backwards-compatible); all files written atomically with `0600`/`0700` permissions; deletion preview accurately separates `managedEntries` from `ownedEntries` while keeping `confirm: true` gate and leaving external repos untouched. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | PASS | Two small cohesive files in `apps/speckit-rest/src/modules/groups/` (`group-skill-content.ts`, `group-skill.service.ts`), zero speculative shared packages, zero new npm dependencies, Astryx (`@astryxdesign/core`) UI components with WCAG AA text + status indicators (never color alone). |
| **VI. Observability, Auditability & Bounded Execution** | PASS | PASS | `@TelemetryMeta({ action: "group_skill_sync" })` emits structured audit entries for syncs and failures without logging sensitive content; deletion preview traversal is bounded and symlink-safe. |

## Project Structure

### Documentation (this feature)

```text
specs/023-group-workspace-skill/
├── plan.md                      # This file (/speckit-plan output)
├── research.md                  # Phase 0 architectural decisions & alternatives
├── data-model.md                # Phase 1 persisted/live entities & state machine
├── quickstart.md                # Phase 1 end-to-end validation guide
├── contracts/
│   ├── rest-api.md              # REST, OpenAPI, Client SDK, MCP & UI contracts
│   └── skill-package.md         # Agent Skills SKILL.md, playbook & members.md spec
├── checklists/
│   └── requirements.md          # Spec quality validation checklist
└── tasks.md                     # Phase 2 output (/speckit-tasks - not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── src/modules/
│   ├── groups/
│   │   ├── group-fs.ts                 # Extend PersistedGroup, GroupInfo, GroupDeletionPreview types & loader
│   │   ├── group-skill-content.ts      # NEW: Static SKILL.md & symlink-playbook.md + sanitized members.md renderer
│   │   ├── group-skill.service.ts      # NEW: Symlink-safe atomic provisioning, hash inspection & deletion classification
│   │   ├── group-registry.service.ts   # Startup legacy upgrade, auto-sync hooks, explicit syncSkill(), updated deletion preview
│   │   ├── group-members.service.ts    # Trigger skill sync after member link/unlink/update/repair
│   │   ├── groups-init.service.ts      # Re-sync skill inside mutex after specify init --here
│   │   ├── groups.controller.ts        # Add POST /v1/groups/:groupId/skill/sync (@Mutating, @TelemetryMeta)
│   │   └── groups.module.ts            # Register GroupSkillService provider
│   └── meta/
│       └── openapi-paths.ts            # Document POST /v1/groups/{groupId}/skill/sync & updated group schemas
└── test/
    ├── groups.test.ts                  # Update existing expectations (additive skill & managedEntries fields)
    └── group-skill.test.ts             # NEW: Full provisioning, sync, upgrade, drift, init coexistence, symlink-guard, readonly & playbook tests

packages/client/
└── src/
    ├── types.ts                        # Add GroupSkillStatus, GroupSkillInfo; extend GroupInfo & GroupDeletionPreview
    └── browser.ts                      # Add syncGroupSkill(groupId)

apps/speckit-mcp/
├── skills/
│   └── project-group-workspace/        # NEW: Bundled Agent Skill served at skill://project-group-workspace/*
│       ├── SKILL.md
│       └── references/
│           └── symlink-playbook.md
├── src/
│   └── server.ts                       # Reference skill URI in group tools; register speckit_sync_group_skill (read-write only)
└── test/
    ├── skills-resources.test.ts        # Verify project-group-workspace resources & parity with speckit-rest content
    └── groups-mcp.test.ts              # Test speckit_sync_group_skill (read-write & readonly omission)

apps/speckit-web/
└── src/components/groups/
    ├── group-members-panel.tsx         # Accessible Agent Skill status card + Sync/Refresh action
    ├── group-members-canvas-tab.tsx    # Compact Agent Skill status & Sync action in chat side canvas
    ├── delete-group-dialog.tsx         # Separate ownedEntries warning from calm managedEntries note
    └── groups-ui.test.tsx              # Unit tests for skill badges/sync button, readonly mode & deletion preview separation
```

**Structure Decision**: Extends the existing feature-colocated modules across the 4 affected monorepo workspaces (`apps/speckit-rest`, `packages/client`, `apps/speckit-mcp`, `apps/speckit-web`) without introducing new packages or services, preserving clean Presentation → Gateway/MCP → Data/IO layering.

## Complexity Tracking

No Constitution Check violations. Every design decision aligns directly with the minimal, cohesive architecture and security boundaries defined in `.specify/memory/constitution.md`.
