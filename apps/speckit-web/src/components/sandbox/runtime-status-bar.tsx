import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { RefreshCw } from "lucide-react";
import type { GlobalPolicyPreset, SandboxRuntimeStatus } from "../../sandbox/types";

interface RuntimeStatusBarProps {
  runtime: SandboxRuntimeStatus | null;
  isLoading: boolean;
  error: string | null;
  onRefresh: () => void;
}

function presetBadgeVariant(preset: GlobalPolicyPreset): "success" | "warning" | "info" | "neutral" {
  switch (preset) {
    case "balanced":
      return "success";
    case "deny-all":
      return "info";
    case "allow-all":
    case "uninitialized":
      return "warning";
    default:
      return "neutral";
  }
}

export function RuntimeStatusBar({ runtime, isLoading, error, onRefresh }: RuntimeStatusBarProps) {
  if (error && !runtime) {
    return (
      <Banner
        status="error"
        title="Sandbox service unavailable"
        description={`${error} — Start speckit-sandbox (pnpm dev:sandbox) or check the Sandbox service URL in Connection settings.`}
      />
    );
  }

  return (
    <VStack gap={3}>
      <Card padding={4}>
        <HStack justify="between" align="center" gap={4} wrap="wrap">
          <HStack gap={5} align="center" wrap="wrap">
            <HStack gap={2} align="center">
              <StatusDot
                variant={!runtime ? "neutral" : runtime.isInstalled ? "success" : "error"}
                label={!runtime ? "Checking runtime" : runtime.isInstalled ? "sbx installed" : "sbx not installed"}
              />
              <VStack gap={0.5}>
                <Text weight="semibold">Docker Sandbox CLI</Text>
                <Text type="supporting" color="secondary">
                  {runtime ? (runtime.isInstalled ? runtime.version ?? "Installed" : "Not installed") : "Checking…"}
                </Text>
              </VStack>
            </HStack>

            <HStack gap={2} align="center">
              <StatusDot
                variant={!runtime ? "neutral" : runtime.isSignedIn ? "success" : "warning"}
                label={!runtime ? "Checking sign-in" : runtime.isSignedIn ? "Signed in" : "Not signed in"}
              />
              <VStack gap={0.5}>
                <Text weight="semibold">Docker Account</Text>
                <Text type="supporting" color="secondary">
                  {runtime ? (runtime.isSignedIn ? "Signed in" : "Sign-in required") : "Checking…"}
                </Text>
              </VStack>
            </HStack>

            <VStack gap={0.5}>
              <Text weight="semibold">Global Policy Preset</Text>
              <HStack gap={2} align="center">
                <Badge
                  label={runtime ? runtime.globalPreset : "loading"}
                  variant={runtime ? presetBadgeVariant(runtime.globalPreset) : "neutral"}
                />
              </HStack>
            </VStack>
          </HStack>

          <Button
            label={isLoading ? "Checking…" : "Probe runtime"}
            size="sm"
            variant="secondary"
            icon={<Icon icon={RefreshCw} size="xsm" />}
            isDisabled={isLoading}
            onClick={onRefresh}
          />
        </HStack>
      </Card>

      {runtime && !runtime.isInstalled && (
        <Banner
          status="warning"
          title="sbx CLI not found"
          description={runtime.installHint || "Install Docker Sandboxes (sbx) to create and manage sandboxes."}
        />
      )}

      {runtime && runtime.isInstalled && !runtime.isSignedIn && (
        <Banner
          status="warning"
          title="Not signed in to Docker Sandboxes"
          description={
            <>
              Run <Code>sbx login</Code> in your terminal, then click Probe runtime.
            </>
          }
        />
      )}

      {runtime && runtime.isInstalled && runtime.globalPreset === "uninitialized" && (
        <Banner
          status="warning"
          title="Global network policy is uninitialized"
          description={
            <>
              Initialize a global preset (for example <Code>sbx policy init balanced</Code>) before starting sandboxes.
            </>
          }
        />
      )}
    </VStack>
  );
}
