import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutHeader, LayoutPanel } from "@astryxdesign/core/Layout";
import { useOutlineFromMarkdown } from "@astryxdesign/core/Outline";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import { SpecKitRestError, type SharedFeatureContext } from "@speckit-studio/client/browser";
import { FileText, Link2Off } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createShareClient, formatError } from "../../api";
import { isMarkdownDoc } from "../../routes";
import { DocumentCanvas } from "./document-canvas";
import type { OpenDocument } from "./spaces-docs";
import { SharedDocumentNavigator } from "./shared-document-navigator";
import { SharedSpacesSidebar, type SharedSidebarView } from "./shared-spaces-sidebar";
import { useStudioPanelRegistry } from "../../panel-shortcuts/panel-registry-context";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import { SharedSpacesTopBar } from "./shared-spaces-top-bar";

const NAVIGATOR_PANEL = { defaultSize: 280, minSize: 220, maxSize: 420 } as const;
const SIDEBAR_PANEL = { defaultSize: 340, minSize: 260, maxSize: 500 } as const;
const MISSING_DOC_NOTICE = "The requested document could not be found in this shared feature.";

/** Resolves an optional deep-linked `?file=` against the shared feature's allowlisted file list. */
export function resolveInitialSharedFile(
  context: SharedFeatureContext,
  requestedFile?: string,
): { targetFile: string | null; missingNotice: string | null } {
  const cleaned = requestedFile?.trim();
  if (!cleaned) {
    return { targetFile: context.defaultFile, missingNotice: null };
  }
  if (context.files.includes(cleaned)) {
    return { targetFile: cleaned, missingNotice: null };
  }
  return { targetFile: context.defaultFile, missingNotice: MISSING_DOC_NOTICE };
}

export interface SharedFeatureSpacesPageProps {
  shareToken: string;
  initialFile?: string;
  baseUrl: string;
  colorMode: "light" | "dark";
  onToggleColorMode: () => void;
  onSyncFile?: (file: string) => void;
  onLoadedFeature?: (feature: string | null) => void;
  /** Optional deterministic pre-loaded state for unit/SSR tests. */
  initialContext?: SharedFeatureContext | null;
  initialDocument?: { path: string; content: string } | null;
  initialUnavailable?: boolean;
  initialMissingNotice?: string | null;
}

