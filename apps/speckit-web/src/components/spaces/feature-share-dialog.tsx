import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient, FeatureShareInfo, ShareStatus } from "@speckit-studio/client/browser";
import { Check, Copy, Link2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatError } from "../../api";
import { buildShareUrl } from "../../routes";

const DIALOG_WIDTH = 580;
const EXPIRY_OPTIONS = [
  { value: "never", label: "Never expires" },
  { value: "24", label: "24 hours" },
  { value: "168", label: "7 days" },
  { value: "720", label: "30 days" },
];

const STATUS_BADGE: Record<ShareStatus, { label: string; variant: "success" | "warning" | "neutral" }> = {
  active: { label: "Active", variant: "success" },
  expired: { label: "Expired", variant: "warning" },
  revoked: { label: "Revoked", variant: "neutral" },
};

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export interface FeatureShareDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserSpecKitRestClient;
  projectId: string;
  featureId: string;
  isReadonly: boolean;
  /** Optional initial state overrides for deterministic UI testing. */
  initialShares?: FeatureShareInfo[];
  initialCreatedShare?: FeatureShareInfo | null;
  initialConfirmRevokeId?: string | null;
  origin?: string;
  pathname?: string;
}

export function FeatureShareDialog(props: FeatureShareDialogProps) {
  const { isOpen, onOpenChange, client, projectId, featureId, isReadonly } = props;
  const [label, setLabel] = useState("");
  const [expiryOption, setExpiryOption] = useState("never");
  const [shares, setShares] = useState<FeatureShareInfo[]>(props.initialShares ?? []);
  const [createdShare, setCreatedShare] = useState<FeatureShareInfo | null>(props.initialCreatedShare ?? null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(props.initialConfirmRevokeId ?? null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shareUrlFor = useCallback(
    (token: string) =>
      buildShareUrl(token, undefined, {
        origin: props.origin ?? (typeof window !== "undefined" ? window.location.origin : ""),
        pathname: props.pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/"),
      }),
    [props.origin, props.pathname],
  );

  const loadShares = useCallback(async () => {
    if (!featureId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await client.listFeatureShares(projectId, featureId);
      setShares(res.shares);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsLoading(false);
    }
  }, [client, projectId, featureId]);

  useEffect(() => {
    if (!isOpen || props.initialShares !== undefined) return;
    setCreatedShare(null);
    setConfirmRevokeId(null);
    setLabel("");
    setExpiryOption("never");
    void loadShares();
  }, [isOpen, props.initialShares, loadShares]);

  const copyLink = async (id: string, token: string) => {
    const url = shareUrlFor(token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      setError("Could not copy link automatically. Select and copy the URL manually.");
    }
  };

  const handleCreate = async () => {
    if (isReadonly || !featureId) return;
    setIsCreating(true);
    setError(null);
    try {
      const trimmed = label.trim();
      const expiresInHours = expiryOption === "never" ? null : Number(expiryOption);
      const res = await client.createFeatureShare(projectId, featureId, {
        ...(trimmed ? { label: trimmed } : {}),
        expiresInHours,
      });
      setCreatedShare(res.share);
      setLabel("");
      setShares((prev) => [res.share, ...prev]);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    if (isReadonly) return;
    setRevokingId(shareId);
    setError(null);
    try {
      const res = await client.revokeFeatureShare(projectId, featureId, shareId, { confirm: true });
      setShares((prev) => prev.map((s) => (s.id === shareId ? res.share : s)));
      if (createdShare?.id === shareId) setCreatedShare(null);
      setConfirmRevokeId(null);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={DIALOG_WIDTH} padding={5}>
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="Share feature"
            subtitle={`${projectId} / ${featureId} · Live read-only link`}
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Share action failed" description={error} />}

              {isReadonly ? (
                <Banner
                  status="info"
                  title="Read-only server mode"
                  description="Creating or revoking share links is disabled while the server runs in read-only mode."
                />
              ) : (
                <VStack gap={3}>
                  <Text type="label" weight="semibold">
                    Create a new read-only share link
                  </Text>
                  <Text type="supporting" color="secondary">
                    Anyone with the generated link can read files inside this feature without signing in.
                  </Text>
                  <HStack gap={3} align="end">
                    <TextInput
                      label="Label (optional)"
                      value={label}
                      onChange={(v) => setLabel(v.slice(0, 100))}
                      placeholder="e.g. PM design review"
                    />
                    <Selector
                      label="Expires"
                      options={EXPIRY_OPTIONS}
                      value={expiryOption}
                      onChange={(v) => setExpiryOption(v ?? "never")}
                    />
                  </HStack>
                  <HStack justify="end">
                    <Button
                      label="Create share link"
                      variant="primary"
                      size="sm"
                      icon={<Icon icon={Link2} size="xsm" />}
                      isLoading={isCreating}
                      isDisabled={isReadonly || !featureId}
                      onClick={() => void handleCreate()}
                    />
                  </HStack>
                </VStack>
              )}

              {createdShare?.token && (
                <>
                  <Divider />
                  <VStack gap={2}>
                    <Text type="label" weight="semibold">
                      Share link ready
                    </Text>
                    <HStack gap={2} align="center" justify="between">
                      <Code>{shareUrlFor(createdShare.token)}</Code>
                      <Button
                        label={copiedId === createdShare.id ? "Copied" : "Copy link"}
                        size="sm"
                        variant="secondary"
                        icon={<Icon icon={copiedId === createdShare.id ? Check : Copy} size="xsm" />}
                        onClick={() => void copyLink(createdShare.id, createdShare.token!)}
                      />
                    </HStack>
                  </VStack>
                </>
              )}

              <Divider />
              <VStack gap={3}>
                <Text type="label" weight="semibold">
                  Existing share links
                </Text>
                {isLoading ? (
                  <Text type="supporting" color="secondary">
                    Loading share links…
                  </Text>
                ) : shares.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    No share links created for this feature yet.
                  </Text>
                ) : (
                  <VStack gap={3}>
                    {shares.map((share) => {
                      const badge = STATUS_BADGE[share.status];
                      const isConfirming = !isReadonly && confirmRevokeId === share.id;
                      return (
                        <HStack key={share.id} justify="between" align="center" gap={3}>
                          <VStack gap={1}>
                            <HStack gap={2} align="center">
                              <Text weight="medium">{share.label ?? "Untitled share link"}</Text>
                              <Badge label={badge.label} variant={badge.variant} />
                            </HStack>
                            <Text type="supporting" color="secondary">
                              {`Created ${formatShortDate(share.createdAt)}`}
                              {share.revokedAt
                                ? ` · Revoked ${formatShortDate(share.revokedAt)}`
                                : share.expiresAt
                                  ? ` · Expires ${formatShortDate(share.expiresAt)}`
                                  : " · No expiration"}
                            </Text>
                          </VStack>
                          <HStack gap={1} align="center">
                            {share.status === "active" && share.token && (
                              <Button
                                label={copiedId === share.id ? "Copied" : "Copy link"}
                                size="sm"
                                variant="secondary"
                                icon={<Icon icon={copiedId === share.id ? Check : Copy} size="xsm" />}
                                onClick={() => void copyLink(share.id, share.token!)}
                              />
                            )}
                            {share.status === "active" && !isReadonly && (
                              isConfirming ? (
                                <>
                                  <Button
                                    label="Confirm revoke"
                                    size="sm"
                                    variant="destructive"
                                    isLoading={revokingId === share.id}
                                    onClick={() => void handleRevoke(share.id)}
                                  />
                                  <Button
                                    label="Cancel"
                                    size="sm"
                                    variant="ghost"
                                    isDisabled={revokingId === share.id}
                                    onClick={() => setConfirmRevokeId(null)}
                                  />
                                </>
                              ) : (
                                <Button
                                  label="Revoke"
                                  size="sm"
                                  variant="ghost"
                                  icon={<Icon icon={Trash2} size="xsm" />}
                                  onClick={() => setConfirmRevokeId(share.id)}
                                />
                              )
                            )}
                          </HStack>
                        </HStack>
                      );
                    })}
                  </VStack>
                )}
              </VStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end">
              <Button label="Done" variant="ghost" onClick={() => onOpenChange(false)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
