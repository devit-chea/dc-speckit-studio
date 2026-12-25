import type { BrowserSpecKitRestClient, GroupInfo, ProjectInfo } from "@speckit-studio/client/browser";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { ChatWidth } from "../../api";
import type { GroupSection, WorkspaceDoc } from "../../routes";
import type { SddStatusData } from "../../utils/sdd-status";
import { AgentChatPage } from "../agent/agent-chat-page";

interface GroupPageProps {
  section: GroupSection;
  client: BrowserSpecKitRestClient;
  gateway: AcpGatewayClient | null;
  chatWidth: ChatWidth;
  isAutoTitleEnabled?: boolean;
  group: GroupInfo;
  availableProjects: ProjectInfo[];
  sessionId: string | null;
  status: SddStatusData | null;
  isStatusLoading: boolean;
  isReadonly: boolean;
  onNavigateSection: (section: GroupSection) => void;
  onOpenMemberProject: (projectId: string) => void;
  onOpenSpaces: (doc?: WorkspaceDoc) => void;
  onRefreshGroup: () => void;
  onRefreshStatus: () => void;
  onDeleteRequest: () => void;
}

/**
 * Routes a Project Group section to its view:
 * - `agent`: host-mode AgentChatPage scoped to `<groupRoot>` (sandbox disabled with clear reason)
 * - `members`: linked member management, health recovery, and group `.specify` controls
 */
export function GroupPage(props: GroupPageProps) {
  const { client, group, isReadonly } = props;
  const initialCanvasTab = props.section === "members" || !group.initialized ? "members" : "spec";

  return (
    <AgentChatPage
      client={client}
      gateway={props.gateway}
      chatWidth={props.chatWidth}
      isAutoTitleEnabled={props.isAutoTitleEnabled}
      projectId={group.id}
      isGroup
      groupWorkspace={{
        group,
        availableProjects: props.availableProjects,
        onRefreshGroup: () => {
          props.onRefreshGroup();
          props.onRefreshStatus();
        },
        onOpenMemberProject: props.onOpenMemberProject,
        onDeleteRequest: props.onDeleteRequest,
      }}
      initialCanvasTab={initialCanvasTab}
      sessionId={props.section === "agent" ? props.sessionId : null}
      status={group.initialized ? props.status : null}
      isStatusLoading={group.initialized ? props.isStatusLoading : false}
      isReadonly={isReadonly}
      onRefreshStatus={() => {
        props.onRefreshGroup();
        if (group.initialized) props.onRefreshStatus();
      }}
    />
  );
}
