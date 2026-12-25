# Quickstart & Validation Guide: `@speckit-studio/specify-cli`

**Feature**: `010-specify-cli-package`

## Prerequisites

- Node.js `>= 20.19` and `pnpm@12`
- From repository root: `pnpm install`

## 1. Standalone Package Validation (No REST Server Required)

Verify the extracted package builds, typechecks, and passes all standalone tests (validation, drift, runner, parsers, version check, SDD helpers, MCP stdio bridge, and `SpecifyCli` facade):

```bash
pnpm --filter @speckit-studio/specify-cli build
pnpm --filter @speckit-studio/specify-cli typecheck
pnpm --filter @speckit-studio/specify-cli test
```

**Expected outcomes**:
- Zero TypeScript errors; `packages/specify-cli/dist/` contains ESM `.js` + `.d.ts` files with zero CJS artifacts and zero runtime dependencies in `packages/specify-cli/package.json`.
- `test/drift.test.ts` confirms 100% alignment between `COMMANDS` (93 commands) and `tools/cli-tree.json` in under 2 seconds offline.
- `test/validate.test.ts`, `test/runner.test.ts`, `test/parsers.test.ts`, `test/version.test.ts`, `test/sdd.test.ts`, `test/mcp-bridge.test.ts`, and `test/client.test.ts` all pass deterministically using the local `fake-specify.mjs` fixture.

## 2. Monorepo Build, Typecheck & Full Regression Suite

Verify `packages/specify-cli` builds before `apps/speckit-rest` and all workspace consumers pass with zero regressions:

```bash
pnpm build
pnpm typecheck
pnpm test
```

**Expected outcomes**:
- `pnpm build` builds `@speckit-studio/specify-cli` before `speckit-rest` and `speckit-mcp`.
- `pnpm typecheck` succeeds across all 8 workspace packages.
- `pnpm test` passes across `@speckit-studio/specify-cli`, `speckit-rest`, `speckit-mcp`, `speckit-acp`, `speckit-web`, and `@speckit-studio/sandbox-sdk`.

## 3. Optional Live Upstream CLI Drift Check & Snapshot Refresh

When upgrading the host's installed `specify` CLI:

```bash
SPECIFY_PYTHON=/path/to/specify/venv/bin/python pnpm test:live
pnpm dump-cli   # updates packages/specify-cli/tools/cli-tree.json
```

## 4. Reference Contracts

- Public library API: [contracts/public-api.md](./contracts/public-api.md)
- REST integration & parity: [contracts/rest-integration.md](./contracts/rest-integration.md)
- Domain entities & state transitions: [data-model.md](./data-model.md)
