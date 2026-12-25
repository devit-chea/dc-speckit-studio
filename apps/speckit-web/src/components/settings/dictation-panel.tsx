import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Selector, type SelectorOptionData } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  DictationModelInfo,
  DictationModelsResponse,
} from "@speckit-studio/client/browser";
import { Mic, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import {
  errorCodeFromUnknown,
  errorNoticeForCode,
} from "../agent/dictation/dictation-view-model.js";
import {
  saveVoiceDictationEnabled,
  useVoiceDictationEnabled,
} from "../agent/dictation/dictation-settings.js";
import { SettingsCard, SettingsRow } from "./settings-primitives";

const MODEL_ROW_WIDTH = 280;

export interface DictationSettingsClient {
  getDictationModels(): Promise<DictationModelsResponse>;
  setDictationModel(model: string): Promise<DictationModelsResponse>;
}

export interface DictationSettingsNotice {
  kind: "info" | "error";
  text: string;
  guidance?: string;
}

export interface DictationSettingsView {
  status: "loading" | "ready" | "unavailable" | "error";
  catalog: DictationModelsResponse | null;
  error?: DictationSettingsNotice | null;
  savingModel?: string | null;
  notice?: DictationSettingsNotice | null;
}

export interface DictationSettingsContentProps {
  view: DictationSettingsView;
  onRefresh: () => void;
  onSelectModel: (model: string) => void;
  voiceDictationEnabled?: boolean;
  onVoiceDictationEnabledChange?: (enabled: boolean) => void;
}

function VoiceDictationEnabledRow({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <SettingsRow
      title="Voice dictation"
      icon={Mic}
      description="Show the microphone control in the agent chat composer and allow the dictation shortcut. Saved in this browser."
      control={
        <Switch
          label="Voice dictation"
          isLabelHidden
          value={enabled}
          onChange={onChange}
        />
      }
    />
  );
}

function modelDescription(model: DictationModelInfo): string {
  const parts: string[] = [model.id];
  if (model.size) parts.push(model.size);
  if (model.languages.length > 0) {
    parts.push(model.languages.includes("*") ? "all languages" : model.languages.join(", "));
  }
  if (!model.installed) parts.push("Not installed in Hex");
  return parts.join(" · ");
}

export function buildDictationModelOptions(
  catalog: DictationModelsResponse,
  savingModel: string | null | undefined = null,
) {
  return catalog.models.map((model) => ({
    value: model.id,
    label: model.name,
    description: modelDescription(model),
    disabled: !model.installed || savingModel != null || !catalog.canSelect,
  }));
}

function renderModelOption(option: SelectorOptionData) {
  return (
    <VStack gap={0.5} width={MODEL_ROW_WIDTH}>
      <Text maxLines={1}>{option.label ?? option.value}</Text>
      {option.description ? (
        <Text type="supporting" color="secondary" maxLines={2}>
          {option.description}
        </Text>
      ) : null}
    </VStack>
  );
}

/** Pure presentational content for the Voice dictation settings pane. */
export function DictationSettingsContent({
  view,
  onRefresh,
  onSelectModel,
  voiceDictationEnabled,
  onVoiceDictationEnabledChange,
}: DictationSettingsContentProps) {
  const toggleRow =
    onVoiceDictationEnabledChange && voiceDictationEnabled !== undefined ? (
      <VoiceDictationEnabledRow
        enabled={voiceDictationEnabled}
        onChange={onVoiceDictationEnabledChange}
      />
    ) : null;
  if (view.status === "loading") {
    return (
      <SettingsCard title="Voice dictation">
        {toggleRow}
        <SettingsRow
          title="Checking Hex voice dictation models"
          icon={Mic}
          description="Reading the running Hex desktop app's model catalog and current selection."
          control={<Spinner size="sm" label="Checking voice dictation models" />}
        />
      </SettingsCard>
    );
  }

  if (view.status !== "ready" || view.catalog === null || !view.catalog.available) {
    const notice = view.error;
    return (
      <VStack gap={4}>
        <SettingsCard title="Voice dictation">
          {toggleRow}
          <SettingsRow
            title="Voice dictation settings unavailable"
            icon={Mic}
            description={
              <Text
                type="supporting"
                color="secondary"
                role={view.status === "error" ? "alert" : "status"}
              >
                {notice?.text ?? "Voice dictation settings aren't available right now."}
              </Text>
            }
            detail={
              <VStack gap={2} paddingInline={4} paddingBlockEnd={4}>
                {notice?.guidance && (
                  <Text type="supporting" color="secondary">
                    {notice.guidance}
                  </Text>
                )}
                <HStack gap={2} align="center" wrap="wrap">
                  <Button
                    label={view.status === "error" ? "Try again" : "Check again"}
                    size="sm"
                    variant="secondary"
                    onClick={onRefresh}
                  />
                </HStack>
              </VStack>
            }
          />
        </SettingsCard>
      </VStack>
    );
  }

  const { catalog } = view;
  const selected = catalog.selected;
  const selectedModel = selected ? catalog.models.find((model) => model.id === selected.model) : undefined;
  const installedCount = catalog.models.filter((model) => model.installed).length;
  const options = buildDictationModelOptions(catalog, view.savingModel);
  const selectorDisabled = !catalog.canSelect || view.savingModel != null;
  const disabledMessage = catalog.busy
    ? "Finish the current dictation before switching models."
    : catalog.preparing
      ? "Hex is preparing a model; try again when it finishes."
      : "Model switching is unavailable right now.";
  const selectedName = selected?.name ?? selectedModel?.name ?? selected?.model ?? null;

  return (
    <VStack gap={4}>
      <SettingsCard title="Voice dictation">
        {toggleRow}
        <SettingsRow
          title="Current model"
          titleAccessory={catalog.preparing ? <BadgeLabel text="Preparing in Hex" /> : undefined}
          icon={Mic}
          description={
            selectedName
              ? `${selectedName} (${selected?.model ?? selectedModel?.id})`
              : "Hex hasn't reported a currently selected model."
          }
          detail={
            <VStack gap={1} paddingInline={4} paddingBlockEnd={4}>
              {selected?.language && (
                <Text type="supporting" color="secondary">
                  Language: {selected.language}
                </Text>
              )}
              <Text type="supporting" color="secondary">
                Studio asks Hex desktop to dictate with this model and language; Hex owns downloads, verification, and
                model loading.
              </Text>
            </VStack>
          }
        />
        <SettingsRow
          title="Dictation model"
          icon={Mic}
          description="Choose which local Hex model transcribes agent composer dictation. Only models already installed and verified in Hex can be selected."
          detail={
            <VStack gap={1.5} paddingInline={4} paddingBlockEnd={4}>
              <Selector
                label="Dictation model"
                isLabelHidden
                size="sm"
                options={options}
                renderOption={renderModelOption}
                value={selected?.model}
                placeholder={view.savingModel ? "Switching model…" : "Choose a dictation model"}
                isDisabled={selectorDisabled}
                disabledMessage={disabledMessage}
                onChange={(model) => {
                  if (model && model !== selected?.model) onSelectModel(model);
                }}
              />
              <Text type="supporting" color="secondary">
                {installedCount} of {catalog.models.length} Hex models installed. Models shown but disabled are not
                installed in Hex; install them in Hex's Models settings first.
              </Text>
            </VStack>
          }
        />
      </SettingsCard>

      {(catalog.busy || view.savingModel || view.notice) && (
        <VStack gap={1.5}>
          {catalog.busy && !view.savingModel && (
            <Text type="supporting" color="secondary" role="status">
              Finish the current dictation before switching models.
            </Text>
          )}
          {view.savingModel && (
            <HStack gap={1.5} align="center" role="status" aria-live="polite">
              <Spinner size="sm" label="Switching voice dictation model" />
              <Text type="supporting" color="secondary">
                Switching Hex dictation model to{" "}
                {catalog.models.find((model) => model.id === view.savingModel)?.name ?? view.savingModel}…
              </Text>
            </HStack>
          )}
          {view.notice && (
            <VStack gap={0.5}>
              <Text
                type="supporting"
                color="secondary"
                role={view.notice.kind === "error" ? "alert" : "status"}
                aria-live={view.notice.kind === "error" ? "assertive" : "polite"}
              >
                {view.notice.text}
              </Text>
              {view.notice.guidance && (
                <Text type="supporting" color="secondary">
                  {view.notice.guidance}
                </Text>
              )}
            </VStack>
          )}
        </VStack>
      )}

      <HStack gap={2} align="center" wrap="wrap">
        <Button
          label="Refresh models"
          size="sm"
          variant="secondary"
          icon={<Icon icon={RefreshCw} size="xsm" />}
          onClick={onRefresh}
        />
        <Text type="supporting" color="secondary">
          Model changes apply to new dictations; existing drafts and history are unchanged.
        </Text>
      </HStack>
    </VStack>
  );
}

function BadgeLabel({ text }: { text: string }) {
  return (
    <Text type="supporting" color="secondary">
      · {text}
    </Text>
  );
}

interface LoadState {
  status: "loading" | "ready" | "unavailable" | "error";
  catalog: DictationModelsResponse | null;
  error: DictationSettingsNotice | null;
}

function settingsErrorNotice(error: unknown): DictationSettingsNotice {
  const code = errorCodeFromUnknown(error);
  let message: string | undefined;
  let guidance: string | undefined;
  if (typeof error === "object" && error !== null) {
    const raw = error as {
      message?: unknown;
      body?: { error?: { details?: { guidance?: unknown } } };
    };
    if (typeof raw.message === "string") message = raw.message;
    const detailGuidance = raw.body?.error?.details?.guidance;
    if (typeof detailGuidance === "string") guidance = detailGuidance;
  }
  const notice = errorNoticeForCode(code, message, guidance);
  return { kind: "error", text: notice.text, guidance: notice.guidance };
}

export function DictationPanel({ client }: { client?: DictationSettingsClient | null }) {
  const voiceDictationEnabled = useVoiceDictationEnabled();
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<LoadState>(() =>
    client
      ? { status: "loading", catalog: null, error: null }
      : {
          status: "unavailable",
          catalog: null,
          error: {
            kind: "error",
            text: "Voice dictation settings need a Studio connection.",
            guidance: "Connect to a Studio server to inspect or choose the local Hex dictation model.",
          },
        },
  );
  const [savingModel, setSavingModel] = useState<string | null>(null);
  const [notice, setNotice] = useState<DictationSettingsNotice | null>(null);

  useEffect(() => {
    if (!client) {
      setState({
        status: "unavailable",
        catalog: null,
        error: {
          kind: "error",
          text: "Voice dictation settings need a Studio connection.",
          guidance: "Connect to a Studio server to inspect or choose the local Hex dictation model.",
        },
      });
      return;
    }
    let cancelled = false;
    setState({ status: "loading", catalog: null, error: null });
    client
      .getDictationModels()
      .then((catalog) => {
        if (cancelled) return;
        if (catalog.available) {
          setState({ status: "ready", catalog, error: null });
        } else {
          setState({
            status: "unavailable",
            catalog,
            error: {
              kind: "error",
              text: catalog.message ?? "Voice dictation settings aren't available right now.",
              ...(catalog.guidance ? { guidance: catalog.guidance } : {}),
            },
          });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({ status: "error", catalog: null, error: settingsErrorNotice(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [client, reloadToken]);

  const handleRefresh = () => {
    setNotice(null);
    setReloadToken((token) => token + 1);
  };

  const handleSelectModel = async (model: string) => {
    if (!client || savingModel !== null) return;
    setSavingModel(model);
    setNotice(null);
    try {
      const catalog = await client.setDictationModel(model);
      if (catalog.available) {
        setState({ status: "ready", catalog, error: null });
        const name = catalog.selected?.name ?? catalog.selected?.model ?? model;
        setNotice({ kind: "info", text: `Voice dictation model switched to ${name}.` });
      } else {
        setState({
          status: "unavailable",
          catalog,
          error: {
            kind: "error",
            text: catalog.message ?? "Voice dictation settings aren't available right now.",
            ...(catalog.guidance ? { guidance: catalog.guidance } : {}),
          },
        });
      }
    } catch (error) {
      setNotice(settingsErrorNotice(error));
    } finally {
      setSavingModel(null);
    }
  };

  const view: DictationSettingsView =
    state.status === "ready"
      ? { status: "ready", catalog: state.catalog, savingModel, notice }
      : { status: state.status, catalog: state.catalog, error: state.error, notice };

  return (
    <DictationSettingsContent
      view={view}
      onRefresh={handleRefresh}
      onSelectModel={(model) => void handleSelectModel(model)}
      voiceDictationEnabled={voiceDictationEnabled}
      onVoiceDictationEnabledChange={(enabled) => saveVoiceDictationEnabled(enabled)}
    />
  );
}
