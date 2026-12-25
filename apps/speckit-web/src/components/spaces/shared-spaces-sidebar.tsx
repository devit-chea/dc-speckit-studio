import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Outline, type OutlineItem } from "@astryxdesign/core/Outline";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { SharedFeatureTaskItem } from "@speckit-studio/client/browser";
import { CheckCircle2, Circle, ListChecks, ListTree } from "lucide-react";

export type SharedSidebarView = "outline" | "tasks";

interface SharedSpacesSidebarProps {
  view: SharedSidebarView;
  onViewChange: (view: SharedSidebarView) => void;
  outlineItems: OutlineItem[];
  isMarkdown: boolean;
  tasks: SharedFeatureTaskItem[];
  hasTasksFile: boolean;
  onOpenTasks: () => void;
}

export function SharedSpacesSidebar(props: SharedSpacesSidebarProps) {
  const doneCount = props.tasks.filter((t) => t.done).length;
  const isComplete = props.tasks.length > 0 && doneCount === props.tasks.length;

  return (
    <VStack height="100%">
      <VStack paddingInline={3} paddingBlockStart={2}>
        <TabList
          value={props.view}
          onChange={(v) => props.onViewChange(v as SharedSidebarView)}
          size="sm"
          layout="fill"
          hasDivider
        >
          <Tab value="outline" label="Outline" icon={<Icon icon={ListTree} size="xsm" />} />
          <Tab
            value="tasks"
            label="Tasks"
            icon={<Icon icon={ListChecks} size="xsm" />}
            endContent={
              props.tasks.length > 0 ? <Badge label={`${doneCount}/${props.tasks.length}`} variant="neutral" /> : undefined
            }
          />
        </TabList>
      </VStack>
      <StackItem size="fill" isScrollable>
        <VStack padding={4} gap={4}>
          {props.view === "outline" ? (
            props.outlineItems.length === 0 ? (
              <Text color="secondary">
                {props.isMarkdown ? "No headings in this document." : "Outline is available for Markdown documents."}
              </Text>
            ) : (
              <Outline items={props.outlineItems} density="compact" hasScrollOnClick />
            )
          ) : props.tasks.length === 0 ? (
            <EmptyState
              isCompact
              headingLevel={3}
              icon={<Icon icon={ListChecks} size="md" color="secondary" />}
              title="No tasks yet"
              description="No checklist items found in tasks.md for this feature."
            />
          ) : (
            <VStack gap={3}>
              <HStack justify="between" align="center" gap={2}>
                <Text weight="semibold">{isComplete ? "All tasks done" : `${props.tasks.length - doneCount} open`}</Text>
                {props.hasTasksFile && (
                  <Button label="Open tasks.md" size="sm" variant="ghost" onClick={props.onOpenTasks} />
                )}
              </HStack>
              <ProgressBar
                label="Task completion"
                isLabelHidden
                value={doneCount}
                max={Math.max(1, props.tasks.length)}
                hasValueLabel
                formatValueLabel={(v, m) => `${v}/${m}`}
                variant={isComplete ? "success" : "accent"}
              />
              <List density="compact">
                {props.tasks.map((t) => (
                  <ListItem
                    key={t.line}
                    align="first-line"
                    label={
                      <Text color={t.done ? "secondary" : "primary"} hasStrikethrough={t.done}>
                        {t.id ? `${t.id} ${t.text}` : t.text}
                      </Text>
                    }
                    startContent={
                      <Icon
                        icon={t.done ? CheckCircle2 : Circle}
                        size="xsm"
                        color={t.done ? "success" : "secondary"}
                        label={t.done ? "Done" : "Open"}
                      />
                    }
                  />
                ))}
              </List>
            </VStack>
          )}
        </VStack>
      </StackItem>
    </VStack>
  );
}
