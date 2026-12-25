import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type { CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";
import { useState } from "react";

export interface SdCatalogTableProps {
  model: CanonicalSystemDesignDocument;
  searchQuery: string;
  selectedElementId: string | null;
  onSelectElement: (id: string) => void;
}

export function SdCatalogTable({ model, searchQuery, selectedElementId, onSelectElement }: SdCatalogTableProps) {
  const [kindFilter, setKindFilter] = useState("all");
  const q = searchQuery.trim().toLowerCase();
  const bcName = new Map(model.boundedContexts.map((b) => [b.id, b.name]));

  const rows = model.elements.filter((el) => {
    if (kindFilter !== "all" && el.kind !== kindFilter) return false;
    if (!q) return true;
    return `${el.key} ${el.name} ${el.subtype} ${el.customStereotype ?? ""} ${el.technology} ${el.owner} ${el.responsibility}`.toLowerCase().includes(q);
  });

  return (
    <VStack gap={3} padding={4} width="100%" aria-label="Canonical architecture catalog table">
      <HStack justify="between" align="center" width="100%">
        <Heading level={3}>Canonical Architecture Catalog ({rows.length})</Heading>
        <Selector
          label="Filter kind"
          isLabelHidden
          size="sm"
          options={[
            { value: "all", label: "All Kinds" },
            { value: "actor", label: "Actors" },
            { value: "system", label: "Systems" },
            { value: "container", label: "Containers" },
            { value: "component", label: "Components" },
            { value: "external_system", label: "External Systems" },
          ]}
          value={kindFilter}
          onChange={(v) => {
            if (typeof v === "string") setKindFilter(v);
          }}
        />
      </HStack>

      <VStack gap={2} width="100%">
        {rows.map((el) => (
          <Card key={el.id} padding={3}>
            <HStack justify="between" align="center" gap={3} width="100%" wrap="wrap">
              <VStack gap={1}>
                <HStack gap={2} align="center">
                  <Text type="body" weight="semibold">
                    {el.name}
                  </Text>
                  <Token label={el.key} size="sm" color="default" />
                  <Token
                    label={el.customStereotype || (el.subtype !== "default" ? el.subtype : el.kind)}
                    size="sm"
                    color="blue"
                  />
                  <Token label={el.criticality} size="sm" color={el.criticality === "critical" ? "red" : "default"} />
                  {el.boundedContextId && bcName.has(el.boundedContextId) && (
                    <Token label={bcName.get(el.boundedContextId)!} size="sm" color="default" />
                  )}
                </HStack>
                <Text type="supporting" color="secondary">
                  {[el.technology, el.owner && `Owner: ${el.owner}`, el.responsibility].filter(Boolean).join(" · ") ||
                    "No metadata recorded yet"}
                </Text>
              </VStack>
              <Button
                label={selectedElementId === el.id ? "Inspecting" : "Inspect"}
                size="sm"
                variant={selectedElementId === el.id ? "primary" : "secondary"}
                onClick={() => onSelectElement(el.id)}
              />
            </HStack>
          </Card>
        ))}
        {rows.length === 0 && (
          <Text type="supporting" color="secondary">
            No elements match the current filter.
          </Text>
        )}
      </VStack>
    </VStack>
  );
}
