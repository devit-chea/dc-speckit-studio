import type { SandboxMode } from "@speckit-studio/contracts/sandbox";
export type { SandboxMode };

/** Per-project sandbox defaults. */
export interface ProjectSandboxSettings {
  isDefaultEnabled: boolean;
  defaultMode: SandboxMode;
  denyNetwork: string[];
  isJobsSandboxed: boolean;
}

export interface ProjectSettings {
  sandbox: ProjectSandboxSettings;
}

export const DEFAULT_PROJECT_SANDBOX_SETTINGS: ProjectSandboxSettings = {
  isDefaultEnabled: false,
  defaultMode: "shared",
  denyNetwork: [],
  isJobsSandboxed: false,
};

export function resolveProjectSettings(stored?: { sandbox?: Partial<ProjectSandboxSettings> }): ProjectSettings {
  const s = stored?.sandbox;
  return {
    sandbox: {
      isDefaultEnabled: s?.isDefaultEnabled ?? DEFAULT_PROJECT_SANDBOX_SETTINGS.isDefaultEnabled,
      defaultMode: s?.defaultMode ?? DEFAULT_PROJECT_SANDBOX_SETTINGS.defaultMode,
      denyNetwork: s?.denyNetwork ? [...s.denyNetwork] : [],
      isJobsSandboxed: s?.isJobsSandboxed ?? DEFAULT_PROJECT_SANDBOX_SETTINGS.isJobsSandboxed,
    },
  };
}
