import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { AnimatedLayout } from "@astryxdesign/core/hooks";
import { Check, ShieldAlert, ShieldCheck, ShieldOff, X } from "lucide-react";
import { memo, useMemo, useState } from "react";
import type { ResolvedPermissionStep } from "../../acp/conversation-blocks";
import {
  presentToolCall,
  type ToolCallDetailPreview,
  type ToolExecutionContext,
} from "../../acp/tool-call-presenter";
import type { TranscriptItem } from "../../acp/transcript";
import type { PermissionOption, ToolCallFields } from "../../acp/types";

const HEADER_ROW_STYLE = { width: "100%", minWidth: 0 } as const;
const HEADER_TITLE_STYLE = { flex: 1, minWidth: 0 } as const;
const MIN_WIDTH_ZERO_STYLE = { minWidth: 0, maxWidth: "100%" } as const;

/** Threshold above which a single-line command/target equal to the header may truncate and benefits from expansion. */
const COLLAPSED_HEADER_INLINE_MAX_CHARS = 64;

export interface PresentedPermission {
  /** Concise heading for the resolved card header (may be a command or descriptive title). */
  heading: string;
  /** Heading for the pending card header (avoids repeating a raw command verbatim above its body). */
  pendingHeading: string;
  /** Short tool verb chip (e.g. "bash", "edit") when distinct from the heading. */
  toolLabel: string | null;
  /** Semantic label for the target block ("Command" vs "Target"). */
  targetLabel: string;
  /** Full unwrapped command, workspace-relative file path, or URL when available. */
  target: string | null;
  /** Optional sandbox node tag. */
  node: string | null;
  /** Optional diff or structured JSON input preview (never post-execution stdout). */
  detail: ToolCallDetailPreview | null;
  /** Whether expanding a collapsed resolved card reveals extra information beyond its one-line header. */
  hasInspectableDetail: boolean;
}

export interface PermissionDecision {
  label: string;
  outcome: "allowed" | "rejected";
}

function extractDiffContent(content: ToolCallFields["content"]): ToolCallFields["content"] {
  if (!content?.length) return undefined;
  const diffs = content.filter((block) => block.type === "diff");
  return diffs.length > 0 ? diffs : undefined;
}

/**
 * Merges pre-execution permission request fields with identity/input/diff metadata from the
 * live transcript tool record while excluding post-execution output (`rawOutput` and stdout).
 */
function mergePermissionToolCall(
  requestCall: ToolCallFields,
  transcriptCall?: ToolCallFields,
): ToolCallFields {
  const diffContent = extractDiffContent(requestCall.content) ?? extractDiffContent(transcriptCall?.content);
  return {
    toolCallId: requestCall.toolCallId,
    name: requestCall.name ?? transcriptCall?.name,
    title: requestCall.title ?? transcriptCall?.title,
    kind: requestCall.kind ?? transcriptCall?.kind,
    locations: requestCall.locations?.length ? requestCall.locations : transcriptCall?.locations,
    rawInput: requestCall.rawInput ?? transcriptCall?.rawInput,
    _meta: requestCall._meta ?? transcriptCall?._meta,
    ...(diffContent ? { content: diffContent } : {}),
  };
}

