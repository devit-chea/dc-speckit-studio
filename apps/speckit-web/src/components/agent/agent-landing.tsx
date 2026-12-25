import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import { Sparkles } from "lucide-react";
import { HarnessLogo } from "./harness-logo";

interface AgentLandingProps {
  /** Active project or group name, or null when no workspace is selected yet on `#/`. */
  projectName: string | null;
  nextStepTitle: string;
  suggestions: string[];
  agentId?: string;
  agentLabel: string;
  onSuggestion: (text: string) => void;
}

/** Zero state of a chat: the agent and its options live in the composer below; this offers a start. */
export function AgentLanding(props: AgentLandingProps) {
  const hasProject = Boolean(props.projectName);
  return (
    <VStack gap={6} padding={6}>
      <VStack gap={2}>
        <HStack gap={2} align="center">
          <HarnessLogo harness={props.agentId ?? props.agentLabel} size="lg" fallbackColor="accent" />
          <Heading level={2} type="display-3">
            {hasProject ? `What are we building in ${props.projectName}?` : "What are we building today?"}
          </Heading>
        </HStack>
        <Text color="secondary">
          {hasProject
            ? `${props.agentLabel} works inside this project with Spec Kit tools. Suggested next step: ${props.nextStepTitle}. Type / in the message box for Spec Kit commands.`
            : `${props.agentLabel} works inside your Spec Kit projects. Select a project in the composer below or from the sidebar to get started.`}
        </Text>
      </VStack>
      <VStack gap={2}>
        <Text weight="semibold">Start with</Text>
        <HStack gap={2} wrap="wrap">
          {props.suggestions.map((suggestion) => (
            <Token
              key={suggestion}
              label={suggestion}
              icon={<Icon icon={Sparkles} size="xsm" />}
              onClick={() => props.onSuggestion(suggestion)}
            />
          ))}
        </HStack>
      </VStack>
    </VStack>
  );
}
