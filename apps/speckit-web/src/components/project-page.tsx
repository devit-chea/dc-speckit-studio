import type { BrowserSpecKitRestClient, ProjectInfo } from "@speckit-studio/client/browser";
import type { AcpGatewayClient } from "../acp/gateway-client";
import type { ChatWidth } from "../api";
import type { ProjectSection, WorkspaceDoc } from "../routes";
import { AgentChatPage } from "./agent/agent-chat-page";
import type { SddStatusData } from "../utils/sdd-status";

interface ProjectPageProps {
  section: ProjectSection;
  client: BrowserSpecKitRestClient;
  gateway: AcpGatewayClient | null;
  chatWidth: ChatWidth;
  isAutoTitleEnabled?: boolean;
  project: ProjectInfo | null;
  projectId: string;
  /** Session id from the URL when on the Agent section, or null for the landing page. */
  sessionId: string | null;
  initialDraft?: string;
  status: SddStatusData | null;
  /** The project's first status hasn't arrived yet. */
  isStatusLoading: boolean;
  isReadonly: boolean;
  onNavigate: (section: ProjectSection) => void;
  onOpenSpaces: (doc?: WorkspaceDoc) => void;
  onRefreshStatus: () => void;
}

/** Routes a project section to its page. Each page renders its own PageFrame. */
export function ProjectPage(props: ProjectPageProps) {
  const { client, projectId, isReadonly } = props;
  switch (props.section) {
    case "agent":
      return (
        <AgentChatPage
          client={client}
          gateway={props.gateway}
          chatWidth={props.chatWidth}
          isAutoTitleEnabled={props.isAutoTitleEnabled}
          projectId={projectId}
          sessionId={props.sessionId}
          initialDraft={props.initialDraft}
          status={props.status}
          isStatusLoading={props.isStatusLoading}
          isReadonly={isReadonly}
          onRefreshStatus={props.onRefreshStatus}
        />
      );
  }
}
