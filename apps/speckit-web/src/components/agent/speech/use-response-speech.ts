import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useSpeechSettings } from "./speech-settings.js";
import { buildSpeechPlan, type SpeakableReplyPlan } from "./speech-text.js";
import {
  buildSpeechControlModel,
  noTransportSpeechAvailability,
  type PlaybackNotice,
  type SpeechControlModel,
  type SpeechPlaybackView,
  type SpeechSnapshot,
} from "./speech-view-model.js";
import { useSpeechController } from "./response-speech-provider.js";

const EMPTY_SNAPSHOT: SpeechSnapshot = {
  availability: noTransportSpeechAvailability(),
  active: null,
  notice: null,
};

const noopSubscribe = () => () => {};
const getEmptySnapshot = () => EMPTY_SNAPSHOT;

export interface ResponseSpeechInput {
  replyKey: string;
  rawReplyMarkdown: string;
  /** Optional character cap; defaults to the agent-reply cap in `speech-text.ts`. */
  maxChars?: number;
  /** Persist active playback across page reloads (used by Spaces documents). */
  persistSession?: boolean;
}

export interface ResponseSpeechActions {
  play: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  dismissNotice: () => void;
  checkAgain: () => void;
  showAvailabilityNotice: () => void;
}

export interface ResponseSpeechView {
  isEnabled: boolean;
  active: SpeechPlaybackView | null;
  plan: SpeakableReplyPlan;
  model: SpeechControlModel;
  notice: PlaybackNotice | null;
  actions: ResponseSpeechActions;
}

export function useResponseSpeech({
  replyKey,
  rawReplyMarkdown,
  maxChars,
  persistSession = false,
}: ResponseSpeechInput): ResponseSpeechView {
  const controller = useSpeechController();
  const snapshot = useSyncExternalStore(
    controller ? controller.subscribe : noopSubscribe,
    controller ? controller.getSnapshot : getEmptySnapshot,
    controller ? controller.getSnapshot : getEmptySnapshot,
  );
  const settings = useSpeechSettings();
  const plan = useMemo(
    () => buildSpeechPlan(rawReplyMarkdown, maxChars !== undefined ? { maxChars } : {}),
    [rawReplyMarkdown, maxChars],
  );

  useEffect(() => {
    if (!controller) return;
    controller.releaseReply(replyKey, plan.fingerprint);
    let cancelled = false;
    let restoreTimer: ReturnType<typeof setTimeout> | null = null;
    if (persistSession && settings.enabled) {
      // Defer so StrictMode's mount cleanup cannot cancel a restored session.
      restoreTimer = setTimeout(() => {
        restoreTimer = null;
        if (cancelled) return;
        controller.maybeRestorePersistedSession({
          replyKey,
          plan,
          voice: settings.voice,
          speed: settings.speed,
        });
      }, 0);
    }
    return () => {
      cancelled = true;
      if (restoreTimer !== null) clearTimeout(restoreTimer);
      controller.releaseReply(replyKey);
    };
  }, [controller, replyKey, plan, persistSession, settings.enabled, settings.voice, settings.speed]);

  const model = useMemo(
    () =>
      buildSpeechControlModel({
        plan,
        availability: snapshot.availability,
        active: snapshot.active,
        replyKey,
      }),
    [plan, snapshot.availability, snapshot.active, replyKey],
  );

  const notice = snapshot.notice && snapshot.notice.replyKey === replyKey ? snapshot.notice : null;

  const play = useCallback(() => {
    void controller?.play(replyKey, plan.rawMarkdown, {
      ...(maxChars !== undefined ? { maxChars } : {}),
      voice: settings.voice,
      speed: settings.speed,
      ...(persistSession ? { persist: true } : {}),
    });
  }, [controller, replyKey, plan.rawMarkdown, maxChars, persistSession, settings.voice, settings.speed]);
  const pause = useCallback(() => {
    void controller?.pause();
  }, [controller]);
  const resume = useCallback(() => {
    void controller?.resume();
  }, [controller]);
  const stop = useCallback(() => {
    controller?.stop();
  }, [controller]);
  const dismissNotice = useCallback(() => {
    controller?.dismissNotice();
  }, [controller]);
  const checkAgain = useCallback(() => {
    void controller?.refreshAvailability();
  }, [controller]);
  const showAvailabilityNotice = useCallback(() => {
    controller?.showAvailabilityNotice(replyKey);
  }, [controller, replyKey]);

  return {
    isEnabled: settings.enabled,
    active: snapshot.active,
    plan,
    model,
    notice,
    actions: { play, pause, resume, stop, dismissNotice, checkAgain, showAvailabilityNotice },
  };
}
