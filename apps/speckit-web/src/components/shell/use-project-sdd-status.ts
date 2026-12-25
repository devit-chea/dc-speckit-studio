import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useState } from "react";
import { formatError } from "../../api";
import type { SddStatusData } from "../../utils/sdd-status";

/**
 * SDD status for the open project, cached per project. Each answer is stored under the
 * project it was asked for, so a slow reply for a project you left never shows in another.
 * Switching back to a project shows its last status at once while it refreshes.
 */
export function useProjectSddStatus(client: BrowserSpecKitRestClient | null, projectId: string | null) {
  const [byProject, setByProject] = useState<ReadonlyMap<string, SddStatusData | null>>(() => new Map());

  // Another server or token can see different projects: start over.
  useEffect(() => {
    setByProject(new Map());
  }, [client]);

  const refresh = useCallback(async () => {
    if (!client || !projectId) return;
    const requestedId = projectId;
    let next: SddStatusData | null;
    try {
      next = (await client.sddStatus(requestedId)) as unknown as SddStatusData;
    } catch (error) {
      console.warn("Failed to load SDD status", formatError(error));
      next = null;
    }
    setByProject((prev) => {
      // Keep the last good status over a failed refresh, so a blip doesn't blank the panel.
      if (next === null && prev.get(requestedId)) return prev;
      return new Map(prev).set(requestedId, next);
    });
  }, [client, projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    status: projectId ? (byProject.get(projectId) ?? null) : null,
    /** No answer yet for this project (first visit). Later refreshes keep showing the cached one. */
    isLoading: Boolean(client && projectId && !byProject.has(projectId)),
    refresh,
  };
}
