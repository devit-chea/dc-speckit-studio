import { Dialog } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { StackItem } from "@astryxdesign/core/Stack";
import { VStack } from "@astryxdesign/core/VStack";
import type { ServerInfo } from "@speckit-studio/client/browser";
import { useEffect, useId, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { AcpRegistrySearchEntry, AgentListing, HarnessUsageSnapshot, SessionSummary } from "../../acp/types";
import {
  saveAgentActivityPreviewMode,
  type AgentActivityPreviewMode,
  type ChatWidth,
} from "../../api";
import { useAgentActivityPreviewMode } from "../agent/use-activity-disclosure";
import { AppearancePanel } from "./appearance-panel";
import { ChatPanel } from "./chat-panel";
import { ConnectionPanel } from "./connection-panel";
import { HarnessesPanel } from "./harnesses-panel";
import { HarnessUsagePanel } from "./harness-usage-panel";
import { DictationPanel, type DictationSettingsClient } from "./dictation-panel";
import { ReadAloudPanel } from "./read-aloud-panel";
import { SettingsNarrowHeader, SettingsSideNav } from "./settings-navigation";
import { SettingsPanelHeading } from "./settings-primitives";
import type { SettingsSectionId } from "./settings-registry";
import { SettingsSearchResults, useSettingsSearch } from "./settings-search";
import { ShortcutsPanel } from "./shortcuts-panel";

export type { SettingsSectionId } from "./settings-registry";

const NARROW_VIEWPORT = "(max-width: 640px)";

export interface SettingsDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  colorMode: "light" | "dark";
  onColorModeChange: (mode: "light" | "dark") => void;
  chatWidth: ChatWidth;
  onChatWidthChange: (width: ChatWidth) => void;
  agentActivityPreviewMode?: AgentActivityPreviewMode;
  onAgentActivityPreviewModeChange?: (mode: AgentActivityPreviewMode) => void;
  isAutoTitleEnabled: boolean;
  onAutoTitleEnabledChange: (enabled: boolean) => void;
  serverUrl: string;
  gatewayUrl: string;
  sandboxUrl: string;
  erdUrl?: string;
  systemDesignUrl?: string;
  ideUrl?: string;
  token: string;
  tokenStorageWarning?: string | null;
  serverInfo?: Pick<ServerInfo, "version"> | null;
  gateway?: AcpGatewayClient | null;
  activeSession?: SessionSummary | null;
  dictationClient?: DictationSettingsClient | null;
  initialUsageSnapshots?: HarnessUsageSnapshot[];
  initialAgents?: AgentListing[];
  initialRegistryEntries?: AcpRegistrySearchEntry[];
  onSaveConnection: (
    url: string,
    token: string,
    gatewayUrl: string,
    sandboxUrl: string,
    erdUrl: string,
    systemDesignUrl?: string,
    ideUrl?: string,
  ) => void;
  onClearToken?: () => void;
  initialSection?: SettingsSectionId;
}

