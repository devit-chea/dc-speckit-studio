export interface HarnessInfo {
  readonly id: string;
  readonly kit: string;
  readonly description: string;
}

export interface HarnessHostContext {
  readonly env: NodeJS.ProcessEnv;
  /** Optional explicit path to the harness's host settings file, or `null` to skip host settings & file transfers. */
  readonly settingsPath?: string | null;
}

export interface HarnessFileTransfer {
  readonly hostPath: string;
  readonly sandboxPath: string;
}

export interface PreparedHarness {
  readonly env: Record<string, string>;
  /** Host loopback ports referenced by rewritten proxy/API base URLs (need `sbx policy allow network`). */
  readonly loopbackPorts: readonly number[];
  /** Host config/auth files to stage into the sandbox VM via `sbx cp`. */
  readonly files: readonly HarnessFileTransfer[];
}
