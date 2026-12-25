import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type { ServerInfo } from "@speckit-studio/client/browser";
import { Bot, Box, Code2, Database, KeyRound, Network, Server, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SettingsCard, SettingsRow } from "./settings-primitives";

/**
 * Sync the token form draft with an external (cross-tab) token update only when the user
 * has not modified the input relative to the previously committed token.
 */
export function reconcileTokenDraft(currentDraft: string, previousToken: string, nextToken: string): string {
  return currentDraft.trim() === previousToken.trim() ? nextToken : currentDraft;
}

export interface ConnectionPanelProps {
  isOpen: boolean;
  serverUrl: string;
  gatewayUrl: string;
  sandboxUrl: string;
  erdUrl?: string;
  systemDesignUrl?: string;
  ideUrl?: string;
  token: string;
  tokenStorageWarning?: string | null;
  serverInfo?: Pick<ServerInfo, "version"> | null;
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
}

export function ConnectionPanel({
  isOpen,
  serverUrl,
  gatewayUrl,
  sandboxUrl,
  erdUrl = "",
  systemDesignUrl = "",
  ideUrl = "",
  token,
  tokenStorageWarning = null,
  serverInfo,
  onSaveConnection,
  onClearToken,
}: ConnectionPanelProps) {
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [gatewayUrlDraft, setGatewayUrlDraft] = useState(gatewayUrl);
  const [sandboxUrlDraft, setSandboxUrlDraft] = useState(sandboxUrl);
  const [erdUrlDraft, setErdUrlDraft] = useState(erdUrl);
  const [systemDesignUrlDraft, setSystemDesignUrlDraft] = useState(systemDesignUrl);
  const [ideUrlDraft, setIdeUrlDraft] = useState(ideUrl);
  const [tokenDraft, setTokenDraft] = useState(token);
  const [isSaved, setIsSaved] = useState(false);
  const [isCleared, setIsCleared] = useState(false);
  const wasOpenRef = useRef(isOpen);
  const prevCommittedTokenRef = useRef(token);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      prevCommittedTokenRef.current = token;
      return;
    }
    if (justOpened) {
      setUrlDraft(serverUrl);
      setGatewayUrlDraft(gatewayUrl);
      setSandboxUrlDraft(sandboxUrl);
      setErdUrlDraft(erdUrl);
      setSystemDesignUrlDraft(systemDesignUrl);
      setIdeUrlDraft(ideUrl);
      setTokenDraft(token);
      setIsSaved(false);
      setIsCleared(false);
      prevCommittedTokenRef.current = token;
      return;
    }
    if (prevCommittedTokenRef.current !== token) {
      const prevCommitted = prevCommittedTokenRef.current;
      prevCommittedTokenRef.current = token;
      setTokenDraft((currentDraft) => reconcileTokenDraft(currentDraft, prevCommitted, token));
    }
  }, [isOpen, serverUrl, gatewayUrl, sandboxUrl, erdUrl, systemDesignUrl, ideUrl, token]);

  const trimmedUrl = urlDraft.trim();
  const trimmedGatewayUrl = gatewayUrlDraft.trim();
  const trimmedSandboxUrl = sandboxUrlDraft.trim();
  const trimmedErdUrl = erdUrlDraft.trim();
  const trimmedSystemDesignUrl = systemDesignUrlDraft.trim();
  const trimmedIdeUrl = ideUrlDraft.trim();
  const trimmedToken = tokenDraft.trim();
  const hasSavedToken = Boolean(token.trim());

  const isDirty =
    trimmedUrl !== serverUrl.trim() ||
    trimmedGatewayUrl !== gatewayUrl.trim() ||
    trimmedSandboxUrl !== sandboxUrl.trim() ||
    trimmedErdUrl !== erdUrl.trim() ||
    trimmedSystemDesignUrl !== systemDesignUrl.trim() ||
    trimmedIdeUrl !== ideUrl.trim() ||
    trimmedToken !== token.trim();

  const canSave = Boolean(trimmedToken) && isDirty;

  const updateDraft = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setIsSaved(false);
    setIsCleared(false);
  };

  const handleReset = () => {
    setUrlDraft(serverUrl);
    setGatewayUrlDraft(gatewayUrl);
    setSandboxUrlDraft(sandboxUrl);
    setErdUrlDraft(erdUrl);
    setSystemDesignUrlDraft(systemDesignUrl);
    setIdeUrlDraft(ideUrl);
    setTokenDraft(token);
    setIsSaved(false);
    setIsCleared(false);
  };

  const handleSave = () => {
    if (!canSave) return;
    onSaveConnection(
      trimmedUrl,
      trimmedToken,
      trimmedGatewayUrl,
      trimmedSandboxUrl,
      trimmedErdUrl,
      trimmedSystemDesignUrl,
      trimmedIdeUrl,
    );
    setIsSaved(true);
    setIsCleared(false);
  };

  const handleClearToken = () => {
    if (!hasSavedToken) return;
    onClearToken?.();
    setTokenDraft("");
    setIsSaved(false);
    setIsCleared(true);
  };

  const statusMessage = tokenStorageWarning
    ? tokenStorageWarning
    : isCleared
      ? "Saved token cleared from this browser."
      : isSaved
        ? "Connection saved."
        : !trimmedToken
          ? "A bearer token is required to connect."
          : "Changes apply when you save.";

  return (
    <VStack gap={5}>
      <SettingsCard title="Service endpoints">
        <SettingsRow
          title="speckit-rest"
          titleAccessory={serverInfo ? <Token label={`v${serverInfo.version}`} size="sm" color="green" /> : undefined}
          icon={Server}
          description="Leave blank to use the local dev proxy (/v1 → 127.0.0.1:8765)."
          control={
            <TextInput
              label="Server URL"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Same origin (dev proxy)"
              value={urlDraft}
              onChange={updateDraft(setUrlDraft)}
              onEnter={handleSave}
            />
          }
        />
        <SettingsRow
          title="Agent gateway"
          icon={Bot}
          description="speckit-acp for agent chat. Blank uses the dev proxy (/v1/acp)."
          control={
            <TextInput
              label="Agent gateway URL"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Same origin (dev proxy)"
              value={gatewayUrlDraft}
              onChange={updateDraft(setGatewayUrlDraft)}
              onEnter={handleSave}
            />
          }
        />
        <SettingsRow
          title="Sandbox service"
          icon={Box}
          description="speckit-sandbox for Docker sandboxes. Blank uses the dev proxy (/v1/sandbox)."
          control={
            <TextInput
              label="Sandbox service URL"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Same origin (dev proxy)"
              value={sandboxUrlDraft}
              onChange={updateDraft(setSandboxUrlDraft)}
              onEnter={handleSave}
            />
          }
        />
        <SettingsRow
          title="ERD service"
          icon={Database}
          description="speckit-erd for database-backed ERD projects & agent sessions. Blank uses the dev proxy (/v1/erd → 127.0.0.1:8768)."
          control={
            <TextInput
              label="ERD Server URL"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Same origin (proxied to http://127.0.0.1:8768)"
              value={erdUrlDraft}
              onChange={updateDraft(setErdUrlDraft)}
              onEnter={handleSave}
            />
          }
        />
        <SettingsRow
          title="System Design service"
          icon={Network}
          description="speckit-system-design for isolated C4/Flow/ADR architecture projects & agent sessions. Blank uses the dev proxy (/v1/system-design → 127.0.0.1:8769)."
          control={
            <TextInput
              label="System Design Server URL"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Same origin (proxied to http://127.0.0.1:8769)"
              value={systemDesignUrlDraft}
              onChange={updateDraft(setSystemDesignUrlDraft)}
              onEnter={handleSave}
            />
          }
        />
        <SettingsRow
          title="Read-Only IDE service"
          icon={Code2}
          description="speckit-ide for flat project source explorer, full-text search, and Git diffs. Blank uses the dev proxy (/v1/ide → 127.0.0.1:8770)."
          control={
            <TextInput
              label="IDE Server URL"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Same origin (proxied to http://127.0.0.1:8770)"
              value={ideUrlDraft}
              onChange={updateDraft(setIdeUrlDraft)}
              onEnter={handleSave}
            />
          }
        />
      </SettingsCard>

      <SettingsCard title="Authentication">
        <SettingsRow
          title="Bearer token"
          icon={KeyRound}
          description="From ~/.local/state/speckit-rest/token. Saved across this browser (including new tabs and restarts) until cleared. Clear it on shared computers."
          control={
            <TextInput
              label="Bearer token"
              isLabelHidden
              type="password"
              size="sm"
              width="100%"
              placeholder="Paste bearer token"
              value={tokenDraft}
              onChange={updateDraft(setTokenDraft)}
              onEnter={handleSave}
            />
          }
        />
        <SettingsRow
          title="Saved browser token"
          icon={Trash2}
          description="Remove the saved bearer token from this browser and disconnect all open Studio tabs."
          control={
            <Button
              label="Clear token"
              variant="destructive"
              size="sm"
              isDisabled={!hasSavedToken}
              onClick={handleClearToken}
            />
          }
        />
      </SettingsCard>

      <HStack justify="between" align="center" gap={3}>
        <Text type="supporting" color="secondary" role="status">
          {statusMessage}
        </Text>
        <HStack gap={2}>
          <Button label="Reset" variant="ghost" size="sm" isDisabled={!isDirty} onClick={handleReset} />
          <Button label="Save connection" variant="primary" size="sm" isDisabled={!canSave} onClick={handleSave} />
        </HStack>
      </HStack>
    </VStack>
  );
}
