import { Badge } from "@astryxdesign/core/Badge";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { SddPhase } from "@speckit-studio/client/browser";
import { Check, Circle, CircleDot } from "lucide-react";
import { STAGES } from "../../../utils/stages";

interface PhaseTrackProps {
  isDone: (phase: SddPhase) => boolean;
  nextPhase: SddPhase;
  commandFor: (phase: SddPhase) => string;
  onUseCommand: (command: string) => void;
}

/** The nine Spec Kit phases as an ordered list: done, next, upcoming. A click inserts the phase's command. */
export function PhaseTrack({ isDone, nextPhase, commandFor, onUseCommand }: PhaseTrackProps) {
  const doneCount = STAGES.filter((s) => isDone(s.id)).length;
  return (
    <VStack gap={2}>
      <HStack justify="between" align="center">
        <Text type="label" color="secondary">
          Phases
        </Text>
        <Text type="supporting" color="secondary">
          {doneCount} of {STAGES.length} done
        </Text>
      </HStack>
      <List density="compact" edge="outset">
        {STAGES.map((stage) => {
          const done = isDone(stage.id);
          const isNext = !done && stage.id === nextPhase;
          return (
            <ListItem
              key={stage.id}
              itemKey={stage.id}
              label={stage.label}
              description={stage.tagline}
              isSelected={isNext}
              startContent={
                <Icon
                  icon={done ? Check : isNext ? CircleDot : Circle}
                  color={done ? "success" : isNext ? "accent" : "tertiary"}
                  size="sm"
                />
              }
              endContent={
                done ? (
                  <Badge variant="success" label="Done" />
                ) : isNext ? (
                  <Badge variant="info" label="Next" />
                ) : undefined
              }
              onClick={() => onUseCommand(`${commandFor(stage.id)} `)}
            />
          );
        })}
      </List>
    </VStack>
  );
}
