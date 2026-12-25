import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { Download, FileDiff, GitBranch, GitCommitHorizontal, RefreshCw, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type {
  SandboxExportResult,
  SandboxGitDiffResult,
  SandboxGitFetchResult,
  SandboxGitState,
  SandboxInfo,
} from "../../sandbox/types";

interface SandboxGitPanelProps {
  client: SandboxServiceClient;
  sandbox: SandboxInfo;
  isReadonly: boolean;
}

export function SandboxGitPanel({ client, sandbox, isReadonly }: SandboxGitPanelProps) {
  const defaultWorkspace = sandbox.workspaces[0] ?? "";
  const [repoPath, setRepoPath] = useState(defaultWorkspace);
  const [customPathDraft, setCustomPathDraft] = useState(defaultWorkspace);
  const [gitState, setGitState] = useState<SandboxGitState | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [diffResult, setDiffResult] = useState<SandboxGitDiffResult | null>(null);
  const [isDiffLoading, setIsDiffLoading] = useState(false);

  const [commitMessage, setCommitMessage] = useState("");
  const [isCommitting, setIsCommitting] = useState(false);

  const [fetchedRemote, setFetchedRemote] = useState<SandboxGitFetchResult | null>(null);
  const [isFetching, setIsFetching] = useState(false);

  const [exportBranchName, setExportBranchName] = useState(`sandbox/${sandbox.name}`);
  const [exportSourceRef, setExportSourceRef] = useState("HEAD");
  const [isForceExport, setIsForceExport] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastExport, setLastExport] = useState<SandboxExportResult | null>(null);

  useEffect(() => {
    const nextPath = sandbox.workspaces[0] ?? "";
    setRepoPath(nextPath);
    setCustomPathDraft(nextPath);
    setExportBranchName(`sandbox/${sandbox.name}`);
    setExportSourceRef("HEAD");
    setIsForceExport(false);
    setDiffResult(null);
    setFetchedRemote(null);
    setLastExport(null);
    setError(null);
    setNotice(null);
  }, [sandbox.name, sandbox.workspaces]);

  const loadGit = useCallback(async () => {
    if (!repoPath.trim()) {
      setGitState(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await client.getGitState(sandbox.name, repoPath.trim());
      setGitState(res.git);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsLoading(false);
    }
  }, [client, sandbox.name, repoPath]);

  useEffect(() => {
    void loadGit();
  }, [loadGit]);

  const loadDiff = async () => {
    if (!repoPath.trim()) return;
    setIsDiffLoading(true);
    setError(null);
    try {
      const res = await client.getGitDiff(sandbox.name, repoPath.trim());
      setDiffResult(res);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsDiffLoading(false);
    }
  };

  const commitDirty = async () => {
    if (!repoPath.trim() || !commitMessage.trim()) return;
    setIsCommitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await client.commitGitChanges(sandbox.name, {
        cwd: repoPath.trim(),
        message: commitMessage.trim(),
      });
      setCommitMessage("");
      setDiffResult(null);
      setNotice(`Committed ${res.commit.shortCommit} inside sandbox.`);
      await loadGit();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsCommitting(false);
    }
  };

  const fetchFromSandbox = async () => {
    if (!repoPath.trim()) return;
    setIsFetching(true);
    setError(null);
    setNotice(null);
    try {
      const res = await client.fetchGitRemote(sandbox.name, repoPath.trim());
      setFetchedRemote(res);
      setNotice(`Fetched ${res.branches.length} branch${res.branches.length === 1 ? "" : "es"} from ${res.remote}.`);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsFetching(false);
    }
  };

  const exportToHost = async () => {
    if (!repoPath.trim() || !exportBranchName.trim()) return;
    setIsExporting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await client.exportBranch(sandbox.name, {
        hostRepoPath: repoPath.trim(),
        branch: exportBranchName.trim(),
        sourceRef: exportSourceRef.trim() || "HEAD",
        force: isForceExport,
      });
      setLastExport(res.export);
      setNotice(`Exported ${res.export.commit.slice(0, 7)} to host branch "${res.export.branch}".`);
      await loadGit();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <VStack gap={3}>
      {sandbox.workspaces.length > 1 ? (
        <Selector
          label="Workspace repository"
          size="sm"
          value={repoPath}
          options={sandbox.workspaces.map((w) => ({ value: w, label: w }))}
          onChange={(v) => v && setRepoPath(v)}
        />
      ) : sandbox.workspaces.length === 0 ? (
        <HStack gap={2} align="end">
          <StackItem size="fill">
            <TextInput
              label="Sandbox repo path (mountless)"
              size="sm"
              value={customPathDraft}
              onChange={setCustomPathDraft}
              placeholder="/workspace/my-repo"
              onEnter={() => setRepoPath(customPathDraft.trim())}
            />
          </StackItem>
          <Button
            label="Inspect"
            size="sm"
            variant="secondary"
            isDisabled={!customPathDraft.trim()}
            onClick={() => setRepoPath(customPathDraft.trim())}
          />
        </HStack>
      ) : null}

      {error && <Banner status="error" title="Git workflow error" description={error} isDismissable onDismiss={() => setError(null)} />}
      {notice && <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />}

      {!repoPath.trim() ? (
        <EmptyState
          title="Mountless sandbox"
          description="Enter a repository path cloned inside this sandbox to inspect its Git status, commits, and worktrees."
          icon={<Icon icon={GitBranch} size="md" />}
          isCompact
        />
      ) : isLoading && !gitState ? (
        <Text color="secondary">Inspecting Git state…</Text>
      ) : gitState && !gitState.isGitRepo ? (
        <EmptyState
          title="Not a Git work tree inside sandbox"
          description="This workspace is either not a Git repository or a host Git worktree whose parent .git directory is outside the sandbox mount."
          icon={<Icon icon={GitBranch} size="md" />}
          isCompact
        />
      ) : gitState ? (
        <VStack gap={3}>
          <HStack justify="between" align="center">
            <HStack gap={1.5} align="center" wrap="wrap">
              <Badge label={gitState.isCloneMode ? "Clone mode" : "Direct / Mountless"} variant={gitState.isCloneMode ? "info" : "neutral"} />
              {gitState.branch && <Badge label={gitState.branch} variant="success" />}
              {gitState.shortHead && <Code color="secondary">{gitState.shortHead}</Code>}
            </HStack>
            <IconButton
              label="Refresh Git state"
              tooltip="Refresh Git state"
              size="sm"
              variant="ghost"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              isDisabled={isLoading}
              onClick={() => void loadGit()}
            />
          </HStack>

          <MetadataList>
            <MetadataListItem label="Path">
              <Code color="secondary">{gitState.repoPath}</Code>
            </MetadataListItem>
            <MetadataListItem label="Host remote">
              <Code color="secondary">
                {gitState.hostRemoteUrl ? `${gitState.hostRemoteName} (${gitState.hostRemoteUrl})` : "Not configured"}
              </Code>
            </MetadataListItem>
          </MetadataList>

          <Divider />

          <VStack gap={2}>
            <HStack justify="between" align="center">
              <Text weight="semibold">Working tree ({gitState.dirtyFiles.length} changed)</Text>
              <Button
                label={isDiffLoading ? "Loading…" : diffResult ? "Refresh diff" : "View diff"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={FileDiff} size="xsm" />}
                isDisabled={isDiffLoading}
                onClick={() => void loadDiff()}
              />
            </HStack>

            {gitState.dirtyFiles.length === 0 ? (
              <Text type="supporting" color="secondary">Clean working tree inside sandbox.</Text>
            ) : (
              <>
                <List density="compact" hasDividers>
                  {gitState.dirtyFiles.slice(0, 15).map((f) => (
                    <ListItem
                      key={`${f.status}:${f.path}`}
                      label={f.path}
                      endContent={<Badge label={f.status} variant={f.status === "??" ? "warning" : "info"} />}
                    />
                  ))}
                </List>
                {gitState.dirtyFiles.length > 15 && (
                  <Text type="supporting" color="secondary">
                    +{gitState.dirtyFiles.length - 15} more changed files
                  </Text>
                )}
                <HStack gap={2} align="end">
                  <StackItem size="fill">
                    <TextInput
                      label="Commit message"
                      size="sm"
                      value={commitMessage}
                      onChange={setCommitMessage}
                      placeholder="Checkpoint sandbox changes"
                      isDisabled={isReadonly || isCommitting}
                      onEnter={() => void commitDirty()}
                    />
                  </StackItem>
                  <Button
                    label={isCommitting ? "Committing…" : "Commit"}
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={GitCommitHorizontal} size="xsm" />}
                    isDisabled={isReadonly || isCommitting || !commitMessage.trim()}
                    onClick={() => void commitDirty()}
                  />
                </HStack>
              </>
            )}

            {diffResult && (
              <VStack gap={1}>
                {diffResult.isTruncated && (
                  <Text type="supporting" color="secondary">Diff output truncated to 128 KB.</Text>
                )}
                <CodeBlock
                  code={diffResult.diff.trim() || "(no diff output)"}
                  language="diff"
                  size="sm"
                  width="100%"
                  maxHeight={240}
                  hasLanguageLabel={false}
                  isWrapped
                />
              </VStack>
            )}
          </VStack>

          {gitState.isCloneMode && (
            <>
              <Divider />
              <VStack gap={2}>
                <HStack justify="between" align="center">
                  <Text weight="semibold">Bring changes to host</Text>
                  <Button
                    label={isFetching ? "Fetching…" : `Fetch ${gitState.hostRemoteName}`}
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={Download} size="xsm" />}
                    isDisabled={isReadonly || isFetching}
                    onClick={() => void fetchFromSandbox()}
                  />
                </HStack>

                {fetchedRemote && fetchedRemote.branches.length > 0 && (
                  <List density="compact" hasDividers>
                    {fetchedRemote.branches.map((b) => (
                      <ListItem
                        key={b.name}
                        label={`${fetchedRemote.remote}/${b.name}`}
                        endContent={<Code color="secondary">{b.commit}</Code>}
                      />
                    ))}
                  </List>
                )}

                <TextInput
                  label="Host branch name"
                  size="sm"
                  value={exportBranchName}
                  onChange={setExportBranchName}
                  placeholder={`sandbox/${sandbox.name}`}
                  isDisabled={isReadonly || isExporting}
                />

                <TextInput
                  label="Sandbox ref"
                  size="sm"
                  value={exportSourceRef}
                  onChange={setExportSourceRef}
                  placeholder="HEAD"
                  isDisabled={isReadonly || isExporting}
                />

                <Switch
                  label="Overwrite host branch if it exists"
                  size="sm"
                  value={isForceExport}
                  isDisabled={isReadonly || isExporting}
                  onChange={setIsForceExport}
                />

                <HStack justify="end">
                  <Button
                    label={isExporting ? "Exporting…" : "Export to host branch"}
                    size="sm"
                    variant="primary"
                    icon={<Icon icon={Upload} size="xsm" />}
                    isDisabled={isReadonly || isExporting || !exportBranchName.trim()}
                    onClick={() => void exportToHost()}
                  />
                </HStack>

                {lastExport && (
                  <Text type="supporting" color="secondary">
                    Review on host with <Code>git switch {lastExport.branch}</Code> or{" "}
                    <Code>git diff HEAD..{lastExport.branch}</Code>.
                  </Text>
                )}
              </VStack>
            </>
          )}

          {gitState.recentCommits.length > 0 && (
            <>
              <Divider />
              <VStack gap={2}>
                <Text weight="semibold">Recent commits</Text>
                <List density="compact" hasDividers>
                  {gitState.recentCommits.slice(0, 6).map((c) => (
                    <ListItem
                      key={c.hash}
                      label={c.subject || "(no message)"}
                      description={c.author}
                      endContent={<Code color="secondary">{c.shortHash}</Code>}
                    />
                  ))}
                </List>
              </VStack>
            </>
          )}

          {gitState.worktrees.length > 1 && (
            <>
              <Divider />
              <VStack gap={2}>
                <Text weight="semibold">Sandbox worktrees ({gitState.worktrees.length})</Text>
                <List density="compact" hasDividers>
                  {gitState.worktrees.map((wt) => (
                    <ListItem
                      key={wt.path}
                      label={wt.path}
                      endContent={
                        <Badge
                          label={wt.branch ?? (wt.isDetached ? "detached" : "worktree")}
                          variant="neutral"
                        />
                      }
                    />
                  ))}
                </List>
              </VStack>
            </>
          )}
        </VStack>
      ) : null}
    </VStack>
  );
}
