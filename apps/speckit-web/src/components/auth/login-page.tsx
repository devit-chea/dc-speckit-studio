import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { ServerInfo } from "@speckit-studio/client/browser";
import { KeyRound, Layers, Moon, Sun } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";
import {
  verifyApiKeyConnection,
  type VerifyApiKeyClientLike,
  type VerifyApiKeyResult,
} from "./verify-api-key";

const pageStyle: CSSProperties = {
  minHeight: "100vh",
  backgroundColor: "var(--color-background-body)",
};

const contentStyle: CSSProperties = {
  width: "100%",
  maxWidth: 420,
};

export interface LoginSubmitPayload {
  apiKey: string;
  serverInfo: ServerInfo;
  baseUrl: string;
  acpUrl: string;
  sandboxUrl: string;
  erdUrl: string;
  systemDesignUrl?: string;
  ideUrl?: string;
}

export interface LoginErrorState {
  kind: "empty" | "unauthorized" | "unreachable";
  message: string;
}

export interface LoginPageProps {
  initialBaseUrl: string;
  initialAcpUrl: string;
  initialSandboxUrl: string;
  initialErdUrl: string;
  initialSystemDesignUrl?: string;
  initialIdeUrl?: string;
  colorMode: "light" | "dark";
  notice?: string | null;
  storageWarning?: string | null;
  /** Optional deterministic initial error state for unit/SSR tests. */
  initialError?: LoginErrorState | null;
  /** Optional verification client factory override for deterministic tests. */
  createClientFn?: (baseUrl: string, apiKey: string) => VerifyApiKeyClientLike;
  onToggleColorMode: () => void;
  onAuthenticated: (payload: LoginSubmitPayload) => void;
}

