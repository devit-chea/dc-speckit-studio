import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useState } from "react";
import type { TaskItem, WorkspaceEntry } from "./spaces-docs";

/**
 * Secondary workspace data for Spaces: bug and idea folders, plus the task
 * checklist of the feature in context. Every source is optional, so failures degrade to empty.
 */
export function useSpacesWorkspace(
  client: BrowserSpecKitRestClient,
  projectId: string,
  featureId: string,
  statusVersion: unknown,
) {
  const [bugs, setBugs] = useState<WorkspaceEntry[]>([]);
  const [ideas, setIdeas] = useState<WorkspaceEntry[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);

  const reloadEntries = useCallback(async () => {
    const [bugRes, ideaRes] = await Promise.allSettled([client.listBugs(projectId), client.listAssessments(projectId)]);
    setBugs(bugRes.status === "fulfilled" ? ((bugRes.value["bugs"] as WorkspaceEntry[]) ?? []) : []);
    setIdeas(ideaRes.status === "fulfilled" ? ((ideaRes.value["assessments"] as WorkspaceEntry[]) ?? []) : []);
  }, [client, projectId]);

  useEffect(() => {
    void reloadEntries();
  }, [reloadEntries]);

  useEffect(() => {
    if (!featureId) {
      setTasks([]);
      return;
    }
    let isCancelled = false;
    client
      .getFeature(projectId, featureId)
      .then((res) => {
        const feature = res["feature"] as { tasks?: { items?: TaskItem[] } | null };
        if (!isCancelled) setTasks(feature?.tasks?.items ?? []);
      })
      .catch(() => {
        if (!isCancelled) setTasks([]);
      });
    return () => {
      isCancelled = true;
    };
  }, [client, projectId, featureId, statusVersion]);

  return { bugs, ideas, tasks, reloadEntries };
}
