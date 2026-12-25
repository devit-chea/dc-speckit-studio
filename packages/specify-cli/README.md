# `@speckit-studio/specify-cli`

Typed, zero-dependency ESM TypeScript wrapper around the GitHub Spec Kit `specify` CLI.

## What It Provides

- **Declarative 93-Command Catalog (`COMMANDS`, `findCommand`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`)**: Full metadata for every wrapped `specify` CLI command, split cleanly by subcommand domain under `src/registry/`.
- **Strict Argument Validation & Builder (`buildArgs`, `toBool`, `createRootPathChecker`)**: Rejects unknown parameters, invalid types, embedded URL credentials, NUL bytes, symlink-escaping paths (`path_not_allowed`), and gated trust flags (`trust_disabled`). Always emits `--flag=value` and separates positionals after `--`.
- **Shell-Free Bounded Subprocess Runner (`runProcess`, `childEnv`, `toEnvelope`, `statusFor`)**: Executes with `shell: false`, closed stdin, configurable environment scrubbing (strips `SPECKIT_REST_*` by default), explicit timeouts, byte-capped streams with truncation reporting, `AbortSignal` cancellation, and full process-group cleanup.
- **Structured Output Parsers (`parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`)**: Best-effort structured parsing for text-only `specify` outputs.
- **Version Compatibility (`parseSemver`, `isVersionAtLeast`, `checkSpecifyVersion`)**: Verifies the host `specify` binary meets a minimum SemVer via `specify version --json`.
- **SDD & Workflow Helpers (`SDD_COMMANDS`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `buildInitHereArgs`, `buildIntegrationInstallArgs`, `extractAssistantText`)**: Reusable Spec Kit workflow/artifact builders.
- **Stdio MCP Bridge (`SpecifyMcpBridge`)**: Lazy-spawned JSON-RPC 2.0 client over stdio for `specify mcp` with request timeouts and clean disposal.
- **High-Level Facade (`SpecifyCli`)**: Ergonomic class combining all capabilities with zero HTTP or framework dependencies.

## Usage

```ts
import { SpecifyCli, createRootPathChecker } from "@speckit-studio/specify-cli";

const cli = new SpecifyCli({ bin: "specify", timeoutMs: 120_000 });
const version = await cli.checkVersion("1.0.0");

const result = await cli.exec(
  "extension.list",
  { all: true },
  {
    isPathAllowed: createRootPathChecker(["/path/to/projects"]),
    baseDir: "/path/to/projects/my-app",
    allowTrust: false,
  },
);
```

## Development & CLI Drift Detection

```bash
pnpm --filter @speckit-studio/specify-cli build
pnpm --filter @speckit-studio/specify-cli typecheck
pnpm --filter @speckit-studio/specify-cli test

# Compare against a live installed specify CLI:
SPECIFY_PYTHON=/path/to/specify/venv/bin/python pnpm test:live

# Refresh tools/cli-tree.json after upgrading specify:
pnpm dump-cli
```

## License

[MIT](../../LICENSE)