export function SharedFeatureSpacesPage(props: SharedFeatureSpacesPageProps) {
  const { shareToken, baseUrl, onSyncFile, onLoadedFeature } = props;
  const shareClient = useMemo(
    () => (shareToken ? createShareClient(baseUrl, shareToken) : null),
    [baseUrl, shareToken],
  );

  const [context, setContext] = useState<SharedFeatureContext | null>(props.initialContext ?? null);
  const [isLoadingContext, setIsLoadingContext] = useState(
    Boolean(shareToken) && props.initialContext === undefined && !props.initialUnavailable,
  );
  const [isUnavailable, setIsUnavailable] = useState(Boolean(props.initialUnavailable) || !shareToken);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [missingNotice, setMissingNotice] = useState<string | null>(props.initialMissingNotice ?? null);

  const [activeFile, setActiveFile] = useState<string | null>(
    props.initialDocument?.path ?? props.initialContext?.defaultFile ?? null,
  );
  const [docContent, setDocContent] = useState<string>(props.initialDocument?.content ?? "");
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);

  const navigatorPanel = useStudioPanel({
    slot: "left-sub-panel",
    label: "Documents",
    storageKey: "shared-spaces-documents",
    defaultOpen: true,
  });
  const sidebarPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: "Outline & Tasks",
    storageKey: "shared-spaces-sidebar",
    defaultOpen: true,
  });
  const isNavigatorOpen = navigatorPanel.isOpen;
  const isSidebarOpen = sidebarPanel.isOpen;
  const panelRegistry = useStudioPanelRegistry();
  const [sidebarView, setSidebarView] = useState<SharedSidebarView>("outline");
  const isZen = !isNavigatorOpen && !isSidebarOpen;

  const navigatorResize = useResizable({
    ...NAVIGATOR_PANEL,
    collapsible: true,
    isCollapsed: !isNavigatorOpen,
    onCollapseChange: (isCollapsed) => navigatorPanel.setOpen(!isCollapsed),
  });
  const sidebarResize = useResizable({
    ...SIDEBAR_PANEL,
    collapsible: true,
    isCollapsed: !isSidebarOpen,
    onCollapseChange: (isCollapsed) => sidebarPanel.setOpen(!isCollapsed),
  });

  const openFile = useCallback(
    async (filePath: string, opts: { syncUrl?: boolean } = {}) => {
      if (!shareClient) return;
      setIsLoadingDoc(true);
      setMissingNotice(null);
      setLoadError(null);
      try {
        const res = await shareClient.readSharedFeatureFile(filePath);
        setActiveFile(res.path);
        setDocContent(res.content);
        if (opts.syncUrl !== false) onSyncFile?.(res.path);
      } catch (err) {
        if (err instanceof SpecKitRestError && err.code === "share_unavailable") {
          setIsUnavailable(true);
          setContext(null);
          onLoadedFeature?.(null);
        } else if (err instanceof SpecKitRestError && (err.status === 404 || err.status === 400)) {
          setMissingNotice("The requested document could not be found in this shared feature.");
        } else {
          setLoadError(formatError(err));
        }
      } finally {
        setIsLoadingDoc(false);
      }
    },
    [shareClient, onSyncFile, onLoadedFeature],
  );

  const loadSharedContext = useCallback(
    async (preferredFile?: string) => {
      if (!shareClient) {
        setIsUnavailable(true);
        setContext(null);
        onLoadedFeature?.(null);
        return;
      }
      setIsLoadingContext(true);
      setIsUnavailable(false);
      setLoadError(null);
      setMissingNotice(null);
      try {
        const res = await shareClient.getSharedFeature();
        setContext(res.shared);
        onLoadedFeature?.(res.shared.feature);

        const resolved = resolveInitialSharedFile(res.shared, preferredFile);
        if (resolved.targetFile) {
          await openFile(resolved.targetFile, { syncUrl: Boolean(preferredFile && !resolved.missingNotice) });
        } else {
          setActiveFile(null);
          setDocContent("");
        }
        if (resolved.missingNotice) {
          setMissingNotice(resolved.missingNotice);
        }
      } catch (err) {
        if (err instanceof SpecKitRestError && err.code === "share_unavailable") {
          setIsUnavailable(true);
          setContext(null);
          onLoadedFeature?.(null);
        } else {
          setLoadError(formatError(err));
        }
      } finally {
        setIsLoadingContext(false);
      }
    },
    [shareClient, openFile, onLoadedFeature],
  );

  useEffect(() => {
    if (props.initialContext !== undefined || props.initialUnavailable) return;
    if (!shareToken) {
      setIsUnavailable(true);
      onLoadedFeature?.(null);
      return;
    }
    void loadSharedContext(props.initialFile);
    // Re-load when the share token changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareToken]);

  useEffect(() => {
    if (!context || !props.initialFile || props.initialFile === activeFile) return;
    const resolved = resolveInitialSharedFile(context, props.initialFile);
    if (resolved.missingNotice) {
      setMissingNotice(resolved.missingNotice);
      return;
    }
    if (resolved.targetFile) {
      void openFile(resolved.targetFile, { syncUrl: false });
    }
    // Follow hashchange deep-link updates only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.initialFile]);

  const toggleZen = useCallback(() => {
    if (!panelRegistry.executeAction("toggle-zen-mode")) {
      const next = !isZen;
      navigatorPanel.setOpen(!next);
      sidebarPanel.setOpen(!next);
    }
  }, [panelRegistry, isZen, navigatorPanel, sidebarPanel]);

  const activeDoc: OpenDocument | null = useMemo(() => {
    if (!context || !activeFile) return null;
    return {
      key: `feature:${context.feature}:${activeFile}`,
      doc: { kind: "feature", feature: context.feature, file: activeFile },
      content: docContent,
      savedContent: docContent,
      isLoading: isLoadingDoc,
      isMissing: false,
    };
  }, [context, activeFile, docContent, isLoadingDoc]);

  const isCurrentMarkdown = Boolean(activeDoc && isMarkdownDoc(activeDoc.doc));
  const outlineItems = useOutlineFromMarkdown(isCurrentMarkdown ? docContent : "");

  if (isUnavailable) {
    return (
      <Center height="100vh" padding={6}>
        <EmptyState
          headingLevel={1}
          icon={<Icon icon={Link2Off} size="lg" color="secondary" />}
          title="This shared view is unavailable or has expired"
          description="The link may be invalid, expired, or revoked by its owner."
        />
      </Center>
    );
  }

  if (isLoadingContext && !context) {
    return (
      <Center height="100vh" padding={6}>
        <VStack gap={2} align="center">
          <Spinner label="Loading shared feature" />
          <Text color="secondary">Loading shared feature…</Text>
        </VStack>
      </Center>
    );
  }

  if (!context) {
    return (
      <Center height="100vh" padding={6}>
        <VStack gap={3} align="center">
          <Banner status="error" title="Could not load shared feature" description={loadError ?? "Unexpected error"} />
          <Button label="Retry" variant="secondary" onClick={() => void loadSharedContext(props.initialFile)} />
        </VStack>
      </Center>
    );
  }

  const refreshAll = () => {
    void loadSharedContext(activeFile ?? undefined);
  };

  return (
    <Layout
      height="fill"
      header={
        <SharedSpacesTopBar
          projectName={context.projectName}
          feature={context.feature}
          files={context.files}
          activeFile={activeFile}
          onSelectFile={(f) => void openFile(f)}
          canReload={!isLoadingContext && !isLoadingDoc}
          onReload={refreshAll}
          isZen={isZen}
          onToggleZen={toggleZen}
          isNavigatorOpen={isNavigatorOpen}
          onToggleNavigator={navigatorPanel.toggle}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={sidebarPanel.toggle}
          colorMode={props.colorMode}
          onToggleColorMode={props.onToggleColorMode}
        />
      }
      content={
        <LayoutContent padding={0} isScrollable={false}>
          <VisuallyHidden as="h1">{`Read-only shared view: ${context.projectName} / ${context.feature}`}</VisuallyHidden>
          <Layout
            height="fill"
            start={
              <>
                <LayoutPanel label="Documents" resizable={navigatorResize} padding={0} isScrollable={false}>
                  <SharedDocumentNavigator
                    feature={context.feature}
                    files={context.files}
                    activeFile={activeFile}
                    onSelectFile={(f) => void openFile(f)}
                    onRefresh={refreshAll}
                  />
                </LayoutPanel>
                <ResizeHandle
                  direction="horizontal"
                  hasDivider
                  isAlwaysVisible={false}
                  resizable={navigatorResize.props}
                  label="Resize documents panel"
                />
              </>
            }
            content={
              <LayoutContent padding={0} isScrollable={false} role="main" label="Shared document canvas">
                <Layout
                  height="fill"
                  header={
                    missingNotice ? (
                      <LayoutHeader hasDivider padding={3} label="Document notice">
                        <Banner
                          status="warning"
                          title="Document unavailable"
                          description={missingNotice}
                          endContent={
                            context.defaultFile ? (
                              <Button
                                label={`Open ${context.defaultFile}`}
                                size="sm"
                                variant="secondary"
                                onClick={() => void openFile(context.defaultFile!)}
                              />
                            ) : undefined
                          }
                        />
                      </LayoutHeader>
                    ) : undefined
                  }
                  content={
                    <LayoutContent padding={0} isScrollable={false}>
                      {context.files.length === 0 ? (
                        <Center height="100%" padding={6}>
                          <EmptyState
                            headingLevel={2}
                            icon={<Icon icon={FileText} size="lg" color="secondary" />}
                            title="This feature has no documents yet"
                            description="Documents added to this feature in Spec Kit Studio will appear here automatically."
                          />
                        </Center>
                      ) : (
                        <DocumentCanvas
                          document={activeDoc}
                          viewMode="render"
                          onViewModeChange={() => {}}
                          isReadonly
                          isSaving={false}
                          error={loadError}
                          onDismissError={() => setLoadError(null)}
                          onChange={() => {}}
                          onSave={() => {}}
                          onOpenPalette={() => {}}
                        />
                      )}
                    </LayoutContent>
                  }
                />
              </LayoutContent>
            }
            end={
              <>
                <ResizeHandle
                  direction="horizontal"
                  hasDivider
                  isReversed
                  isAlwaysVisible={false}
                  resizable={sidebarResize.props}
                  label="Resize sidebar panel"
                />
                <LayoutPanel label="Outline and Tasks" resizable={sidebarResize} padding={0} isScrollable={false}>
                  <SharedSpacesSidebar
                    view={sidebarView}
                    onViewChange={setSidebarView}
                    outlineItems={outlineItems}
                    isMarkdown={isCurrentMarkdown}
                    tasks={context.tasks?.items ?? []}
                    hasTasksFile={context.files.includes("tasks.md")}
                    onOpenTasks={() => void openFile("tasks.md")}
                  />
                </LayoutPanel>
              </>
            }
          />
        </LayoutContent>
      }
    />
  );
}
