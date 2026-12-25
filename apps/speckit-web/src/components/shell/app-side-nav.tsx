import { Icon } from "@astryxdesign/core/Icon";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Kbd } from "@astryxdesign/core/Kbd";
import {
  SideNav,
  SideNavCollapseButton,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
  useSideNavCollapse,
} from "@astryxdesign/core/SideNav";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserErdClient,
  BrowserSpecKitRestClient,
  BrowserSystemDesignClient,
  ErdConversationSummary,
  ErdProjectSummary,
  GroupInfo,
  ProjectInfo,
  SdConversationSummary,
  SdProjectSummary,
  ServerInfo,
} from "@speckit-studio/client/browser";
import {
  BookOpen,
  Bot,
  Box,
  Database,
  Layers,
  Lock,
  Moon,
  Network,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { useState, type ComponentType, type MouseEvent, type SVGProps } from "react";
import type { SessionSummary } from "../../acp/types";
import { AddProjectDialog } from "./add-project-dialog";
import { CreateErdProjectDialog } from "../erd/erd-dialogs";
import { ErdProjectNavItem } from "../erd/erd-project-nav-item";
import { CreateSdProjectDialog } from "../system-design/sd-dialogs";
import { SdProjectNavItem } from "../system-design/sd-project-nav-item";
import { CollapsibleNavTreeSection, type NavTreeEntry } from "./collapsible-nav-tree-section";
import { RemoveProjectDialog } from "./remove-project-dialog";
import { CreateGroupDialog } from "../groups/create-group-dialog";
import { DeleteGroupDialog } from "../groups/delete-group-dialog";
import { GroupNavItem } from "../groups/group-nav-item";
import { useSessionDialogs, type SessionActionHandlers } from "../agent/session-list";
import { ProjectNavItem } from "./project-nav-item";
import { type SessionRowMenu } from "./project-session-nav-items";
import { sessionsForProject } from "./project-sessions";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import type { GroupSection, ProjectSection, SandboxSection } from "../../routes";

/** Hide projects that belong to at least one Project Group from the top-level ungrouped Projects list (FR-004). */
export function filterUngroupedProjects(projects: ProjectInfo[]): ProjectInfo[] {
  return projects.filter((p) => !p.groupIds || p.groupIds.length === 0);
}

/** Resolves the app's base path (stripping query params and hash route) for the logo home link. */
export function resolveAppBaseHref(loc?: Pick<Location, "pathname">): string {
  return loc?.pathname || "/";
}

/** Navigates to the app's base URL and triggers a full page refresh. */
export function navigateToBaseUrlAndRefresh(
  loc: Pick<Location, "origin" | "pathname" | "href" | "assign" | "reload">,
): void {
  const target = `${loc.origin}${resolveAppBaseHref(loc)}`;
  if (loc.href === target) {
    loc.reload();
  } else {
    loc.assign(target);
  }
}

interface NavEntry {
  section: ProjectSection;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const WORKFLOW_NAV: NavEntry[] = [{ section: "agent", label: "Agent", icon: Bot }];

const SANDBOX_NAV: readonly NavTreeEntry<SandboxSection>[] = [
  { id: "sandboxes", label: "Sandboxes", icon: Box },
  { id: "policy", label: "Network Policy", icon: Shield },
  { id: "secrets", label: "Secrets", icon: Lock },
  { id: "settings", label: "Sandbox Settings", icon: SlidersHorizontal },
];

interface AppSideNavProps {
  client: BrowserSpecKitRestClient | null;
  erdClient?: BrowserErdClient | null;
  serverInfo: ServerInfo | null;
  baseUrl: string;
  projects: ProjectInfo[];
  groups?: GroupInfo[];
  erdProjects?: ErdProjectSummary[];
  erdConversations?: readonly ErdConversationSummary[];
  selectedProjectId: string | null;
  /** Project row highlighted in the sidebar, or null on the initial Agent landing page before a project is clicked. */
  activeProjectId?: string | null;
  selectedGroupId?: string | null;
  selectedErdProjectId?: string | null;
  activeErdConversationId?: string | null;
  isErdPage?: boolean;
  sdClient?: BrowserSystemDesignClient | null;
  sdProjects?: readonly SdProjectSummary[];
  sdConversations?: readonly SdConversationSummary[];
  selectedSdProjectId?: string | null;
  activeSdConversationId?: string | null;
  isSdPage?: boolean;
  /** Currently open session on the Agent page, or null when on the landing page or another section. */
  activeSessionId: string | null;
  section: ProjectSection;
  groupSection?: GroupSection | null;
  sandboxSection: SandboxSection | null;
  isReadonly: boolean;
  busyProjectIds: ReadonlySet<string>;
  /** Agent sessions of every project and group, listed under each workspace row. */
  sessions: readonly SessionSummary[];
  sessionActions: SessionActionHandlers;
  colorMode: "light" | "dark";
  onSelectProject: (id: string) => void;
  onSelectGroup?: (id: string, section?: GroupSection) => void;
  onSelectErdProject?: (id: string | null) => void;
  onSelectErdConversation?: (projectId: string, conversationId: string) => void;
  onNewErdChat?: (projectId: string) => void;
  onRenameErdConversation?: (conv: ErdConversationSummary) => void;
  onArchiveErdConversation?: (conv: ErdConversationSummary) => void;
  onDeleteErdConversation?: (conv: ErdConversationSummary) => void;
  onErdProjectsChanged?: (selectId?: string | null) => void;
  onSelectSdProject?: (id: string | null) => void;
  onSelectSdConversation?: (projectId: string, conversationId: string) => void;
  onNewSdChat?: (projectId: string) => void;
  onRenameSdConversation?: (conv: SdConversationSummary) => void;
  onArchiveSdConversation?: (conv: SdConversationSummary) => void;
  onDeleteSdConversation?: (conv: SdConversationSummary) => void;
  onSdProjectsChanged?: (selectId?: string | null) => void;
  onSelectSection: (section: ProjectSection) => void;
  onSelectGroupSection?: (section: GroupSection) => void;
  onSelectSandboxSection: (section: SandboxSection) => void;
  onOpenSpaces: (id: string) => void;
  onOpenCode?: (id: string) => void;
  onOpenGroupSpaces?: (groupId: string) => void;
  onOpenSession: (projectId: string, sessionId: string) => void;
  onOpenGroupSession?: (groupId: string, sessionId: string) => void;
  onNewChat: (projectId: string) => void;
  onNewGroupChat?: (groupId: string) => void;
  onProjectsChanged: (selectId?: string) => void;
  onGroupsChanged?: (selectGroupId?: string) => void;
  onGroupDeleted?: (groupId: string) => void;
  onInitGroupSpecify?: (groupId: string) => void;
  onOpenPalette: () => void;
  onRefresh: () => void;
  onToggleColorMode: () => void;
  onOpenSettings: () => void;
  isCollapsed?: boolean;
  onCollapsedChange?: (isCollapsed: boolean) => void;
}

export function AppSideNav(props: AppSideNavProps) {
  const {
    serverInfo,
    projects,
    groups = [],
    erdProjects = [],
    erdConversations = [],
    sdProjects = [],
    sdConversations = [],
    selectedProjectId,
    selectedGroupId = null,
    selectedErdProjectId = null,
    activeErdConversationId = null,
    isErdPage = false,
    selectedSdProjectId = null,
    activeSdConversationId = null,
    isSdPage = false,
    section,
    groupSection = null,
    sandboxSection,
    onSelectSection,
    onSelectGroupSection,
    onSelectSandboxSection,
  } = props;
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [isCreateErdOpen, setIsCreateErdOpen] = useState(false);
  const [isCreateSdOpen, setIsCreateSdOpen] = useState(false);
  const [removingProjectId, setRemovingProjectId] = useState<string | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<GroupInfo | null>(null);
  // At nav level, so a dialog outlives the row and menu that opened it.
  const sessionDialogs = useSessionDialogs(props.sessionActions);
  const sessionMenu: SessionRowMenu = {
    isReadonly: props.isReadonly,
    actions: props.sessionActions,
    onRenameStart: sessionDialogs.startRename,
    onDeleteStart: sessionDialogs.startDelete,
  };
  const baseHref = resolveAppBaseHref(typeof window !== "undefined" ? window.location : undefined);
  const handleLogoClick = (event: MouseEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (typeof window === "undefined") return;
    event.preventDefault();
    navigateToBaseUrlAndRefresh(window.location);
  };
  const highlightedProjectId = props.activeProjectId !== undefined ? props.activeProjectId : selectedProjectId;
  const isGroupPage = Boolean(selectedGroupId && groupSection !== null);
  const hasWorkspace = Boolean(selectedProjectId || isGroupPage);
  const isSandboxPage = sandboxSection !== null;
  const isNonProjectPage = isSandboxPage || isErdPage || isSdPage;
  const ungroupedProjects = filterUngroupedProjects(projects);

  const activeNavSection: ProjectSection = isGroupPage ? "agent" : section;
  const handleSelectWorkflowSection = (target: ProjectSection) => {
    if (isGroupPage && onSelectGroupSection) onSelectGroupSection(target);
    else onSelectSection(target);
  };

  const renderNavEntry = (entry: NavEntry) => {
    return (
      <SideNavItem
        key={entry.section}
        label={entry.label}
        icon={<Icon icon={entry.icon} size="sm" />}
        isSelected={!isNonProjectPage && hasWorkspace && activeNavSection === entry.section}
        isDisabled={!hasWorkspace}
        onClick={() => handleSelectWorkflowSection(entry.section)}
      />
    );
  };

  const primaryNavPanel = useStudioPanel({
    slot: "primary-nav",
    label: "Navigation sidebar",
    storageKey: "primary-nav",
    defaultOpen: true,
    isEnabled: props.isCollapsed === undefined,
  });
  const isNavCollapsed = props.isCollapsed ?? !primaryNavPanel.isOpen;
  const handleNavCollapsedChange = (nextCollapsed: boolean) => {
    if (props.onCollapsedChange) props.onCollapsedChange(nextCollapsed);
    else primaryNavPanel.setOpen(!nextCollapsed);
  };
  const collapseButtonLabel = formatTooltipWithShortcut(
    isNavCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar",
    "toggle-primary-nav",
  );

  return (
    <>
      <SideNav
        collapsible={{
          isCollapsed: isNavCollapsed,
          onCollapsedChange: handleNavCollapsedChange,
          hasButton: false,
        }}
        resizable={{ defaultWidth: 272, minWidth: 232, maxWidth: 360, autoSaveId: "speckit-sidenav" }}
        header={
          <SideNavHeading
            heading="Spec Kit Studio"
            subheading={describeServer(serverInfo)}
            icon={<Icon icon={Layers} size="md" />}
            headingHref={baseHref}
            onClick={handleLogoClick}
            headerEndContent={<SideNavCollapseButton size="sm" label={collapseButtonLabel} />}
          />
        }
        topContent={<SideNavPaletteTrigger onOpenPalette={props.onOpenPalette} />}
        footerIcons={
          <>
            <IconButton
              label="API docs"
              tooltip="API docs"
              size="sm"
              variant="ghost"
              icon={<Icon icon={BookOpen} size="sm" />}
              href={`${props.baseUrl.replace(/\/+$/, "")}/docs/`}
              target="_blank"
              rel="noreferrer"
            />
            <IconButton
              label="Refresh"
              tooltip="Refresh projects and status"
              size="sm"
              variant="ghost"
              icon={<Icon icon={RefreshCw} size="sm" />}
              onClick={props.onRefresh}
            />
            <IconButton
              label={props.colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              tooltip={props.colorMode === "dark" ? "Light mode" : "Dark mode"}
              size="sm"
              variant="ghost"
              icon={props.colorMode === "dark" ? <Icon icon={Sun} size="sm" /> : <Icon icon={Moon} size="sm" />}
              onClick={props.onToggleColorMode}
            />
            <IconButton
              label="Settings"
              tooltip="Settings"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Settings} size="sm" />}
              onClick={props.onOpenSettings}
            />
          </>
        }
      >
        <SideNavSection title="Workflow">{WORKFLOW_NAV.map(renderNavEntry)}</SideNavSection>
        <SideNavSection
          title="ERD Designer"
          endContent={
            <IconButton
              label="New ERD schema project"
              tooltip="Create isolated ERD schema project"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Plus} size="sm" />}
              isDisabled={!props.client || props.isReadonly}
              onClick={() => setIsCreateErdOpen(true)}
            />
          }
        >
          <SideNavItem
            label="All Schema Projects"
            icon={<Icon icon={Database} size="sm" />}
            isSelected={isErdPage && !selectedErdProjectId}
            isDisabled={!props.client}
            onClick={() => props.onSelectErdProject?.(null)}
          />
          {erdProjects.map((ep) => (
            <ErdProjectNavItem
              key={ep.id}
              project={ep}
              conversations={erdConversations.filter((c) => c.projectId === ep.id)}
              gatewaySessions={sessionsForProject(props.sessions, `erd:${ep.id}`)}
              isBusy={props.busyProjectIds.has(`erd:${ep.id}`)}
              isSelected={isErdPage && selectedErdProjectId === ep.id}
              activeConversationId={isErdPage && selectedErdProjectId === ep.id ? activeErdConversationId : null}
              isReadonly={props.isReadonly}
              onSelectProject={() => props.onSelectErdProject?.(ep.id)}
              onSelectConversation={(convId) => props.onSelectErdConversation?.(ep.id, convId)}
              onNewChat={() => props.onNewErdChat?.(ep.id)}
              onRenameConversation={props.onRenameErdConversation}
              onArchiveConversation={props.onArchiveErdConversation}
              onDeleteConversation={props.onDeleteErdConversation}
            />
          ))}
        </SideNavSection>
        <SideNavSection
          title="System Design"
          endContent={
            <IconButton
              label="New system design project"
              tooltip="Create isolated System Design project"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Plus} size="sm" />}
              isDisabled={!props.client || props.isReadonly}
              onClick={() => setIsCreateSdOpen(true)}
            />
          }
        >
          <SideNavItem
            label="All System Designs"
            icon={<Icon icon={Network} size="sm" />}
            isSelected={isSdPage && !selectedSdProjectId}
            isDisabled={!props.client}
            onClick={() => props.onSelectSdProject?.(null)}
          />
          {sdProjects.map((sp) => (
            <SdProjectNavItem
              key={sp.id}
              project={sp}
              conversations={sdConversations.filter((c) => c.projectId === sp.id)}
              gatewaySessions={sessionsForProject(props.sessions, `sysdesign:${sp.id}`)}
              isBusy={props.busyProjectIds.has(`sysdesign:${sp.id}`)}
              isSelected={isSdPage && selectedSdProjectId === sp.id}
              activeConversationId={isSdPage && selectedSdProjectId === sp.id ? activeSdConversationId : null}
              isReadonly={props.isReadonly}
              onSelectProject={() => props.onSelectSdProject?.(sp.id)}
              onSelectConversation={(convId) => props.onSelectSdConversation?.(sp.id, convId)}
              onNewChat={() => props.onNewSdChat?.(sp.id)}
              onRenameConversation={props.onRenameSdConversation}
              onArchiveConversation={props.onArchiveSdConversation}
              onDeleteConversation={props.onDeleteSdConversation}
            />
          ))}
        </SideNavSection>
        <SideNavSection
          title="Groups"
          endContent={
            <IconButton
              label="New project group"
              tooltip="Create a virtual monorepo group"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Plus} size="sm" />}
              isDisabled={!props.client || props.isReadonly}
              onClick={() => setIsCreateGroupOpen(true)}
            />
          }
        >
          {groups.length === 0 ? (
            <EmptyGroupsHint />
          ) : (
            groups.map((g) => (
              <GroupNavItem
                key={g.id}
                group={g}
                sessions={sessionsForProject(props.sessions, g.id)}
                allSessions={props.sessions}
                isGroupSelected={!isNonProjectPage && isGroupPage && g.id === selectedGroupId}
                isShowingGroupAgent={!isNonProjectPage && isGroupPage && g.id === selectedGroupId && groupSection === "agent"}
                activeSessionId={!isNonProjectPage && isGroupPage && g.id === selectedGroupId ? props.activeSessionId : null}
                selectedProjectId={!isNonProjectPage && !isGroupPage ? highlightedProjectId : null}
                isShowingProjectAgent={!isNonProjectPage && !isGroupPage && section === "agent"}
                activeProjectSessionId={!isNonProjectPage && !isGroupPage ? props.activeSessionId : null}
                isBusy={props.busyProjectIds.has(g.id)}
                busyProjectIds={props.busyProjectIds}
                isReadonly={props.isReadonly}
                onSelectGroup={() => props.onSelectGroup?.(g.id, "agent")}
                onOpenMembers={() => props.onSelectGroup?.(g.id, "members")}
                onSelectMemberProject={(projectId) => props.onSelectProject(projectId)}
                onOpenMemberSession={(projectId, sessionId) => props.onOpenSession(projectId, sessionId)}
                onNewMemberChat={(projectId) => props.onNewChat(projectId)}
                onOpenMemberSpaces={(projectId) => props.onOpenSpaces(projectId)}
                onOpenMemberCode={props.onOpenCode ? (projectId) => props.onOpenCode!(projectId) : undefined}
                onNewChat={() => props.onNewGroupChat?.(g.id)}
                onOpenSession={(sessionId) => props.onOpenGroupSession?.(g.id, sessionId)}
                sessionMenu={sessionMenu}
                onOpenSpaces={() => props.onOpenGroupSpaces?.(g.id)}
                onInitSpecify={() => props.onInitGroupSpecify?.(g.id)}
                onRenameStart={() => props.onSelectGroup?.(g.id, "members")}
                onDeleteStart={() => setDeletingGroup(g)}
              />
            ))
          )}
        </SideNavSection>
        <SideNavSection
          title="Projects"
          endContent={
            <IconButton
              label="Add project"
              tooltip="Add project by path"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Plus} size="sm" />}
              isDisabled={!props.client || props.isReadonly}
              onClick={() => setIsAddOpen(true)}
            />
          }
        >
          {ungroupedProjects.length === 0 ? (
            <EmptyProjectsHint hasGroups={groups.length > 0 && projects.length > 0} />
          ) : (
            ungroupedProjects.map((p) => (
              <ProjectNavItem
                key={p.id}
                project={p}
                sessions={sessionsForProject(props.sessions, p.id)}
                isSelected={!isNonProjectPage && !isGroupPage && p.id === highlightedProjectId}
                isShowingAgent={!isNonProjectPage && !isGroupPage && p.id === highlightedProjectId && section === "agent"}
                activeSessionId={!isNonProjectPage && !isGroupPage && p.id === highlightedProjectId ? props.activeSessionId : null}
                isBusy={props.busyProjectIds.has(p.id)}
                isReadonly={props.isReadonly}
                canRemove={p.source === "registered" && !props.isReadonly && Boolean(props.client)}
                onSelect={() => props.onSelectProject(p.id)}
                onNewChat={() => props.onNewChat(p.id)}
                onOpenSession={(sessionId) => props.onOpenSession(p.id, sessionId)}
                sessionMenu={sessionMenu}
                onOpenSpaces={() => props.onOpenSpaces(p.id)}
                onOpenCode={props.onOpenCode ? () => props.onOpenCode!(p.id) : undefined}
                onRemoveStart={() => setRemovingProjectId(p.id)}
              />
            ))
          )}
        </SideNavSection>
        <CollapsibleNavTreeSection
          id="sandbox"
          title="Sandbox"
          railIcon={Box}
          entries={SANDBOX_NAV}
          activeId={sandboxSection}
          isDisabled={!props.client}
          onSelect={onSelectSandboxSection}
        />
      </SideNav>

      <CreateGroupDialog
        isOpen={isCreateGroupOpen}
        onOpenChange={setIsCreateGroupOpen}
        client={props.client}
        onCreated={(groupId) => props.onGroupsChanged?.(groupId)}
      />
      <CreateErdProjectDialog
        isOpen={isCreateErdOpen}
        onOpenChange={setIsCreateErdOpen}
        client={props.erdClient ?? null}
        onCreated={(id) => props.onErdProjectsChanged?.(id)}
      />
      <CreateSdProjectDialog
        isOpen={isCreateSdOpen}
        onOpenChange={setIsCreateSdOpen}
        client={props.sdClient ?? null}
        onCreated={(id) => props.onSdProjectsChanged?.(id)}
      />
      {deletingGroup && props.client && (
        <DeleteGroupDialog
          group={deletingGroup}
          client={props.client}
          onClose={() => setDeletingGroup(null)}
          onDeleted={(groupId) => props.onGroupDeleted?.(groupId)}
        />
      )}
      <AddProjectDialog
        isOpen={isAddOpen}
        onOpenChange={setIsAddOpen}
        client={props.client}
        onAdded={(id) => props.onProjectsChanged(id)}
      />
      {removingProjectId && props.client && (
        <RemoveProjectDialog
          projectId={removingProjectId}
          client={props.client}
          onClose={() => setRemovingProjectId(null)}
          onRemoved={() => props.onProjectsChanged()}
        />
      )}
      {sessionDialogs.element}
    </>
  );
}

