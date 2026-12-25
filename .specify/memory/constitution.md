<!--
Sync Impact Report
- Version change: 1.0.0 → 2.0.0 (MAJOR: redefines Principle II to support cloud deployments without strict loopback-only Host locks on speckit-rest and replaces mandatory token scopes/session-token revocation with flat unscoped API-key authentication)
- Modified principles:
  - II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE) → II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)
  - VI. Observability, Auditability & Bounded Execution (updated caller identity terminology from scopes to key identities)
- Modified sections:
  - Security, Isolation & Data Integrity (updated environment scrubbing wording to cover SPECKIT_REST_* and API keys)
  - Development Workflow & Quality Gates (corrected drift test path to packages/specify-cli/test/drift.test.ts)
- Added sections: None
- Removed sections: None
- Follow-up TODOs: None
-->
# Spec Kit Studio Constitution

## Core Principles

### I. Spec-First & Contract-Driven Development

Every feature and behavioral change MUST begin with a specification defining observable acceptance criteria, edge cases, and error paths before implementation begins. API, protocol, and data contracts MUST be defined explicitly—including OpenAPI updates in `apps/speckit-rest` and typed SDK updates in `packages/client`—before code is written. Public and inter-service contracts MUST evolve additively unless a breaking change is explicitly versioned and approved. All error responses MUST use structured envelopes (`{ error: { code, message, details? } }`) with accurate HTTP status codes, and errors MUST NEVER be silently swallowed.

### II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)

Studio services (`speckit-rest`, `speckit-acp`, `speckit-web`) MUST bind to loopback interfaces (`127.0.0.1`) by default for safe local operation, while allowing explicit non-loopback binding (such as `0.0.0.0` or `::`) and non-loopback `Host` headers when deployed to cloud or container environments. Browser-facing HTTP endpoints MUST enforce `Origin`/CSRF validation (`403 bad_origin`) for cross-origin requests unless explicitly allowlisted. Every untrusted input—including HTTP payloads, path arguments, external CLI output, and LLM/agent protocol messages—MUST be validated and size-bounded at the entry point. Subprocesses MUST execute via allowlisted binaries and discrete `argv` arrays with `shell: false`; shell string interpolation is strictly prohibited. Path arguments MUST remain confined to registered project roots without traversing symlinks outside allowed boundaries. Protected endpoints MUST fail closed behind API-key authentication; secrets, API keys, and model-provider credentials MUST NEVER appear in source code, logs, error details, or untrusted contexts, and API keys MUST be hashed and verified in constant time via SHA-256 without timing short-circuits. When sandboxing or isolation is requested, Studio MUST fail closed with an explicit coded error and MUST NEVER fall back to unsandboxed execution.

### III. Test-First Verification (NON-NEGOTIABLE)

All new behavior MUST ship with automated tests written to fail before implementation (red-green-refactor), and every bug fix MUST ship with a regression test reproducing the defect before the fix. Unit and service integration tests MUST be deterministic and run without network access or live external daemons, using in-memory databases and local test fixtures (`fake-agent.mjs`, `fake-specify.mjs`, `fake-sbx.mjs`). Existing tests MUST NOT be weakened, deleted, or trivially satisfied to force a green run; modifying a test requires the same justification as changing a specification.

### IV. Reversible Persistence & Human-Gated Irreversible Actions

Relational storage (such as `apps/speckit-acp` SQLite via Drizzle) MUST use parameterized queries with explicit column selection (no `SELECT *`), single-column primary keys (`id`), and lifecycle timestamps (`created_at`/`updated_at`) on persisted entities. Database migrations MUST be append-only and reversible (paired with a `.down.sql` rollback script). Local state files and API key files MUST use owner-only permissions (`0600` files, `0700` directories) and atomic temp-file-plus-rename writes. Irreversible operations—database migrations, destructive CLI actions, deleting unexported agent work, and overwriting git branches—MUST require explicit human review or confirmation (`confirm: true` / `discard=true`) and MUST NEVER silently destroy user state.

### V. Cohesive, Minimal Architecture & Accessible UI

