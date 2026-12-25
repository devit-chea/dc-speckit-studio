import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { DateInput } from "@astryxdesign/core/DateInput";
import { DateTimeInput, type ISODateTimeString } from "@astryxdesign/core/DateTimeInput";
import type { InputStatus } from "@astryxdesign/core/Field";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Switch } from "@astryxdesign/core/Switch";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { QuestionFormValues } from "../../acp/question-form";
import type { QuestionField, QuestionValue } from "../../acp/types";

/** Text answers longer than this get a multi-line box. */
const SINGLE_LINE_MAX_CHARS = 200;

interface QuestionFieldsProps {
  fields: QuestionField[];
  values: QuestionFormValues;
  errors: Record<string, string>;
  isDisabled: boolean;
  onChange: (key: string, value: QuestionValue | undefined) => void;
  /** Enter in a single-line input submits the form. */
  onSubmit: () => void;
}

/** One labelled input per question field, each showing its own error (data-model.md §2). */
export function QuestionFields({ fields, values, errors, isDisabled, onChange, onSubmit }: QuestionFieldsProps) {
  return (
    <VStack gap={3}>
      {fields.map((field) => (
        <QuestionFieldInput
          key={field.key}
          field={field}
          value={values[field.key]}
          error={errors[field.key]}
          isDisabled={isDisabled}
          onChange={(value) => onChange(field.key, value)}
          onSubmit={onSubmit}
        />
      ))}
    </VStack>
  );
}

interface QuestionFieldInputProps {
  field: QuestionField;
  value: QuestionValue | undefined;
  error: string | undefined;
  isDisabled: boolean;
  onChange: (value: QuestionValue | undefined) => void;
  onSubmit: () => void;
}

function QuestionFieldInput({ field, value, error, isDisabled, onChange, onSubmit }: QuestionFieldInputProps) {
  const common = {
    label: field.title,
    description: field.description ?? undefined,
    isRequired: field.isRequired,
    isDisabled,
    status: error ? ({ type: "error", message: error } satisfies InputStatus) : undefined,
  };
  switch (field.kind) {
    case "single_choice":
      return (
        <RadioList {...common} value={typeof value === "string" ? value : ""} onChange={onChange}>
          {field.choices.map((choice) => (
            <RadioListItem key={choice.value} value={choice.value} label={choice.label} description={choice.description ?? undefined} />
          ))}
        </RadioList>
      );
    case "multi_choice":
      return (
        <CheckboxList {...common} value={Array.isArray(value) ? value : []} onChange={onChange}>
          {field.choices.map((choice) => (
            <CheckboxListItem key={choice.value} value={choice.value} label={choice.label} description={choice.description ?? undefined} />
          ))}
        </CheckboxList>
      );
    case "boolean":
      return <Switch {...common} value={value === true} onChange={(checked) => onChange(checked)} />;
    case "number":
    case "integer":
      return (
        <NumberInput
          {...common}
          hasClear
          value={typeof value === "number" ? value : undefined}
          min={field.minimum}
          max={field.maximum}
          isIntegerOnly={field.kind === "integer"}
          onChange={(next) => onChange(next ?? undefined)}
          onEnter={onSubmit}
        />
      );
    case "text":
      return <TextFieldInput field={field} value={value} common={common} onChange={onChange} onSubmit={onSubmit} />;
  }
}

interface TextFieldInputProps {
  field: QuestionField;
  value: QuestionValue | undefined;
  common: { label: string; description?: string; isRequired: boolean; isDisabled: boolean; status?: InputStatus };
  onChange: (value: string | undefined) => void;
  onSubmit: () => void;
}

function TextFieldInput({ field, value, common, onChange, onSubmit }: TextFieldInputProps) {
  const text = typeof value === "string" ? value : "";
  if (field.format === "date") {
    return <DateInput {...common} value={(text || undefined) as never} onChange={(next) => onChange(next ?? undefined)} />;
  }
  if (field.format === "date-time") {
    return (
      <DateTimeInput {...common} value={(text || undefined) as ISODateTimeString | undefined} onChange={(next) => onChange(next ?? undefined)} />
    );
  }
  if (field.format === null && (field.maxLength === null || field.maxLength > SINGLE_LINE_MAX_CHARS) && field.pattern === null) {
    return <TextArea {...common} value={text} rows={2} onChange={(next) => onChange(next)} />;
  }
  return (
    <TextInput
      {...common}
      type={field.format === "email" ? "email" : field.format === "uri" ? "url" : "text"}
      value={text}
      onChange={(next) => onChange(next)}
      onEnter={onSubmit}
    />
  );
}
