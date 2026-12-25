import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { ChatSystemMessage } from "@astryxdesign/core/Chat";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { FieldStatus } from "@astryxdesign/core/FieldStatus";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { AnimatedLayout } from "@astryxdesign/core/hooks";
import { CheckCircle2, ExternalLink, MessageCircleQuestion } from "lucide-react";
import { Fragment, memo, useState, type ReactNode } from "react";
import type { ResolvedQuestionStep } from "../../acp/conversation-blocks";
import {
  answerEntries,
  initialValues,
  resolutionOutcomeLabel,
  resolvedQuestionHeading,
  validateAnswer,
  type QuestionAnswerEntry,
  type QuestionFormValues,
  type QuestionSubmitError,
} from "../../acp/question-form";
import type { TranscriptItem } from "../../acp/transcript";
import type { QuestionResponse } from "../../acp/types";
import { QuestionFields } from "./question-fields";

export type RespondToQuestion = (questionId: string, response: QuestionResponse) => Promise<QuestionSubmitError | null>;

const HEADER_ROW_STYLE = { width: "100%", minWidth: 0 } as const;
const HEADER_TITLE_STYLE = { flex: 1, minWidth: 0 } as const;

interface QuestionCardProps {
  item: Extract<TranscriptItem, { kind: "question" }>;
  isReadonly: boolean;
  animatedLayout?: AnimatedLayout;
  onRespond: RespondToQuestion;
}

export interface ResolvedQuestionProps {
  item: ResolvedQuestionStep;
  animatedLayout?: AnimatedLayout;
}

/** Read-only summary of a resolved agent question (answered card or compact status line). */
export const ResolvedQuestion = memo(function ResolvedQuestion({ item, animatedLayout }: ResolvedQuestionProps) {
  const { question, resolution } = item;
  if (question.mode === "url" && resolution.outcome === "accepted") {
    return (
      <ChatSystemMessage icon={<Icon icon={ExternalLink} size="xsm" />}>
        {`Opened ${question.urlHost ?? "the link"}. Waiting for the agent to confirm…`}
      </ChatSystemMessage>
    );
  }
  const entries = answerEntries(question, resolution);
  const heading = resolvedQuestionHeading(question, resolution);
  if (resolution.outcome === "accepted" && entries.length > 0) {
    return <AnsweredQuestionCard heading={heading} entries={entries} animatedLayout={animatedLayout} />;
  }
  const outcomeLabel = resolutionOutcomeLabel(question, resolution);
  return (
    <ChatSystemMessage icon={<Icon icon={MessageCircleQuestion} size="xsm" />}>
      {heading === outcomeLabel ? heading : `${heading} · ${outcomeLabel}`}
    </ChatSystemMessage>
  );
});

/** An agent question (ACP elicitation). The agent waits until it is answered, declined or cancelled. */
export const QuestionCard = memo(function QuestionCard({ item, isReadonly, animatedLayout, onRespond }: QuestionCardProps) {
  if (item.resolution) {
    return <ResolvedQuestion item={{ ...item, resolution: item.resolution }} animatedLayout={animatedLayout} />;
  }
  return <PendingQuestion item={item} isReadonly={isReadonly} onRespond={onRespond} />;
});

