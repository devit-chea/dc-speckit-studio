import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useCallback, useMemo, useState } from "react";
import { formatError } from "../../api";
import { docKey, docShortTitle, type WorkspaceDoc } from "../../routes";
import { isDirty, type OpenDocument } from "./spaces-docs";

interface UseOpenDocumentsArgs {
  client: BrowserSpecKitRestClient;
  projectId: string;
  isReadonly: boolean;
  onActiveChange: (doc: WorkspaceDoc) => void;
  onSaved: () => void;
  onError: (message: string) => void;
}

async function readDocument(client: BrowserSpecKitRestClient, projectId: string, doc: WorkspaceDoc): Promise<string> {
  switch (doc.kind) {
    case "constitution":
      return (await client.readConstitution(projectId)).content;
    case "hooks":
      return (await client.readHooks(projectId)).content;
    case "feature":
      return (await client.readFeatureFile(projectId, doc.feature, doc.file)).content;
    case "bug":
      return (await client.readBugFile(projectId, doc.slug, doc.file)).content;
    case "assessment":
      return (await client.readAssessmentFile(projectId, doc.slug, doc.file)).content;
  }
}

async function writeDocument(
  client: BrowserSpecKitRestClient,
  projectId: string,
  doc: WorkspaceDoc,
  content: string,
): Promise<void> {
  switch (doc.kind) {
    case "constitution":
      await client.writeConstitution(projectId, content);
      return;
    case "hooks":
      await client.writeHooks(projectId, content);
      return;
    case "feature":
      await client.writeFeatureFile(projectId, doc.feature, doc.file, content);
      return;
    case "bug":
      await client.writeBugFile(projectId, doc.slug, doc.file, content);
      return;
    case "assessment":
      await client.writeAssessmentFile(projectId, doc.slug, doc.file, content);
      return;
  }
}

/** Open-document set for Spaces: load, edit, save, close with unsaved-change guard. */
export function useOpenDocuments({ client, projectId, isReadonly, onActiveChange, onSaved, onError }: UseOpenDocumentsArgs) {
  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const active = useMemo(() => documents.find((d) => d.key === activeKey) ?? null, [documents, activeKey]);

  const patch = (key: string, update: Partial<OpenDocument>) =>
    setDocuments((prev) => prev.map((d) => (d.key === key ? { ...d, ...update } : d)));

  const open = useCallback(
    async (doc: WorkspaceDoc, opts?: { isForcedReload?: boolean }) => {
      const key = docKey(doc);
      setActiveKey(key);
      onActiveChange(doc);

      let isAlreadyOpen = false;
      setDocuments((prev) => {
        const found = prev.find((d) => d.key === key);
        if (!found) return [...prev, { key, doc, content: "", savedContent: "", isLoading: true, isMissing: false }];
        isAlreadyOpen = true;
        return opts?.isForcedReload ? prev.map((d) => (d.key === key ? { ...d, isLoading: true } : d)) : prev;
      });
      if (isAlreadyOpen && !opts?.isForcedReload) return;

      // A file that does not exist yet opens empty so it can be created by saving.
      let text = "";
      let isMissing = false;
      try {
        text = await readDocument(client, projectId, doc);
      } catch {
        isMissing = true;
      }
      setDocuments((prev) =>
        prev.map((d) => (d.key === key ? { ...d, content: text, savedContent: text, isLoading: false, isMissing } : d)),
      );
    },
    [client, projectId, onActiveChange],
  );

  const select = (key: string) => {
    const found = documents.find((d) => d.key === key);
    if (!found) return;
    setActiveKey(key);
    onActiveChange(found.doc);
  };

  const close = (key: string) => {
    const target = documents.find((d) => d.key === key);
    if (target && isDirty(target) && !window.confirm(`Discard unsaved changes in ${docShortTitle(target.doc)}?`)) {
      return;
    }
    const remaining = documents.filter((d) => d.key !== key);
    setDocuments(remaining);
    if (activeKey !== key) return;
    const fallback = remaining[remaining.length - 1];
    setActiveKey(fallback?.key ?? "");
    if (fallback) onActiveChange(fallback.doc);
  };

  const reset = () => {
    setDocuments([]);
    setActiveKey("");
  };

  const updateActive = (content: string) => {
    if (activeKey) patch(activeKey, { content });
  };

  const saveActive = async () => {
    if (!active || isReadonly) return;
    setIsSaving(true);
    try {
      await writeDocument(client, projectId, active.doc, active.content);
      patch(active.key, { savedContent: active.content, isMissing: false });
      setLastSavedAt(Date.now());
      onSaved();
    } catch (e) {
      onError(formatError(e));
    } finally {
      setIsSaving(false);
    }
  };

  return { documents, active, activeKey, isSaving, lastSavedAt, open, select, close, reset, updateActive, saveActive };
}