function SettingsPanelBody({
  panel,
  props,
  onSelectPanel,
}: {
  panel: SettingsSectionId;
  props: SettingsDialogProps;
  onSelectPanel: (panel: SettingsSectionId) => void;
}) {
  const storedActivityPreviewMode = useAgentActivityPreviewMode();
  const effectiveActivityPreviewMode = props.agentActivityPreviewMode ?? storedActivityPreviewMode;
  const handleActivityPreviewModeChange = props.onAgentActivityPreviewModeChange ?? saveAgentActivityPreviewMode;

  switch (panel) {
    case "appearance":
      return <AppearancePanel colorMode={props.colorMode} onColorModeChange={props.onColorModeChange} />;
    case "chat":
      return (
        <ChatPanel
          chatWidth={props.chatWidth}
          onChatWidthChange={props.onChatWidthChange}
          agentActivityPreviewMode={effectiveActivityPreviewMode}
          onAgentActivityPreviewModeChange={handleActivityPreviewModeChange}
          isAutoTitleEnabled={props.isAutoTitleEnabled}
          onAutoTitleEnabledChange={props.onAutoTitleEnabledChange}
        />
      );
    case "harnesses":
      return (
        <HarnessesPanel
          isOpen={props.isOpen}
          gateway={props.gateway}
          initialAgents={props.initialAgents}
          initialRegistryEntries={props.initialRegistryEntries}
          onOpenConnection={() => onSelectPanel("connection")}
        />
      );
    case "usage":
      return (
        <HarnessUsagePanel
          isOpen={props.isOpen}
          gateway={props.gateway}
          activeSession={props.activeSession}
          initialSnapshots={props.initialUsageSnapshots}
          onOpenConnection={() => onSelectPanel("connection")}
        />
      );
    case "dictation":
      return <DictationPanel client={props.dictationClient} />;
    case "read-aloud":
      return <ReadAloudPanel />;
    case "connection":
      return (
        <ConnectionPanel
          isOpen={props.isOpen}
          serverUrl={props.serverUrl}
          gatewayUrl={props.gatewayUrl}
          sandboxUrl={props.sandboxUrl}
          erdUrl={props.erdUrl}
          systemDesignUrl={props.systemDesignUrl}
          ideUrl={props.ideUrl}
          token={props.token}
          tokenStorageWarning={props.tokenStorageWarning}
          serverInfo={props.serverInfo}
          onSaveConnection={props.onSaveConnection}
          onClearToken={props.onClearToken}
        />
      );
    case "shortcuts":
      return <ShortcutsPanel />;
  }
}

/** App preferences following the Astryx `settings-dialog` template. */
export function SettingsDialog(props: SettingsDialogProps) {
  const isNarrow = useMediaQuery(NARROW_VIEWPORT);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(props.initialSection ?? "appearance");
  const titleId = useId();

  useEffect(() => {
    if (props.isOpen) {
      setActiveSection(props.initialSection ?? "appearance");
    }
  }, [props.isOpen, props.initialSection]);

  const selectPanel = (panel: SettingsSectionId) => {
    setActiveSection(panel);
    search.setQuery("");
  };

  const search = useSettingsSearch(selectPanel);
  const handleClose = () => props.onOpenChange(false);

  return (
    <Dialog
      isOpen={props.isOpen}
      onOpenChange={props.onOpenChange}
      width="min(960px, calc(100vw - 2rem))"
      maxHeight="min(680px, calc(100dvh - 2rem))"
      padding={0}
      aria-labelledby={titleId}
    >
      <Layout
        className="sk-settings-shell"
        header={
          isNarrow ? (
            <SettingsNarrowHeader
              titleId={titleId}
              search={search}
              activePanel={activeSection}
              onSelectPanel={selectPanel}
              onClose={handleClose}
            />
          ) : undefined
        }
        start={
          isNarrow ? undefined : (
            <SettingsSideNav
              titleId={titleId}
              search={search}
              activePanel={activeSection}
              onSelectPanel={selectPanel}
            />
          )
        }
        content={
          <LayoutContent isScrollable padding={isNarrow && search.isActive ? 3 : 4}>
            {isNarrow && search.isActive ? (
              <SettingsSearchResults
                results={search.results}
                activeIndex={search.activeIndex}
                onActiveIndexChange={search.setActiveIndex}
                onSelect={(setting) => selectPanel(setting.panel)}
              />
            ) : (
              <>
                {!isNarrow && (
                  <HStack width="100%" justify="end" className="sk-settings-close-anchor">
                    <HStack className="sk-settings-close-backing">
                      <IconButton
                        label="Close"
                        variant="ghost"
                        size="sm"
                        icon={<Icon icon="close" size="sm" />}
                        onClick={handleClose}
                      />
                    </HStack>
                  </HStack>
                )}
                <VStack gap={4} className="sk-settings-panel">
                  <HStack gap={2} align="start">
                    <StackItem size="fill">
                      <SettingsPanelHeading panel={activeSection} />
                    </StackItem>
                    {!isNarrow && <VStack aria-hidden="true" width={32} />}
                  </HStack>
                  <SettingsPanelBody panel={activeSection} props={props} onSelectPanel={selectPanel} />
                </VStack>
              </>
            )}
          </LayoutContent>
        }
      />
    </Dialog>
  );
}