function SideNavPaletteTrigger({ onOpenPalette }: { onOpenPalette: () => void }) {
  const { isCollapsed } = useSideNavCollapse();
  if (isCollapsed) {
    return (
      <VStack gap={1} align="center">
        <SideNavCollapseButton />
        <IconButton
          label="Search & run…"
          tooltip="Search & run… (⌘K)"
          variant="secondary"
          size="md"
          icon={<Icon icon={Search} size="sm" />}
          onClick={onOpenPalette}
        />
      </VStack>
    );
  }
  return (
    <Button
      label="Search & run…"
      variant="secondary"
      width="100%"
      icon={<Icon icon={Search} size="sm" />}
      endContent={<Kbd keys="⌘K" />}
      onClick={onOpenPalette}
    />
  );
}

function EmptyGroupsHint() {
  const { isCollapsed } = useSideNavCollapse();
  if (isCollapsed) return null;
  return (
    <Text type="supporting" color="secondary">
      No groups yet. Create a group to link multiple folders.
    </Text>
  );
}

function EmptyProjectsHint({ hasGroups }: { hasGroups: boolean }) {
  const { isCollapsed } = useSideNavCollapse();
  if (isCollapsed) return null;
  return (
    <Text type="supporting" color="secondary">
      {hasGroups
        ? "All projects are organized inside groups above."
        : "No projects yet. Add a folder that has a .specify directory."}
    </Text>
  );
}

function describeServer(serverInfo: ServerInfo | null): string {
  if (!serverInfo) return "Disconnected";
  const access = serverInfo.readonly ? "read-only" : serverInfo.auth.name;
  return `specify ${serverInfo.specifyVersion ?? "ready"} · ${access}`;
}