function extractFullCommand(rawInput: Record<string, unknown> | null | undefined): string | null {
  if (!rawInput) return null;
  for (const key of ["command", "cmd", "script"]) {
    const value = rawInput[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

function extractStructuredInputPreview(
  rawInput: Record<string, unknown> | null | undefined,
  target: string | null,
): ToolCallDetailPreview | null {
  if (!rawInput) return null;
  const entries = Object.entries(rawInput).filter(([, value]) => value !== undefined && value !== null);
  if (entries.length === 0) return null;

  // Single command/path/url string is already rendered cleanly in the unwrapped target line.
  if (entries.length === 1) {
    const [key, value] = entries[0]!;
    if (
      typeof value === "string" &&
      (key === "command" || key === "cmd" || key === "script" || (target && value.trim() === target.trim()))
    ) {
      return null;
    }
  }

  try {
    return {
      code: JSON.stringify(Object.fromEntries(entries), null, 2),
      language: "json",
      isDiff: false,
      title: "Input",
      isTruncated: false,
    };
  } catch {
    return null;
  }
}

/** Normalizes a permission request's tool call (merged with pre-execution metadata) for display. */
export function summarizePermissionRequest(
  requestCall: ToolCallFields,
  options?: {
    transcriptCall?: ToolCallFields;
    executionContext?: ToolExecutionContext;
  },
): PresentedPermission {
  const merged = mergePermissionToolCall(requestCall, options?.transcriptCall);
  const presented = presentToolCall(merged, { isLive: false, context: options?.executionContext });
  const rawTitle = merged.title?.trim() || null;
  const canonicalName = presented.name.trim();
  const hasCanonicalName = canonicalName.length > 0 && canonicalName.toLowerCase() !== "tool";
  const isShell = canonicalName === "bash" || merged.kind === "execute";

  const fullCommand = extractFullCommand(merged.rawInput);
  const hasStructuredSource = Boolean(
    merged.locations?.length ||
      merged.content?.length ||
      (merged.rawInput && Object.keys(merged.rawInput).length > 0),
  );
  const candidateTarget = fullCommand ?? presented.target?.trim() ?? merged.locations?.[0]?.path?.trim() ?? null;
  const isTitleEcho =
    !hasStructuredSource &&
    Boolean(candidateTarget && rawTitle && rawTitle.toLowerCase().includes(candidateTarget.toLowerCase()));
  const target = isTitleEcho ? null : candidateTarget;

  const heading = rawTitle ?? (hasCanonicalName ? canonicalName : merged.kind?.trim() || "Run a tool");
  const isHeadingSameAsTarget = Boolean(target && heading.toLowerCase() === target.toLowerCase());
  const pendingHeading = isHeadingSameAsTarget
    ? isShell
      ? "Run command"
      : "Approve action"
    : heading;

  const toolLabel =
    hasCanonicalName &&
    canonicalName.toLowerCase() !== heading.toLowerCase() &&
    canonicalName.toLowerCase() !== pendingHeading.toLowerCase()
      ? canonicalName
      : null;

  const detail = presented.detail?.isDiff
    ? presented.detail
    : extractStructuredInputPreview(merged.rawInput, target);

  const node = presented.node ?? null;
  const isTargetTruncatedInHeader = Boolean(
    target && (target.includes("\n") || target.length > COLLAPSED_HEADER_INLINE_MAX_CHARS),
  );
  const hasInspectableDetail = Boolean(
    detail || node || (target && (!isHeadingSameAsTarget || isTargetTruncatedInHeader)),
  );

  return {
    heading,
    pendingHeading,
    toolLabel,
    targetLabel: isShell ? "Command" : "Target",
    target,
    node,
    detail,
    hasInspectableDetail,
  };
}

/** Resolves a permission decision into its display label and semantic outcome. */
export function resolvePermissionDecision(
  options: readonly PermissionOption[],
  resolution: { optionId: string | null },
): PermissionDecision {
  const chosen = resolution.optionId
    ? options.find((option) => option.optionId === resolution.optionId)
    : undefined;
  if (!chosen) {
    return { label: "Declined", outcome: "rejected" };
  }
  const isAllowed = chosen.kind === "allow_once" || chosen.kind === "allow_always";
  return {
    label: chosen.name,
    outcome: isAllowed ? "allowed" : "rejected",
  };
}

function PermissionDetailsBody({
  presented,
  fallbackDescription,
  showSectionLabel = false,
}: {
  presented: PresentedPermission;
  fallbackDescription?: string;
  showSectionLabel?: boolean;
}) {
  const hasStructuredMeta = Boolean(presented.target || presented.node || presented.detail);

  if (!hasStructuredMeta) {
    if (!fallbackDescription) return null;
    return (
      <Text type="supporting" color="secondary">
        {fallbackDescription}
      </Text>
    );
  }

  return (
    <VStack gap={2} style={MIN_WIDTH_ZERO_STYLE}>
      {(presented.target || presented.node) && (
        <VStack gap={0.5} style={MIN_WIDTH_ZERO_STYLE}>
          {(showSectionLabel || presented.node) && (
            <HStack gap={2} align="center" justify="between" style={HEADER_ROW_STYLE}>
              {showSectionLabel && (
                <Text size="xsm" color="secondary">
                  {presented.targetLabel}
                </Text>
              )}
              {presented.node && (
                <StackItem size="static">
                  <Badge label={presented.node} variant="neutral" />
                </StackItem>
              )}
            </HStack>
          )}
          {presented.target && <code className="sk-permission-target-code">{presented.target}</code>}
        </VStack>
      )}
      {presented.detail && (
        <VStack gap={0} className="sk-tool-call-detail">
          <CodeBlock
            code={presented.detail.code}
            language={presented.detail.language}
            isDiff={presented.detail.isDiff}
            title={presented.detail.title}
            maxHeight="32vh"
            size="sm"
            width="100%"
            hasCopyButton
          />
        </VStack>
      )}
    </VStack>
  );
}

export interface ResolvedPermissionProps {
  item: ResolvedPermissionStep;
  toolCallRecord?: ToolCallFields;
  executionContext?: ToolExecutionContext;
  animatedLayout?: AnimatedLayout;
  /** Uncontrolled initial expansion state when inspectable details exist (defaults to `false`). */
  defaultIsOpen?: boolean;
}

/** Structured card recording an approved or declined permission decision, matching `AnsweredQuestionCard`. */
export const ResolvedPermission = memo(function ResolvedPermission({
  item,
  toolCallRecord,
  executionContext,
  animatedLayout,
  defaultIsOpen = false,
}: ResolvedPermissionProps) {
  const [isOpen, setIsOpen] = useState(defaultIsOpen);
  const presented = useMemo(
    () => summarizePermissionRequest(item.toolCall, { transcriptCall: toolCallRecord, executionContext }),
    [item.toolCall, toolCallRecord, executionContext],
  );
  const decision = useMemo(
    () => resolvePermissionDecision(item.options, item.resolution),
    [item.options, item.resolution],
  );
  const isAllowed = decision.outcome === "allowed";

  const headerRow = (
    <HStack gap={2} align="center" justify="between" style={HEADER_ROW_STYLE}>
      <HStack gap={1.5} align="center" style={HEADER_TITLE_STYLE}>
        <Icon
          icon={isAllowed ? ShieldCheck : ShieldOff}
          size="xsm"
          color={isAllowed ? "success" : "secondary"}
        />
        {presented.toolLabel && (
          <StackItem size="static">
            <Badge label={presented.toolLabel} variant="neutral" />
          </StackItem>
        )}
        <Text size="sm" weight="medium" maxLines={1} hasTruncateTooltip>
          {presented.heading}
        </Text>
      </HStack>
      <StackItem size="static">
        <Badge label={decision.label} variant={isAllowed ? "success" : "neutral"} />
      </StackItem>
    </HStack>
  );

  return (
    <Card width="100%" padding={2} className="sk-resolved-permission-card">
      <VStack gap={0} className="sk-resolved-permission" data-resolved-permission={decision.outcome}>
        {presented.hasInspectableDetail ? (
          <Collapsible
            isOpen={isOpen}
            onOpenChange={setIsOpen}
            chevronPosition="start"
            animatedLayout={animatedLayout}
            trigger={headerRow}
          >
            {isOpen && (
              <VStack gap={2} paddingBlock={2} paddingInline={2} className="sk-resolved-permission-details">
                <PermissionDetailsBody presented={presented} showSectionLabel />
              </VStack>
            )}
          </Collapsible>
        ) : (
          <HStack align="center" className="sk-resolved-permission-static-header" style={HEADER_ROW_STYLE}>
            {headerRow}
          </HStack>
        )}
      </VStack>
    </Card>
  );
});

export interface PermissionCardProps {
  item: Extract<TranscriptItem, { kind: "permission" }>;
  toolCallRecord?: ToolCallFields;
  executionContext?: ToolExecutionContext;
  isReadonly: boolean;
  animatedLayout?: AnimatedLayout;
  onRespond: (requestId: string, optionId: string | null) => void;
}

/** An interactive approval prompt while pending, or a structured decision card once resolved. */
export const PermissionCard = memo(function PermissionCard({
  item,
  toolCallRecord,
  executionContext,
  isReadonly,
  animatedLayout,
  onRespond,
}: PermissionCardProps) {
  if (item.resolution) {
    return (
      <ResolvedPermission
        item={{ ...item, resolution: item.resolution }}
        toolCallRecord={toolCallRecord}
        executionContext={executionContext}
        animatedLayout={animatedLayout}
      />
    );
  }
  return (
    <PendingPermissionCard
      item={item}
      toolCallRecord={toolCallRecord}
      executionContext={executionContext}
      isReadonly={isReadonly}
      onRespond={onRespond}
    />
  );
});

function PendingPermissionCard({
  item,
  toolCallRecord,
  executionContext,
  isReadonly,
  onRespond,
}: Omit<PermissionCardProps, "animatedLayout">) {
  const [selectedOptionKey, setSelectedOptionKey] = useState<string | null>(null);
  const presented = useMemo(
    () => summarizePermissionRequest(item.toolCall, { transcriptCall: toolCallRecord, executionContext }),
    [item.toolCall, toolCallRecord, executionContext],
  );

  const allowOptions = item.options.filter((o) => o.kind === "allow_once" || o.kind === "allow_always");
  const rejectOptions = item.options.filter((o) => o.kind === "reject_once" || o.kind === "reject_always");
  const otherOptions = item.options.filter(
    (o) =>
      o.kind !== "allow_once" &&
      o.kind !== "allow_always" &&
      o.kind !== "reject_once" &&
      o.kind !== "reject_always",
  );
  const primaryActions = [...allowOptions, ...otherOptions];
  const isDisabled = isReadonly || selectedOptionKey !== null;

  const choose = (optionId: string | null) => {
    if (isDisabled) return;
    setSelectedOptionKey(optionId ?? "__decline__");
    onRespond(item.requestId, optionId);
  };

  return (
    <Card
      width="100%"
      padding={3}
      className="sk-permission-card"
      role="group"
      aria-label={`Permission request: ${presented.pendingHeading}`}
      data-permission-state="pending"
    >
      <VStack gap={2} style={MIN_WIDTH_ZERO_STYLE}>
        <HStack gap={2} align="center" justify="between" style={HEADER_ROW_STYLE}>
          <HStack gap={1.5} align="center" style={HEADER_TITLE_STYLE}>
            <Icon icon={ShieldAlert} size="sm" color="warning" />
            {presented.toolLabel && (
              <StackItem size="static">
                <Badge label={presented.toolLabel} variant="neutral" />
              </StackItem>
            )}
            <Text size="sm" weight="semibold" maxLines={1} hasTruncateTooltip>
              {presented.pendingHeading}
            </Text>
          </HStack>
          <StackItem size="static">
            <Badge label="Approval required" variant="warning" />
          </StackItem>
        </HStack>

        <PermissionDetailsBody
          presented={presented}
          fallbackDescription="The agent is asking for approval before running this action."
        />

        <HStack
          gap={2}
          align="center"
          justify={primaryActions.length > 0 ? "between" : "start"}
          wrap="wrap"
          paddingBlockStart={2}
          className="sk-permission-actions"
        >
          {primaryActions.length > 0 && (
            <HStack gap={2} align="center" wrap="wrap">
              {primaryActions.map((option) => (
                <Button
                  key={option.optionId}
                  label={option.name}
                  size="sm"
                  variant={option.kind === "allow_once" ? "primary" : "secondary"}
                  icon={option.kind === "allow_once" ? <Icon icon={Check} size="xsm" /> : undefined}
                  isLoading={selectedOptionKey === option.optionId}
                  isDisabled={isDisabled}
                  onClick={() => choose(option.optionId)}
                />
              ))}
            </HStack>
          )}
          <HStack gap={1.5} align="center" wrap="wrap">
            {rejectOptions.length > 0 ? (
              rejectOptions.map((option) => (
                <Button
                  key={option.optionId}
                  label={option.name}
                  size="sm"
                  variant="ghost"
                  icon={option.kind === "reject_once" ? <Icon icon={X} size="xsm" /> : undefined}
                  isLoading={selectedOptionKey === option.optionId}
                  isDisabled={isDisabled}
                  onClick={() => choose(option.optionId)}
                />
              ))
            ) : (
              <Button
                label="Decline"
                size="sm"
                variant="ghost"
                icon={<Icon icon={X} size="xsm" />}
                isLoading={selectedOptionKey === "__decline__"}
                isDisabled={isDisabled}
                onClick={() => choose(null)}
              />
            )}
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}
