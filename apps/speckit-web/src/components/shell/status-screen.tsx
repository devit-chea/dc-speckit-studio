import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { FolderPlus, PlugZap } from "lucide-react";

const STATUS_MAX_WIDTH = 480;

type StatusKind = "error" | "loading" | "no-project";

interface StatusScreenProps {
  kind: StatusKind;
  detail?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

/** Full-region placeholder for app states where no project page can render. */
export function StatusScreen({
  kind,
  detail,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: StatusScreenProps) {
  return (
    <Center height="100%" padding={6}>
      <Center maxWidth={STATUS_MAX_WIDTH} axis="horizontal">
        {renderState(kind, detail, onAction, secondaryActionLabel, onSecondaryAction)}
      </Center>
    </Center>
  );
}

function renderState(
  kind: StatusKind,
  detail?: string,
  onAction?: () => void,
  secondaryActionLabel?: string,
  onSecondaryAction?: () => void,
) {
  switch (kind) {
    case "loading":
      return <Spinner size="lg" label="Connecting to speckit-rest…" />;
    case "error": {
      const hasActions = Boolean(onAction || (secondaryActionLabel && onSecondaryAction));
      return (
        <EmptyState
          headingLevel={1}
          icon={<Icon icon={PlugZap} size="lg" />}
          title="Can't reach speckit-rest"
          description={`${detail ?? "Unknown error"}. Check the server is running on 127.0.0.1:8765 and the API key is valid.`}
          actions={
            hasActions && (
              <HStack gap={2} align="center" justify="center">
                {onAction && <Button label="Retry" variant="primary" onClick={onAction} />}
                {secondaryActionLabel && onSecondaryAction && (
                  <Button label={secondaryActionLabel} variant="secondary" onClick={onSecondaryAction} />
                )}
              </HStack>
            )
          }
        />
      );
    }
    case "no-project":
      return (
        <EmptyState
          headingLevel={1}
          icon={<Icon icon={FolderPlus} size="lg" />}
          title="No project selected"
          description="Use + next to Projects in the sidebar to add a folder that contains a .specify directory."
        />
      );
  }
}
