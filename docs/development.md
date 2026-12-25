# Development & Maintenance

[← Docs Home](./README.md)

## Repository layout

```text
spec-kit-rest/
├── pnpm-workspace.yaml
├── package.json                  # Root monorepo scripts (pnpm build / typecheck / test)
├── tsconfig.base.json            # Shared strict ESM TypeScript config
├── apps/
│   ├── speckit-rest/             # Localhost NestJS v12 (Fastify 5, ESM) REST API server (93 CLI routes + SDD + Scalar /docs/)
│   │   ├── src/
│   │   └── test/
│   ├── speckit-mcp/              # Read/write MCP server backed by @speckit-studio/client
│   │   ├── src/
│   │   └── test/
│   └── speckit-web/              # React 19 + Vite + Astryx Design System web dashboard
│       └── src/
├── packages/
│   ├── client/                   # @speckit-studio/client (+ /browser) typed HTTP SDK & shared types
│   │   └── src/
│   ├── sandbox-sdk/              # @speckit-studio/sandbox-sdk typed Docker Sandboxes (sbx) CLI wrapper
│   │   └── src/
│   └── specify-cli/              # @speckit-studio/specify-cli typed zero-dependency `specify` CLI wrapper + drift snapshot
│       ├── src/
│       ├── test/
│       └── tools/                # dump_cli.py + cli-tree.json drift snapshot
└── docs/                         # Markdown documentation (root: docs/README.md)
```

## Scripts (from monorepo root)

```bash
pnpm install        # Install all workspace dependencies
pnpm build          # Build packages/* -> apps/speckit-rest -> apps/speckit-mcp -> apps/speckit-web
pnpm typecheck      # Typecheck every workspace package
pnpm test           # Run all test suites across the monorepo
pnpm test:live      # Run @speckit-studio/specify-cli tests including live CLI drift check (requires SPECIFY_PYTHON)
pnpm dev:rest       # Run speckit-rest via tsx
pnpm dev:mcp        # Run speckit-mcp via tsx
pnpm dev:web        # Start the Astryx React/Vite web dashboard dev server (proxies /v1 to 127.0.0.1:8765)
pnpm dump-cli       # Refresh packages/specify-cli/tools/cli-tree.json
```

## Keeping up with `specify` CLI changes (drift detection)

Spec Kit evolves rapidly. `packages/specify-cli/test/drift.test.ts` ensures `packages/specify-cli/src/registry/` never silently falls behind:

1. **Snapshot check (runs on every `pnpm test`):** Compares `COMMANDS`, `EXCLUDED_COMMANDS`, and `EXCLUDED_OPTIONS` against `packages/specify-cli/tools/cli-tree.json`.
2. **Live CLI check:** Point `SPECIFY_PYTHON` at the Python interpreter where `specify_cli` is installed:
   ```bash
   SPECIFY_PYTHON=/path/to/specify-venv/bin/python pnpm test:live
   ```
3. **Updating after a Spec Kit upgrade:**
   ```bash
   /path/to/specify-venv/bin/python packages/specify-cli/tools/dump_cli.py > packages/specify-cli/tools/cli-tree.json
   pnpm --filter @speckit-studio/specify-cli test
   ```
   `test/drift.test.ts` will list every newly added, renamed, or removed command or flag. Add it to `packages/specify-cli/src/registry/` (or document why it is excluded in `EXCLUDED_COMMANDS` / `EXCLUDED_OPTIONS`) and re-run `pnpm test`.

## Programmatic usage

You can embed the NestJS/Fastify app directly in another Node/TypeScript service:

```ts
import { buildApp, loadConfig, resolveToken } from "speckit-rest";

const config = loadConfig(process.env, { roots: ["/path/to/projects"], port: 8765 });
const token = resolveToken(config);
const app = await buildApp({ config, token });
await app.listen(config.port, config.host);
const url = await app.getUrl();
```

## Publishing checklist

Before publishing to npm:
1. Update `author` and `repository` in `package.json`.
2. Bump `version` in `package.json` and `src/common/version.ts` (`VERSION`).
3. Add `LICENSE` and `CHANGELOG.md`.
4. Run `npm run typecheck && npm run build && SPECIFY_PYTHON=... npm test`.
