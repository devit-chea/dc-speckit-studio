# Contract: `@speckit-studio/specify-cli` Public API

**Feature**: `010-specify-cli-package` | **Package**: `packages/specify-cli` (`@speckit-studio/specify-cli`)

## Package Exports (`packages/specify-cli/package.json`)

```json
{
  "name": "@speckit-studio/specify-cli",
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  }
}
```

Runtime dependencies: **none** (Node.js `>= 20` built-ins only).

## Exported Modules & Symbols (`src/index.ts`)

### 1. Errors (`src/errors.ts`)
- `type SpecifyCliErrorCode`
- `class SpecifyCliError extends Error` (`code`, `statusHint`, `details?`)

### 2. Core Types (`src/types.ts`)
- `type Risk = "read" | "write" | "danger"`
- `type ParamType = "id" | "str" | "int" | "bool" | "url" | "path" | "source" | "kvmap"`
- `type Scope = "project" | "global"`
- `interface ParamSpec`
- `interface CommandSpec`
- `interface Envelope`

### 3. Command Registry (`src/registry/index.ts`)
- `COMMANDS: readonly CommandSpec[]` (all 93 wrapped `specify` CLI commands in exact canonical order)
- `EXCLUDED_COMMANDS: Record<string, string>`
- `EXCLUDED_OPTIONS: Record<string, string>`
- `findCommand(id: string): CommandSpec | undefined`

### 4. Argument Validation & Builder (`src/arg-builder.ts`)
- `RESERVED_KEYS: ReadonlySet<string>` (`"confirm"`, `"async"`)
- `interface BuildContext { isPathAllowed: (absPath: string) => boolean | Promise<boolean>; baseDir: string; allowTrust: boolean }`
- `toBool(name: string, v: unknown): boolean`
- `buildArgs(spec: CommandSpec, input: Record<string, unknown>, ctx: BuildContext): Promise<string[]>`
- `createRootPathChecker(roots: string[]): (absPath: string) => Promise<boolean>` — helper for standalone callers without a `ProjectRegistry` (resolves symlinks via `realpath` before checking confinement within `roots`).

### 5. Subprocess Runner & Envelopes (`src/runner.ts`)
- `interface RunOptions`
- `interface RunResult`
- `interface ChildEnvOptions { scrubPrefixes?: readonly string[] }`
- `stripAnsi(s: string): string`
- `childEnv(base?: NodeJS.ProcessEnv, opts?: ChildEnvOptions): NodeJS.ProcessEnv` (defaults `scrubPrefixes` to `["SPECKIT_REST_"]`, sets `NO_COLOR=1`, `TERM=dumb`, `COLUMNS=240`, `PYTHONIOENCODING=utf-8`, `PYTHONUNBUFFERED=1`)
- `runProcess(opts: RunOptions): Promise<RunResult>` (`shell: false`, closed stdin, detached process group on POSIX, bounded stdout/stderr, timeout + `AbortSignal` tree kill)
- `toEnvelope(commandName: string, argv: string[], expectJson: boolean, r: RunResult): Envelope`
- `statusFor(env: Envelope): number`

### 6. Output Parsers (`src/parsers.ts`)
- `parseRichTable(stdout: string): Record<string, string>[] | undefined`
- `parseKeyValueBlocks(stdout: string): Record<string, string>[] | undefined`
- `parseTextOutput(command: string, stdout: string): unknown`

### 7. Version Compatibility (`src/version.ts`)
- `parseSemver(v: string): [number, number, number] | null`
- `isVersionAtLeast(actual: string, minimum: string): boolean`
- `checkSpecifyVersion(bin: string, minVersion: string, cwd: string): Promise<string>`

### 8. SDD & `specify` Workflow Helpers (`src/sdd.ts`)
- `SDD_COMMANDS` (9 core SDD slash commands)
- `FEATURE_RE`, `COMMAND_NAME_RE`, `SIMPLE_ID_RE`
- `interface TaskItem`, `interface TasksSummary`
- `parseTasksMarkdown(content: string): TasksSummary`
- `buildTransientWorkflowYaml(opts): string`
- `extractAssistantText(env: Envelope): string`
- `buildInitHereArgs(opts?: { script?: "sh" | "ps" | "py"; integration?: string }): string[]`
- `buildIntegrationInstallArgs(integration: string, opts?: { script?: "sh" | "ps" | "py" }): string[]`

### 9. Stdio MCP Bridge (`src/mcp-bridge.ts`)
- `interface SpecifyMcpBridgeOptions { bin?: string; cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv }`
- `class SpecifyMcpBridge`:
  - `send(rpc: Record<string, unknown>): Promise<unknown>`
  - `close(): void`

### 10. High-Level Facade (`src/client.ts`)
- `interface SpecifyCliOptions { bin?: string; timeoutMs?: number; maxOutputBytes?: number; scrubEnvPrefixes?: readonly string[] }`
- `class SpecifyCli`:
  - `checkVersion(minVersion: string, cwd?: string): Promise<string>`
  - `exec(specOrId: CommandSpec | string, input: Record<string, unknown>, ctx: BuildContext, opts?: { cwd?: string; timeoutMs?: number; signal?: AbortSignal; onChunk?: ... }): Promise<Envelope>`
  - `runRaw(args: string[], cwd: string, opts?: { timeoutMs?: number; signal?: AbortSignal; onChunk?: ... }): Promise<RunResult>`
  - `initHere(cwd: string, opts?: { script?: "sh" | "ps" | "py"; integration?: string; timeoutMs?: number }): Promise<RunResult>`
  - `installIntegration(cwd: string, integration: string, opts?: { script?: "sh" | "ps" | "py"; timeoutMs?: number }): Promise<RunResult>`
  - `createMcpBridge(cwd?: string, timeoutMs?: number): SpecifyMcpBridge`
