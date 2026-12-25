import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useEffect, useState } from "react";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { SandboxPruneResult } from "../../sandbox/types";

interface PruneSandboxDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: SandboxServiceClient;
  onPruned: () => void;
}

export function PruneSandboxDialog({ isOpen, onOpenChange, client, onPruned }: PruneSandboxDialogProps) {
  const [until, setUntil] = useState("");
  const [result, setResult] = useState<SandboxPruneResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setUntil("");
    setResult(null);
    setError(null);
  }, [isOpen]);

  const runPrune = async (dryRun: boolean) => {
    setError(null);
    setIsRunning(true);
    try {
      const res = await client.pruneSandboxes({
        dryRun,
        ...(until.trim() ? { until: until.trim() } : {}),
      });
      setResult(res);
      if (!dryRun) {
        onPruned();
      }
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={520} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="Prune stopped sandboxes"
            subtitle="Reclaim disk space by removing stopped Docker sandboxes. Preview with Dry run first."
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Prune failed" description={error} />}

              <TextInput
                label="Older than (optional)"
                value={until}
                onChange={setUntil}
                placeholder="24h, 7d, or RFC3339 timestamp"
                description="Only prune stopped sandboxes created before this duration or timestamp."
                isOptional
                isDisabled={isRunning}
              />

              {result && (
                <VStack gap={2}>
                  <Banner
                    status={result.dryRun ? "info" : "success"}
                    title={
                      result.dryRun
                        ? `Dry run: ${result.removed.length} sandbox${result.removed.length === 1 ? "" : "es"} would be removed`
                        : `Removed ${result.removed.length} sandbox${result.removed.length === 1 ? "" : "es"}`
                    }
                    description={result.removed.length > 0 ? result.removed.join(", ") : "No stopped sandboxes matched."}
                  />
                  {result.rawOutput.trim() && (
                    <CodeBlock
                      code={result.rawOutput.trim()}
                      language="text"
                      size="sm"
                      width="100%"
                      maxHeight={180}
                      hasLanguageLabel={false}
                      isWrapped
                    />
                  )}
                </VStack>
              )}

              <Text type="supporting" color="secondary">
                Running sandboxes are never touched by prune. Requires an admin token.
              </Text>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Close" variant="ghost" isDisabled={isRunning} onClick={() => onOpenChange(false)} />
              <Button
                label={isRunning ? "Running…" : "Dry run"}
                variant="secondary"
                isDisabled={isRunning}
                onClick={() => void runPrune(true)}
              />
              <Button
                label={isRunning ? "Pruning…" : "Prune stopped"}
                variant="destructive"
                isDisabled={isRunning}
                onClick={() => void runPrune(false)}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