Implementations MUST deliver the minimum code required by the specification without speculative abstractions or premature shared packages; prefer writing small utilities twice before abstracting a shared workspace package. Code MUST be organized by feature in small, cohesive modules (targeting ~300 lines per file), preserving clear boundaries between Presentation (`apps/speckit-web`), Domain/Gateway (`apps/speckit-acp`, `apps/speckit-mcp`), and Data/IO (`apps/speckit-rest`). Every new third-party dependency MUST be verified against its package registry before installation. Web UI MUST reuse Astryx (`@astryxdesign/core`) components and design tokens—no hardcoded visual values—and MUST satisfy WCAG AA accessibility: semantic HTML, keyboard operability, labelled form controls with inline errors, and status never conveyed by color alone.

### VI. Observability, Auditability & Bounded Execution

Security-relevant operations—authentication, project registration changes, job execution, sandboxed session lifecycle, and orphan cleanup—MUST produce structured logs or append-only audit entries recording timestamps, correlation/entity IDs, caller key identities, modes, and outcomes while excluding raw secrets, API keys, and sensitive user or agent answer content. Every subprocess, CLI availability probe, and inter-service HTTP request MUST enforce explicit timeouts, bounded stream/payload sizes, and complete process-group and resource cleanup on completion, error, cancellation, timeout, or service restart.

## Security, Isolation & Data Integrity

- **Workspace runtime baseline**: pnpm monorepo with strict ESM TypeScript 5.9 (`tsconfig.base.json`), Node.js `>= 20` (`>= 22` for `apps/speckit-acp` with `better-sqlite3`), Fastify 5, React 19 + Vite 6, and Vitest 5.
- **Optional external tools**: External CLIs (`specify`, `docker agent`, `sbx`, coding agents) MUST be detected at runtime with clear install or sign-in guidance; Studio MUST NEVER install external tools or modify machine-wide host security policies on the user's behalf.
- **No transcript hoarding**: `apps/speckit-acp` persists session metadata and lifecycle state only; conversation transcripts remain owned by the underlying agent runtime unless explicitly required by a ratified specification.
- **Environment scrubbing**: Child processes spawned by Studio MUST have internal Studio configuration and credential environment variables (`SPECKIT_REST_*`, caller API keys) scrubbed unless explicitly required by an authenticated MCP/tooling boundary defined in the spec.

## Development Workflow & Quality Gates

- **Verification ladder**: Before merge, changes MUST pass workspace typechecks (`pnpm typecheck`), builds (`pnpm build`), deterministic test suites (`pnpm test`), and Spec Kit CLI drift detection (`packages/specify-cli/test/drift.test.ts`).
- **Focused increments**: Changes MUST be decomposed into small, reviewable, single-concern increments with atomic conventional commits (`<type>(<scope>): <summary>`). Unrelated formatting or refactoring MUST NOT be mixed into feature diffs.
- **Human review gate**: Every change—especially AI-generated code, security boundary changes, and database migrations—MUST undergo human review for intent match, architecture fit, security, and rollback safety.
- **Documentation as context**: Security boundaries (`docs/security.md`), configuration variables (`docs/configuration.md`), API contracts (`apps/speckit-rest/src/modules/meta/openapi.ts`, `specs/*/contracts/`), and service READMEs MUST be updated alongside behavioral changes.

## Governance

This constitution supersedes ad-hoc conventions across the `speckit-studio` monorepo. Every feature plan (`plan.md`), specification analysis (`/speckit-analyze`), and pull request MUST verify compliance with these principles. Any unavoidable deviation or added complexity (such as exceeding file-size targets or duplicating a small helper) MUST be explicitly justified in the feature plan's Complexity Tracking table.

Amendments require a documented rationale, explicit human approval, a semantic version bump, and an updated `Last Amended` date:

- **MAJOR**: Removal or backward-incompatible redefinition of an existing principle or non-negotiable rule.
- **MINOR**: Addition of a new principle or section, or material expansion of mandatory governance rules.
- **PATCH**: Clarifications, wording improvements, or non-semantic refinements.

**Version**: 2.0.0 | **Ratified**: 2026-11-29 | **Last Amended**: 2026-12-06
