import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserSystemDesignClient,
  SdCanvasShareInfo,
  SdCanvasShareStatus,
} from "@speckit-studio/client/browser";
import { Check, Copy, Eye, EyeOff, Link2, Lock, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatError } from "../../api";
import { buildSdShareUrl } from "../../routes";

const DIALOG_WIDTH = 620;
const MIN_PASSWORD_LENGTH = 6;

const EXPIRY_OPTIONS = [
  { value: "never", label: "Never expires" },
  { value: "24", label: "24 hours" },
  { value: "168", label: "7 days" },
  { value: "720", label: "30 days" },
  { value: "custom", label: "Custom date & time" },
];

const STATUS_BADGE: Record<SdCanvasShareStatus, { label: string; variant: "success" | "warning" | "neutral" }> = {
  active: { label: "Active", variant: "success" },
  expired: { label: "Expired", variant: "warning" },
  revoked: { label: "Revoked", variant: "neutral" },
};

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function defaultCustomExpiryLocal(): string {
  const d = new Date(Date.now() + 72 * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface SdShareDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserSystemDesignClient;
  projectId: string;
  projectName: string;
  defaultViewId: string | null;
  defaultViewName?: string | null;
  isReadonly: boolean;
  /** Optional deterministic overrides for UI tests. */
  initialShares?: SdCanvasShareInfo[];
  initialCreatedShare?: SdCanvasShareInfo | null;
  initialConfirmRevokeId?: string | null;
  initialPasswordEnabled?: boolean;
  initialExpiryOption?: string;
  origin?: string;
  pathname?: string;
}

export function SdShareDialog(props: SdShareDialogProps) {
  const { isOpen, onOpenChange, client, projectId, projectName, defaultViewId, defaultViewName, isReadonly } = props;
  const [label, setLabel] = useState("");
  const [expiryOption, setExpiryOption] = useState(props.initialExpiryOption ?? "never");
  const [customExpiryLocal, setCustomExpiryLocal] = useState(defaultCustomExpiryLocal);
  const [isPasswordEnabled, setIsPasswordEnabled] = useState(Boolean(props.initialPasswordEnabled));
  const [password, setPassword] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const [shares, setShares] = useState<SdCanvasShareInfo[]>(props.initialShares ?? []);
  const [createdShare, setCreatedShare] = useState<SdCanvasShareInfo | null>(props.initialCreatedShare ?? null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(props.initialConfirmRevokeId ?? null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shareUrlFor = useCallback(
    (token: string) =>
      buildSdShareUrl(token, undefined, {
        origin: props.origin ?? (typeof window !== "undefined" ? window.location.origin : ""),
        pathname: props.pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/"),
      }),
    [props.origin, props.pathname],
  );

  const loadShares = useCallback(async () => {
    if (!projectId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await client.listSystemDesignShares(projectId);
      setShares(res.shares);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsLoading(false);
    }
  }, [client, projectId]);

  useEffect(() => {
    if (!isOpen || props.initialShares !== undefined) return;
    setCreatedShare(null);
    setConfirmRevokeId(null);
    setLabel("");
    setExpiryOption("never");
    setCustomExpiryLocal(defaultCustomExpiryLocal());
    setIsPasswordEnabled(false);
    setPassword("");
    setIsPasswordVisible(false);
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
    if (isReadonly || !projectId) return;
    setError(null);

    if (isPasswordEnabled) {
      if (password.trim().length === 0 || password.length < MIN_PASSWORD_LENGTH) {
        setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
        return;
      }
    }

    let expiresInHours: number | null = null;
    let expiresAt: string | null = null;
    if (expiryOption === "custom") {
      const parsed = Date.parse(customExpiryLocal);
      if (!Number.isFinite(parsed) || parsed <= Date.now()) {
        setError("Custom expiration date and time must be in the future.");
        return;
      }
      expiresAt = new Date(parsed).toISOString();
    } else if (expiryOption !== "never") {
      expiresInHours = Number(expiryOption);
    }

    setIsCreating(true);
    try {
      const trimmedLabel = label.trim();
      const res = await client.createSystemDesignShare(projectId, {
        ...(trimmedLabel ? { label: trimmedLabel } : {}),
        ...(defaultViewId ? { defaultViewId } : {}),
        ...(expiresInHours !== null ? { expiresInHours } : {}),
        ...(expiresAt !== null ? { expiresAt } : {}),
        ...(isPasswordEnabled ? { password } : {}),
      });
      setCreatedShare(res.share);
      setLabel("");
      setPassword("");
      setIsPasswordVisible(false);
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
      const res = await client.revokeSystemDesignShare(projectId, shareId, { confirm: true });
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
            title="Share System Design canvas"
            subtitle={
              defaultViewName
                ? `${projectName} · Opens on "${defaultViewName}" · Interactive read-only view`
                : `${projectName} · Interactive read-only canvas link`
            }
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {isReadonly && (
                <Banner
                  status="warning"
                  title="Workspace is in read-only mode"
                  description="Creating or revoking share links is disabled while the server is running in read-only mode. Existing active links continue to work."
                />
              )}

              {error && <Banner status="error" title="Share link error" description={error} />}

              <VStack gap={3}>
                <Text type="supporting" color="secondary">
                  Recipients can explore this canvas in view-mode (change arrangement, switch views, adjust display
                  options, and present scenarios) without modifying your project.
                </Text>

                <HStack gap={2} align="end">
                  <VStack gap={1} style={{ flex: 1 }}>
                    <TextInput
                      label="Label (optional)"
                      placeholder="e.g. Architecture review with stakeholders"
                      value={label}
                      isDisabled={isReadonly || isCreating}
                      onChange={setLabel}
                    />
                  </VStack>
                  <VStack gap={1} style={{ width: 200 }}>
                    <Selector
                      label="Expiration"
                      options={EXPIRY_OPTIONS}
                      value={expiryOption}
                      isDisabled={isReadonly || isCreating}
                      onChange={(v) => {
                        if (typeof v === "string") setExpiryOption(v);
                      }}
                    />
                  </VStack>
                </HStack>

                {expiryOption === "custom" && (
                  <VStack gap={1}>
                    <label
                      htmlFor="sd-share-custom-expiry"
                      style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-secondary)" }}
                    >
                      Custom expiration date and time
                    </label>
                    <input
                      id="sd-share-custom-expiry"
                      type="datetime-local"
                      value={customExpiryLocal}
                      disabled={isReadonly || isCreating}
                      onChange={(e) => setCustomExpiryLocal(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "var(--spacing-2)",
                        borderRadius: "var(--border-radius-md)",
                        border: "1px solid var(--color-border)",
                        background: "var(--color-background-card)",
                        color: "var(--color-text-primary)",
                        fontSize: "var(--font-size-sm)",
                      }}
                    />
                  </VStack>
                )}

                <VStack gap={2}>
                  <Switch
                    label="Require password to open link"
                    size="sm"
                    labelPosition="end"
                    value={isPasswordEnabled}
                    isDisabled={isReadonly || isCreating}
                    onChange={(next) => {
                      setIsPasswordEnabled(next);
                      if (!next) setPassword("");
                    }}
                  />

                  {isPasswordEnabled && (
                    <HStack gap={1.5} align="end">
                      <VStack gap={1} style={{ flex: 1 }}>
                        <TextInput
                          label="Share password"
                          type={isPasswordVisible ? "text" : "password"}
                          placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                          value={password}
                          isDisabled={isReadonly || isCreating}
                          onChange={setPassword}
                        />
                      </VStack>
                      <IconButton
                        label={isPasswordVisible ? "Hide password" : "Show password"}
                        tooltip={isPasswordVisible ? "Hide password" : "Show password"}
                        variant="ghost"
                        size="sm"
                        icon={<Icon icon={isPasswordVisible ? EyeOff : Eye} size="sm" />}
                        onClick={() => setIsPasswordVisible((v) => !v)}
                      />
                    </HStack>
                  )}
                </VStack>

                <HStack justify="end">
                  <Button
                    label={isCreating ? "Creating link…" : "Create share link"}
                    variant="primary"
                    icon={<Icon icon={Link2} size="sm" />}
                    isDisabled={isReadonly || isCreating}
                    onClick={() => void handleCreate()}
                  />
                </HStack>
              </VStack>

              {createdShare && createdShare.token && (
                <Banner
                  status="success"
                  title={
                    createdShare.isPasswordProtected
                      ? "Password-protected share link created"
                      : "Share link created"
                  }
                  description={
                    <VStack gap={2}>
                      <Text type="supporting" color="secondary">
                        {createdShare.isPasswordProtected
                          ? "Share this URL and communicate the password separately. The password is never stored in plaintext or shown again."
                          : "Anyone with this link can explore the canvas in read-only view-mode."}
                      </Text>
                      <HStack gap={2} align="center">
                        <Code style={{ flex: 1, overflowWrap: "anywhere" }}>
                          {shareUrlFor(createdShare.token)}
                        </Code>
                        <Button
                          label={copiedId === createdShare.id ? "Copied" : "Copy link"}
                          size="sm"
                          variant="secondary"
                          icon={<Icon icon={copiedId === createdShare.id ? Check : Copy} size="sm" />}
                          onClick={() => void copyLink(createdShare.id, createdShare.token!)}
                        />
                      </HStack>
                    </VStack>
                  }
                />
              )}

              <Divider />

              <VStack gap={2}>
                <HStack justify="between" align="center">
                  <Text type="label" weight="semibold">
                    Canvas share links ({shares.length})
                  </Text>
                  {isLoading && (
                    <Text type="supporting" size="xsm" color="secondary">
                      Loading…
                    </Text>
                  )}
                </HStack>

                {shares.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    No canvas share links created for this project yet.
                  </Text>
                ) : (
                  <VStack gap={2}>
                    {shares.map((share) => {
                      const badge = STATUS_BADGE[share.status];
                      const isConfirming = confirmRevokeId === share.id;
                      const isRevoking = revokingId === share.id;
                      return (
                        <VStack
                          key={share.id}
                          gap={1.5}
                          style={{
                            padding: "var(--spacing-3)",
                            borderRadius: "var(--border-radius-md)",
                            border: "1px solid var(--color-border)",
                            background: "var(--color-background-card)",
                          }}
                        >
                          <HStack justify="between" align="center" gap={2}>
                            <HStack gap={1.5} align="center" style={{ minWidth: 0, flexWrap: "wrap" }}>
                              <Text type="body" weight="semibold" maxLines={1}>
                                {share.label || share.id}
                              </Text>
                              <Badge label={badge.label} variant={badge.variant} />
                              {share.isPasswordProtected && (
                                <Badge
                                  label="Password protected"
                                  variant="neutral"
                                  icon={<Icon icon={Lock} size="xsm" />}
                                />
                              )}
                            </HStack>
                            <HStack gap={1} align="center">
                              {share.status === "active" && share.token && (
                                <Button
                                  label={copiedId === share.id ? "Copied" : "Copy"}
                                  size="sm"
                                  variant="ghost"
                                  icon={<Icon icon={copiedId === share.id ? Check : Copy} size="sm" />}
                                  onClick={() => void copyLink(share.id, share.token!)}
                                />
                              )}
                              {share.status === "active" && !isReadonly && !isConfirming && (
                                <Button
                                  label="Revoke"
                                  size="sm"
                                  variant="ghost"
                                  icon={<Icon icon={Trash2} size="sm" />}
                                  onClick={() => setConfirmRevokeId(share.id)}
                                />
                              )}
                            </HStack>
                          </HStack>

                          <Text type="supporting" size="xsm" color="secondary">
                            {[
                              share.defaultViewName ? `Default view: ${share.defaultViewName}` : null,
                              `Created ${formatShortDate(share.createdAt)}`,
                              share.expiresAt ? `Expires ${formatShortDate(share.expiresAt)}` : "Never expires",
                              share.revokedAt ? `Revoked ${formatShortDate(share.revokedAt)}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </Text>

                          {isConfirming && (
                            <HStack justify="between" align="center" gap={2}>
                              <Text type="supporting" size="xsm" color="secondary">
                                Revoking immediately disconnects active viewers and invalidates this link.
                              </Text>
                              <HStack gap={1}>
                                <Button
                                  label="Cancel"
                                  size="sm"
                                  variant="ghost"
                                  isDisabled={isRevoking}
                                  onClick={() => setConfirmRevokeId(null)}
                                />
                                <Button
                                  label={isRevoking ? "Revoking…" : "Confirm revoke"}
                                  size="sm"
                                  variant="destructive"
                                  isDisabled={isRevoking}
                                  onClick={() => void handleRevoke(share.id)}
                                />
                              </HStack>
                            </HStack>
                          )}
                        </VStack>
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
              <Button label="Done" variant="secondary" onClick={() => onOpenChange(false)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
