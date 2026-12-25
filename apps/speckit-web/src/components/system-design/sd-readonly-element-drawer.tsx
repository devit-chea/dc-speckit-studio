import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSystemDesignDocument,
  CriticalityTier,
  SdDiagnostic,
} from "@speckit-studio/client/browser";
import { ArrowDownLeft, ArrowUpRight, X } from "lucide-react";

const CRITICALITY_VARIANT: Record<CriticalityTier, "error" | "warning" | "neutral"> = {
  critical: "error",
  high: "warning",
  medium: "neutral",
  low: "neutral",
};

export interface SdReadonlyElementDrawerProps {
  model: CanonicalSystemDesignDocument;
  selectedElementId: string | null;
  diagnostics: readonly SdDiagnostic[];
  onSelectElement: (elementId: string) => void;
  onClose: () => void;
}

export function SdReadonlyElementDrawer(props: SdReadonlyElementDrawerProps) {
  const { model, selectedElementId, diagnostics, onSelectElement, onClose } = props;
  const element = selectedElementId ? (model.elements.find((e) => e.id === selectedElementId) ?? null) : null;
  if (!element) return null;

  const boundedContext = element.boundedContextId
    ? model.boundedContexts.find((b) => b.id === element.boundedContextId)
    : null;
  const trustBoundary = element.trustBoundaryId
    ? model.trustBoundaries.find((t) => t.id === element.trustBoundaryId)
    : null;
  const parent = element.parentElementId
    ? model.elements.find((e) => e.id === element.parentElementId)
    : null;
  const outbound = model.relationships.filter((r) => r.sourceElementId === element.id);
  const inbound = model.relationships.filter((r) => r.targetElementId === element.id);
  const elDiagnostics = diagnostics.filter((d) => d.entityType === "element" && d.entityId === element.id);
  const elMap = new Map(model.elements.map((e) => [e.id, e]));

  return (
    <aside
      aria-label="Read-only element details"
      style={{
        width: 340,
        maxWidth: "100%",
        height: "100%",
        overflowY: "auto",
        borderLeft: "1px solid var(--color-border)",
        background: "var(--color-background-card)",
        flexShrink: 0,
      }}
    >
      <Section variant="transparent" padding={4}>
        <VStack gap={3}>
          <HStack justify="between" align="start" gap={2}>
            <VStack gap={1} style={{ minWidth: 0 }}>
              <Heading level={4}>
                {element.name}
              </Heading>
              <HStack gap={1} style={{ flexWrap: "wrap" }}>
                <Token label={element.kind} size="sm" color="blue" />
                <Token label={element.customStereotype || element.subtype} size="sm" color="purple" />
                <Badge
                  label={`Criticality: ${element.criticality}`}
                  variant={CRITICALITY_VARIANT[element.criticality]}
                />
              </HStack>
            </VStack>
            <IconButton
              label="Close element details"
              tooltip="Close"
              size="sm"
              variant="ghost"
              icon={<Icon icon={X} size="sm" />}
              onClick={onClose}
            />
          </HStack>

          {element.responsibility && (
            <VStack gap={1}>
              <Text type="label" color="secondary">
                Responsibility
              </Text>
              <Text type="body" size="sm">
                {element.responsibility}
              </Text>
            </VStack>
          )}

          <VStack gap={1.5}>
            {element.technology && (
              <HStack justify="between" gap={2}>
                <Text type="supporting" size="xsm" color="secondary">
                  Technology
                </Text>
                <Text type="body" size="sm" weight="medium">
                  {element.technology}
                </Text>
              </HStack>
            )}
            {element.owner && (
              <HStack justify="between" gap={2}>
                <Text type="supporting" size="xsm" color="secondary">
                  Owner
                </Text>
                <Text type="body" size="sm" weight="medium">
                  {element.owner}
                </Text>
              </HStack>
            )}
            {boundedContext && (
              <HStack justify="between" gap={2}>
                <Text type="supporting" size="xsm" color="secondary">
                  Bounded context
                </Text>
                <Text type="body" size="sm" weight="medium">
                  {boundedContext.name}
                </Text>
              </HStack>
            )}
            {trustBoundary && (
              <HStack justify="between" gap={2}>
                <Text type="supporting" size="xsm" color="secondary">
                  Trust boundary
                </Text>
                <Text type="body" size="sm" weight="medium">
                  {trustBoundary.name}
                </Text>
              </HStack>
            )}
            {parent && (
              <HStack justify="between" align="center" gap={2}>
                <Text type="supporting" size="xsm" color="secondary">
                  Parent
                </Text>
                <Button label={parent.name} size="sm" variant="ghost" onClick={() => onSelectElement(parent.id)} />
              </HStack>
            )}
          </VStack>

          {element.tags.length > 0 && (
            <VStack gap={1}>
              <Text type="label" color="secondary">
                Tags
              </Text>
              <HStack gap={1} style={{ flexWrap: "wrap" }}>
                {element.tags.map((tag) => (
                  <Token key={tag} label={tag} size="sm" />
                ))}
              </HStack>
            </VStack>
          )}

          {element.notes && (
            <VStack gap={1}>
              <Text type="label" color="secondary">
                Notes
              </Text>
              <Text type="supporting" size="sm" color="secondary">
                {element.notes}
              </Text>
            </VStack>
          )}

          {elDiagnostics.length > 0 && (
            <>
              <Divider />
              <VStack gap={1.5}>
                <Text type="label" color="secondary">
                  Diagnostics ({elDiagnostics.length})
                </Text>
                {elDiagnostics.map((d, idx) => (
                  <Text key={`${d.code}-${idx}`} type="supporting" size="xsm" color="secondary">
                    {`[${d.severity.toUpperCase()}] ${d.message}`}
                  </Text>
                ))}
              </VStack>
            </>
          )}

          {(outbound.length > 0 || inbound.length > 0) && (
            <>
              <Divider />
              <VStack gap={2}>
                {outbound.length > 0 && (
                  <VStack gap={1}>
                    <Text type="label" color="secondary">
                      Outbound ({outbound.length})
                    </Text>
                    {outbound.map((rel) => {
                      const target = elMap.get(rel.targetElementId);
                      return (
                        <HStack key={rel.id} justify="between" align="center" gap={1}>
                          <HStack gap={1} align="center" style={{ minWidth: 0 }}>
                            <Icon icon={ArrowUpRight} size="xsm" color="secondary" />
                            <Button
                              label={target?.name ?? rel.targetElementId}
                              size="sm"
                              variant="ghost"
                              onClick={() => onSelectElement(rel.targetElementId)}
                            />
                          </HStack>
                          <Text type="supporting" size="xsm" color="secondary" maxLines={1}>
                            {rel.protocol ? `${rel.label} · ${rel.protocol}` : rel.label}
                          </Text>
                        </HStack>
                      );
                    })}
                  </VStack>
                )}

                {inbound.length > 0 && (
                  <VStack gap={1}>
                    <Text type="label" color="secondary">
                      Inbound ({inbound.length})
                    </Text>
                    {inbound.map((rel) => {
                      const source = elMap.get(rel.sourceElementId);
                      return (
                        <HStack key={rel.id} justify="between" align="center" gap={1}>
                          <HStack gap={1} align="center" style={{ minWidth: 0 }}>
                            <Icon icon={ArrowDownLeft} size="xsm" color="secondary" />
                            <Button
                              label={source?.name ?? rel.sourceElementId}
                              size="sm"
                              variant="ghost"
                              onClick={() => onSelectElement(rel.sourceElementId)}
                            />
                          </HStack>
                          <Text type="supporting" size="xsm" color="secondary" maxLines={1}>
                            {rel.protocol ? `${rel.label} · ${rel.protocol}` : rel.label}
                          </Text>
                        </HStack>
                      );
                    })}
                  </VStack>
                )}
              </VStack>
            </>
          )}
        </VStack>
      </Section>
    </aside>
  );
}
