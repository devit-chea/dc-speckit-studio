# @speckit-studio/sandbox-sdk

Generic typed TypeScript SDK wrapping the Docker Sandboxes (`sbx`) CLI with zero shell execution (`shell: false`, strict argv arrays, stdin-only secret piping, and redacted `stderrTail`), plus an extensible harness adapter registry.

## Sub-APIs on `SandboxSdk`

- `sdk.sandboxes` — `version`, `list`, `inspect`, `create`, `stop`, `remove`, `prune`, `exec`, `spawnExec`, `cp`, `portsList`, `portsPublish`, `portsUnpublish`
- `sdk.clone` — `checkUnexportedChanges`, `exportBranch` (generic git clone-sandbox inspection & branch export)
- `sdk.policy` — `list`, `getGlobalPreset`, `allowNetwork`, `denyNetwork`, `removeNetwork`
- `sdk.secrets` — `list`, `set` (stdin), `setCustom` (`--value-stdin`), `remove`
- `sdk.settings` — `list`, `get`, `set`, `unset`
- `sdk.runtime` — cached `get({ refresh })` status probe
- `sdk.preflight(...)` — fail-closed readiness & git-clone check
- `sdk.reap(...)` — generic prefix-scoped sandbox sweep (stop registered non-live, remove unregistered orphans)
- `sdk.harnesses` — extensible `SandboxHarnessRegistry` pre-registered with `ClaudeCodeHarness` (`id: "claude-code"`, `kit: "claude"`), `OpencodeHarness` (`id: "opencode"`, `kit: "opencode"`), and `AntigravityHarness` (`id: "agy"`, `kit: "sbx/antigravity:latest"`); subclass `SandboxHarness` and register additional harnesses via `sdk.harnesses.register(harness)` or `new SandboxSdk({ harnesses: [...] })`.

## License

[MIT](../../LICENSE)
