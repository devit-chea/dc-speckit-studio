import type { ProjectInfo } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useState } from "react";
import type { SandboxSection } from "../../routes";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { SandboxRuntimeStatus } from "../../sandbox/types";
import { SandboxPolicyView } from "./sandbox-policy-view";
import { SandboxSecretsView } from "./sandbox-secrets-view";
import { SandboxSettingsView } from "./sandbox-settings-view";
import { SandboxesView } from "./sandboxes-view";

interface SandboxPageProps {
  section: SandboxSection;
  client: SandboxServiceClient;
  projects: ProjectInfo[];
  isReadonly: boolean;
  isAdmin: boolean;
}

/** Routes a Sandbox sidebar section to its management view. */
export function SandboxPage({ section, client, projects, isReadonly, isAdmin }: SandboxPageProps) {
  const [runtime, setRuntime] = useState<SandboxRuntimeStatus | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [isRuntimeLoading, setIsRuntimeLoading] = useState(true);

  const loadRuntime = useCallback(
    async (refresh = false) => {
      setIsRuntimeLoading(true);
      setRuntimeError(null);
      try {
        const res = await client.getRuntime(refresh);
        setRuntime(res.runtime);
      } catch (err) {
        setRuntime(null);
        setRuntimeError(formatSandboxError(err));
      } finally {
        setIsRuntimeLoading(false);
      }
    },
    [client],
  );

  useEffect(() => {
    void loadRuntime(false);
  }, [loadRuntime]);

  switch (section) {
    case "sandboxes":
      return (
        <SandboxesView
          client={client}
          projects={projects}
          runtime={runtime}
          runtimeError={runtimeError}
          isRuntimeLoading={isRuntimeLoading}
          isReadonly={isReadonly}
          isAdmin={isAdmin}
          onRefreshRuntime={() => void loadRuntime(true)}
        />
      );
    case "policy":
      return <SandboxPolicyView client={client} isReadonly={isReadonly} />;
    case "secrets":
      return <SandboxSecretsView client={client} isAdmin={isAdmin} />;
    case "settings":
      return <SandboxSettingsView client={client} isAdmin={isAdmin} />;
  }
}