export function LoginPage({
  initialBaseUrl,
  initialAcpUrl,
  initialSandboxUrl,
  initialErdUrl,
  initialSystemDesignUrl = "",
  initialIdeUrl = "",
  colorMode,
  notice = null,
  storageWarning = null,
  initialError = null,
  createClientFn,
  onToggleColorMode,
  onAuthenticated,
}: LoginPageProps) {
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [baseUrlDraft, setBaseUrlDraft] = useState(initialBaseUrl);
  const [acpUrlDraft, setAcpUrlDraft] = useState(initialAcpUrl);
  const [sandboxUrlDraft, setSandboxUrlDraft] = useState(initialSandboxUrl);
  const [erdUrlDraft, setErdUrlDraft] = useState(initialErdUrl);
  const [systemDesignUrlDraft, setSystemDesignUrlDraft] = useState(initialSystemDesignUrl);
  const [ideUrlDraft, setIdeUrlDraft] = useState(initialIdeUrl);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<LoginErrorState | null>(initialError);
  const [isEndpointsOpen, setIsEndpointsOpen] = useState(
    () => Boolean(initialBaseUrl.trim()) || initialError?.kind === "unreachable",
  );
  const isSubmittingRef = useRef(false);

  const trimmedKey = apiKeyDraft.trim();
  const canSubmit = Boolean(trimmedKey) && !isVerifying;

  const handleSubmit = async () => {
    if (!canSubmit || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsVerifying(true);
    setError(null);

    let result: VerifyApiKeyResult;
    try {
      result = await verifyApiKeyConnection({
        baseUrl: baseUrlDraft,
        apiKey: apiKeyDraft,
        createClientFn,
      });
    } finally {
      isSubmittingRef.current = false;
      setIsVerifying(false);
    }

    if (!result.ok) {
      setError({ kind: result.kind, message: result.message });
      if (result.kind === "unreachable") {
        setIsEndpointsOpen(true);
      }
      return;
    }

    onAuthenticated({
      apiKey: result.apiKey,
      serverInfo: result.serverInfo,
      baseUrl: baseUrlDraft.trim(),
      acpUrl: acpUrlDraft.trim(),
      sandboxUrl: sandboxUrlDraft.trim(),
      erdUrl: erdUrlDraft.trim(),
      systemDesignUrl: systemDesignUrlDraft.trim(),
      ideUrl: ideUrlDraft.trim(),
    });
  };

  const handleKeyChange = (value: string) => {
    setApiKeyDraft(value);
    if (error) setError(null);
  };

  const handleEndpointChange = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (error?.kind === "unreachable") setError(null);
  };

  return (
    <VStack style={pageStyle} align="stretch">
      <HStack justify="end" padding={4}>
        <IconButton
          label={colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          tooltip={colorMode === "dark" ? "Light mode" : "Dark mode"}
          size="sm"
          variant="ghost"
          icon={colorMode === "dark" ? <Icon icon={Sun} size="sm" /> : <Icon icon={Moon} size="sm" />}
          onClick={onToggleColorMode}
        />
      </HStack>

      <StackItem size="fill">
        <Center role="main" axis="both" padding={6} height="100%">
          <VStack gap={4} align="center" style={contentStyle}>
            <VStack gap={2} align="center">
              <Icon icon={Layers} size="lg" />
              <Text type="body" weight="bold" size="lg">
                Spec Kit Studio
              </Text>
            </VStack>

            <Card padding={8} width="100%">
              <VStack gap={4} align="stretch">
                <VStack gap={1} align="center">
                  <Heading level={2} accessibilityLevel={1}>
                    Sign in with API key
                  </Heading>
                  <Text type="body" color="secondary" size="sm" justify="center">
                    Connect to your Spec Kit Studio server to access projects, agents, and Spaces.
                  </Text>
                </VStack>

                {error && <Banner status="error" title={error.message} container="card" />}

                {!error && notice && <Banner status="warning" title={notice} container="card" />}

                {storageWarning && <Banner status="warning" title={storageWarning} container="card" />}

                <TextInput
                  label="API key"
                  description="Found in ~/.local/state/speckit-rest/token or your server API key configuration."
                  placeholder="Paste your API key"
                  type="password"
                  size="lg"
                  width="100%"
                  isRequired
                  hasAutoFocus
                  startIcon={<Icon icon={KeyRound} size="sm" />}
                  autoComplete="off"
                  hasSpellCheck={false}
                  hasAutoCorrect={false}
                  autoCapitalize="none"
                  value={apiKeyDraft}
                  onChange={handleKeyChange}
                  onEnter={() => void handleSubmit()}
                  status={
                    error?.kind === "unauthorized" || error?.kind === "empty"
                      ? { type: "error", message: error.message }
                      : undefined
                  }
                />

                <Button
                  label="Sign in"
                  variant="primary"
                  size="lg"
                  isLoading={isVerifying}
                  isDisabled={!canSubmit}
                  onClick={() => void handleSubmit()}
                />

                <Collapsible
                  trigger={
                    <Text type="label" color="secondary">
                      Server endpoints
                    </Text>
                  }
                  isOpen={isEndpointsOpen}
                  onOpenChange={setIsEndpointsOpen}
                >
                  <VStack gap={3} paddingBlockStart={3}>
                    <TextInput
                      label="speckit-rest URL"
                      description="Leave blank to use the local dev proxy (/v1 → 127.0.0.1:8765)."
                      placeholder="Same origin (dev proxy)"
                      size="sm"
                      width="100%"
                      value={baseUrlDraft}
                      onChange={handleEndpointChange(setBaseUrlDraft)}
                      onEnter={() => void handleSubmit()}
                    />
                    <TextInput
                      label="Agent gateway URL"
                      description="speckit-acp for agent chat. Blank uses the dev proxy (/v1/acp)."
                      placeholder="Same origin (dev proxy)"
                      size="sm"
                      width="100%"
                      value={acpUrlDraft}
                      onChange={handleEndpointChange(setAcpUrlDraft)}
                      onEnter={() => void handleSubmit()}
                    />
                    <TextInput
                      label="Sandbox service URL"
                      description="speckit-sandbox for Docker sandboxes. Blank uses the dev proxy (/v1/sandbox)."
                      placeholder="Same origin (dev proxy)"
                      size="sm"
                      width="100%"
                      value={sandboxUrlDraft}
                      onChange={handleEndpointChange(setSandboxUrlDraft)}
                      onEnter={() => void handleSubmit()}
                    />
                    <TextInput
                      label="ERD service URL"
                      description="speckit-erd for ERD projects. Blank uses the dev proxy (/v1/erd)."
                      placeholder="Same origin (dev proxy)"
                      size="sm"
                      width="100%"
                      value={erdUrlDraft}
                      onChange={handleEndpointChange(setErdUrlDraft)}
                      onEnter={() => void handleSubmit()}
                    />
                    <TextInput
                      label="System Design service URL"
                      description="speckit-system-design for architecture projects. Blank uses the dev proxy (/v1/system-design)."
                      placeholder="Same origin (dev proxy)"
                      size="sm"
                      width="100%"
                      value={systemDesignUrlDraft}
                      onChange={handleEndpointChange(setSystemDesignUrlDraft)}
                      onEnter={() => void handleSubmit()}
                    />
                    <TextInput
                      label="IDE service URL"
                      description="speckit-ide for flat project Read-Only Online IDE. Blank uses the dev proxy (/v1/ide)."
                      placeholder="Same origin (dev proxy)"
                      size="sm"
                      width="100%"
                      value={ideUrlDraft}
                      onChange={handleEndpointChange(setIdeUrlDraft)}
                      onEnter={() => void handleSubmit()}
                    />
                  </VStack>
                </Collapsible>
              </VStack>
            </Card>

            <VStack align="center" width="100%">
              <Text type="supporting" color="secondary" justify="center">
                Saved across tabs in this browser until you sign out. Sign out when using a shared computer.
              </Text>
            </VStack>
          </VStack>
        </Center>
      </StackItem>
    </VStack>
  );
}