function AnsweredQuestionCard({
  heading,
  entries,
  animatedLayout,
}: {
  heading: string;
  entries: readonly QuestionAnswerEntry[];
  animatedLayout?: AnimatedLayout;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const normalizedHeading = heading.trim().replace(/[.:]+$/, "");

  return (
    <Card width="100%" padding={2} className="sk-resolved-question-card">
      <VStack gap={0} className="sk-resolved-question" data-resolved-question="answered">
        <Collapsible
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          chevronPosition="start"
          animatedLayout={animatedLayout}
          trigger={
            <HStack gap={2} align="center" justify="between" style={HEADER_ROW_STYLE}>
              <HStack gap={1.5} align="center" style={HEADER_TITLE_STYLE}>
                <Icon icon={CheckCircle2} size="xsm" color="success" />
                <Text size="sm" weight="medium" maxLines={1} hasTruncateTooltip>
                  {heading}
                </Text>
              </HStack>
              <Badge label="Answered" variant="success" />
            </HStack>
          }
        >
          {isOpen && (
            <VStack gap={0} className="sk-resolved-question-answers">
              {entries.map((entry, index) => {
                const showLabel =
                  entries.length > 1 || entry.label.trim().replace(/[.:]+$/, "") !== normalizedHeading;
                return (
                  <Fragment key={entry.key}>
                    {index > 0 && <Divider />}
                    <VStack gap={0.5} paddingBlock={2} paddingInline={2}>
                      {showLabel && (
                        <Text size="xsm" color="secondary">
                          {entry.label}
                        </Text>
                      )}
                      <Text size="sm" weight="medium">
                        {entry.value}
                      </Text>
                    </VStack>
                  </Fragment>
                );
              })}
            </VStack>
          )}
        </Collapsible>
      </VStack>
    </Card>
  );
}

function PendingQuestion({ item, isReadonly, onRespond }: QuestionCardProps) {
  const { question } = item;
  const [values, setValues] = useState<QuestionFormValues>(() => initialValues(question));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isDisabled = isReadonly || isSubmitting;

  const send = async (response: QuestionResponse) => {
    setIsSubmitting(true);
    setSubmitError(null);
    const failure = await onRespond(question.questionId, response);
    setIsSubmitting(false);
    if (!failure) return;
    setErrors(failure.fieldErrors);
    setSubmitError(failure.fieldErrors._unknown ?? (Object.keys(failure.fieldErrors).length > 0 ? null : failure.message));
  };

  const submitForm = () => {
    if (isDisabled) return;
    const check = validateAnswer(question, values);
    setErrors(check.fieldErrors);
    if (Object.keys(check.fieldErrors).length > 0) return;
    void send({ action: "accept", content: check.content });
  };

  const openLink = () => {
    if (!question.url || !question.isUrlSafe) return;
    window.open(question.url, "_blank", "noopener,noreferrer");
    void send({ action: "accept" });
  };

  const declineAndCancel = (
    <>
      <Button label="Decline" size="sm" variant="ghost" isDisabled={isDisabled} onClick={() => void send({ action: "decline" })} />
      <Button label="Cancel" size="sm" variant="ghost" isDisabled={isDisabled} onClick={() => void send({ action: "cancel" })} />
    </>
  );

  if (question.mode === "unsupported") {
    return (
      <QuestionBanner status="warning" title="The agent asked something Studio can't show" message={question.message} error={submitError}>
        <Text color="secondary">{question.unsupportedReason}</Text>
        <HStack gap={2}>{declineAndCancel}</HStack>
      </QuestionBanner>
    );
  }

  if (question.mode === "url") {
    const destination = question.isUrlSafe
      ? `Opens ${question.urlHost} in a new tab.`
      : `Unsafe link (not https)${question.urlHost ? `: ${question.urlHost}` : ""}. Studio won't open it.`;
    return (
      <QuestionBanner status={question.isUrlSafe ? "info" : "warning"} title="The agent asks you to visit a link" message={question.message} error={submitError}>
        <Text weight="medium">{destination}</Text>
        <HStack gap={2} wrap="wrap">
          <Button
            label="Open link"
            size="sm"
            variant="primary"
            icon={<Icon icon={ExternalLink} size="xsm" />}
            isDisabled={isDisabled || !question.isUrlSafe}
            onClick={openLink}
          />
          {declineAndCancel}
        </HStack>
      </QuestionBanner>
    );
  }

  return (
    <QuestionBanner status="info" title={question.title ?? "The agent has a question"} message={question.message} error={submitError}>
      {question.description && <Text color="secondary">{question.description}</Text>}
      <QuestionFields
        fields={question.fields}
        values={values}
        errors={errors}
        isDisabled={isDisabled}
        onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
        onSubmit={submitForm}
      />
      <HStack gap={2} wrap="wrap">
        <Button label="Submit" size="sm" variant="primary" isDisabled={isDisabled} onClick={submitForm} />
        {declineAndCancel}
      </HStack>
    </QuestionBanner>
  );
}

interface QuestionBannerProps {
  status: "info" | "warning";
  title: string;
  message: string;
  error: string | null;
  children: ReactNode;
}

function QuestionBanner({ status, title, message, error, children }: QuestionBannerProps) {
  return (
    <Banner status={status} icon={<Icon icon={MessageCircleQuestion} size="sm" />} title={title} description={message} collapsible={false}>
      <VStack gap={3}>
        {children}
        {error && <FieldStatus type="error" message={error} />}
      </VStack>
    </Banner>
  );
}
