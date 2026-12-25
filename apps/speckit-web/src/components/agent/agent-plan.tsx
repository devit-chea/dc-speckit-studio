import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Text } from "@astryxdesign/core/Text";
import { CheckCircle2, Circle, CircleDot, ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { planProgress } from "../../acp/plan-progress";
import type { PlanEntry } from "../../acp/types";

/** Longer plans scroll inside the strip instead of pushing the composer off screen. */
const SCROLL_AFTER_ENTRIES = 8;
const SCROLL_HEIGHT_PX = 240;

const STATUS_LABEL: Record<PlanEntry["status"], string> = {
  pending: "To do",
  in_progress: "In progress",
  completed: "Done",
};

/**
 * The agent's current to-do list (ACP `plan` updates), pinned above the composer so it stays
 * visible whether or not the Spec Canvas is open. Collapsed it shows progress and the current step.
 */
export function AgentPlan({ plan }: { plan: PlanEntry[] }) {
  if (plan.length === 0) return null;
  const { doneCount, total, currentEntry } = planProgress(plan);
  const list = <PlanList plan={plan} />;
  return (
    <Card padding={2}>
      <Collapsible
        defaultIsOpen={false}
        chevronPosition="start"
        trigger={
          <HStack gap={1.5} align="center">
            <Icon icon={ListChecks} size="xsm" color="secondary" />
            <Text weight="medium">{`Plan · ${doneCount} of ${total} done`}</Text>
            {currentEntry && <Text color="secondary" maxLines={1}>{`· ${currentEntry.content}`}</Text>}
          </HStack>
        }
      >
        {plan.length > SCROLL_AFTER_ENTRIES ? (
          <ScrollableArea label="Agent plan" height={SCROLL_HEIGHT_PX}>
            {list}
          </ScrollableArea>
        ) : (
          list
        )}
      </Collapsible>
    </Card>
  );
}

function PlanList({ plan }: { plan: PlanEntry[] }): ReactNode {
  return (
    <List density="compact">
      {plan.map((entry, index) => (
        <ListItem
          key={`${index}:${entry.content}`}
          align="first-line"
          label={
            <Text color={entry.status === "completed" ? "secondary" : "primary"} hasStrikethrough={entry.status === "completed"}>
              {entry.content}
            </Text>
          }
          description={STATUS_LABEL[entry.status]}
          startContent={
            <Icon
              icon={entry.status === "completed" ? CheckCircle2 : entry.status === "in_progress" ? CircleDot : Circle}
              size="xsm"
              color={entry.status === "completed" ? "success" : entry.status === "in_progress" ? "accent" : "secondary"}
              label={STATUS_LABEL[entry.status]}
            />
          }
          endContent={entry.priority === "high" ? <Badge label="High priority" variant="warning" /> : undefined}
        />
      ))}
    </List>
  );
}
