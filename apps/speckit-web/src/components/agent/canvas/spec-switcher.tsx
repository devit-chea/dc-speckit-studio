import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Selector, type SelectorOptionType } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ArrowRight, Plus } from "lucide-react";
import type { FeatureSummary } from "../../../utils/sdd-status";

export const NO_SPEC_VALUE = "__none__";

interface SpecSwitcherProps {
  features: FeatureSummary[];
  activeFeatureId: string | null;
  viewedFeature: FeatureSummary | null;
  isReadonly: boolean;
  onView: (featureId: string | null) => void;
  onMakeActive: (featureId: string) => void;
  onNewSpec: () => void;
}

function describeFeature(feature: FeatureSummary, activeFeatureId: string | null): string {
  const progress = feature.tasks ? `${feature.tasks.completed}/${feature.tasks.total} tasks` : `${feature.files.length} files`;
  return feature.id === activeFeatureId ? `Active · ${progress}` : progress;
}

export function buildSpecOptions(features: FeatureSummary[], activeFeatureId: string | null): SelectorOptionType[] {
  if (features.length === 0) return [];
  return [
    {
      value: NO_SPEC_VALUE,
      label: "None",
      description: "No feature spec selected yet",
    },
    { type: "divider" },
    ...features.map((f) => ({
      value: f.id,
      label: f.id,
      description: describeFeature(f, activeFeatureId),
    })),
  ];
}

/** Pick which spec the canvas shows; the active spec is the one agents work on. */
export function SpecSwitcher(props: SpecSwitcherProps) {
  const { viewedFeature, activeFeatureId } = props;
  const isViewingActive = viewedFeature !== null && viewedFeature.id === activeFeatureId;
  const options = buildSpecOptions(props.features, activeFeatureId);

  return (
    <VStack gap={3}>
      <HStack gap={2} align="end">
        <VStack gap={0} width="100%">
          <Selector
            label="Spec"
            hasSearch={props.features.length > 6}
            searchPlaceholder="Search specs"
            options={options}
            value={props.features.length ? (viewedFeature?.id ?? NO_SPEC_VALUE) : undefined}
            placeholder={props.features.length ? "None" : "No specs yet"}
            isDisabled={props.features.length === 0}
            onChange={(id) => {
              if (!id) return;
              props.onView(id === NO_SPEC_VALUE ? null : id);
            }}
          />
        </VStack>
        {!props.isReadonly && (
          <IconButton
            label="Start a new spec"
            tooltip="New spec (/speckit.specify)"
            variant="secondary"
            icon={<Icon icon={Plus} size="sm" />}
            onClick={props.onNewSpec}
          />
        )}
      </HStack>

      {viewedFeature?.tasks && (
        <ProgressBar
          label={`${viewedFeature.id} tasks`}
          isLabelHidden
          value={viewedFeature.tasks.completed}
          max={Math.max(1, viewedFeature.tasks.total)}
          hasValueLabel
          formatValueLabel={(v, m) => `${v}/${m} tasks`}
          variant={viewedFeature.tasks.remaining === 0 ? "success" : "accent"}
        />
      )}

      {!viewedFeature && activeFeatureId && (
        <Card variant="muted" padding={3}>
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              No spec selected. Agents still work on {activeFeatureId}.
            </Text>
            <Button
              label={`View ${activeFeatureId}`}
              size="sm"
              variant="secondary"
              onClick={() => props.onView(activeFeatureId)}
            />
          </VStack>
        </Card>
      )}

      {viewedFeature && !isViewingActive && (
        <Card variant="muted" padding={3}>
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              {activeFeatureId
                ? `Viewing only. Agents work on ${activeFeatureId}.`
                : "Viewing only. No active spec is set yet."}
            </Text>
            {!props.isReadonly && (
              <Button
                label="Make this the active spec"
                size="sm"
                variant="secondary"
                onClick={() => props.onMakeActive(viewedFeature.id)}
              />
            )}
          </VStack>
        </Card>
      )}
      {viewedFeature && isViewingActive && <Badge label="Active spec" variant="success" />}
    </VStack>
  );
}

interface NextStepCardProps {
  title: string;
  detail: string;
  command: string;
  isEnabled: boolean;
  onUseCommand: (command: string) => void;
}

/** The single most useful thing to do next for the viewed spec. */
export function NextStepCard({ title, detail, command, isEnabled, onUseCommand }: NextStepCardProps) {
  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <VStack gap={1}>
          <Text type="label" color="secondary">
            Next step
          </Text>
          <Text weight="semibold">{title}</Text>
          <Text type="supporting" color="secondary">
            {detail}
          </Text>
        </VStack>
        <Button
          label={`Use ${command}`}
          size="sm"
          variant="primary"
          icon={<Icon icon={ArrowRight} size="xsm" />}
          isDisabled={!isEnabled}
          onClick={() => onUseCommand(`${command} `)}
        />
      </VStack>
    </Card>
  );
}
