export interface WordToken {
  raw: string;
  normalized: string;
  start: number;
  end: number;
}

export interface TimedSpeechWord extends WordToken {
  startMs: number;
  endMs: number;
  sentenceIndex: number;
}

export interface SpeechPlaybackPositionInput {
  phase: "preparing" | "playing" | "paused";
  segmentDurationMs: number;
  segmentStartedAt: number;
  pausedAt: number | null;
}

export interface AutoScrollInput {
  wordTop: number;
  wordHeight: number;
  viewportTop: number;
  viewportHeight: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  /** Target vertical position of the current word as a fraction of viewport height. */
  targetRatio?: number;
}

/** Compute the scrollTop that keeps the active word near a comfortable reading line. */
export function computeAutoScrollTop(input: AutoScrollInput): number {
  const ratio = input.targetRatio ?? 0.42;
  const wordCenter = input.wordTop + input.wordHeight / 2;
  const desiredCenter = input.viewportTop + input.viewportHeight * ratio;
  const maxScroll = Math.max(0, input.scrollHeight - input.clientHeight);
  const next = input.scrollTop + (wordCenter - desiredCenter);
  return Math.max(0, Math.min(maxScroll, next));
}

/** Normalize a word for matching rendered prose against extracted speech text. */
export function normalizeSpeechWord(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");
}

export function tokenizeSpeechWords(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const pattern = /\S+/g;
  for (const match of text.matchAll(pattern)) {
    const raw = match[0];
    const start = match.index ?? 0;
    tokens.push({
      raw,
      normalized: normalizeSpeechWord(raw),
      start,
      end: start + raw.length,
    });
  }
  return tokens;
}

/**
 * Align ordered speech tokens to ordered rendered DOM tokens, tolerating extra DOM
 * tokens (raw URLs, emoji) or omitted speech tokens via bounded lookahead.
 * Returns the absolute DOM token index for each speech token (or null).
 */
export function alignSpeechTokensToDomTokens(
  speechTokens: readonly WordToken[],
  domTokens: readonly WordToken[],
  startDomIndex = 0,
  maxLookahead = 16,
): Array<number | null> {
  const result: Array<number | null> = new Array(speechTokens.length).fill(null);
  let i = 0;
  let j = Math.max(0, startDomIndex);
  while (i < speechTokens.length && j < domTokens.length) {
    const speech = speechTokens[i]!;
    const dom = domTokens[j]!;
    if (!speech.normalized) {
      i += 1;
      continue;
    }
    if (!dom.normalized) {
      j += 1;
      continue;
    }
    if (speech.normalized === dom.normalized) {
      result[i] = j;
      i += 1;
      j += 1;
      continue;
    }
    let foundDom = -1;
    for (let k = 1; k <= maxLookahead && j + k < domTokens.length; k += 1) {
      if (domTokens[j + k]!.normalized === speech.normalized) {
        foundDom = k;
        break;
      }
    }
    let foundSpeech = -1;
    for (let k = 1; k <= maxLookahead && i + k < speechTokens.length; k += 1) {
      const candidate = speechTokens[i + k]!;
      if (!candidate.normalized) continue;
      if (candidate.normalized === dom.normalized) {
        foundSpeech = k;
        break;
      }
    }
    if (foundDom !== -1 && (foundSpeech === -1 || foundDom <= foundSpeech)) {
      j += foundDom;
    } else if (foundSpeech !== -1) {
      i += foundSpeech;
    } else {
      i += 1;
      j += 1;
    }
  }
  return result;
}

function speechWordWeight(token: WordToken): number {
  const letters = token.raw.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const sentenceEnd = /[.!?…。！？]["')\]]*$/.test(token.raw);
  const clauseEnd = /[,;:，；：]$/.test(token.raw);
  return Math.max(1, letters) + (sentenceEnd ? 2.5 : clauseEnd ? 1.2 : 0);
}

/** Distribute an audio segment's duration across its words using a speech-like weight model. */
export function buildTimedWords(segmentText: string, durationMs: number): TimedSpeechWord[] {
  const tokens = tokenizeSpeechWords(segmentText);
  if (tokens.length === 0) return [];
  const totalDuration = Math.max(0, durationMs);
  const weights = tokens.map(speechWordWeight);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  let elapsedWeight = 0;
  let sentenceIndex = 0;
  return tokens.map((token, index) => {
    const startMs = (elapsedWeight / totalWeight) * totalDuration;
    elapsedWeight += weights[index]!;
    const endMs = (elapsedWeight / totalWeight) * totalDuration;
    const timed: TimedSpeechWord = {
      ...token,
      startMs,
      endMs,
      sentenceIndex,
    };
    if (/[.!?…。！？]["')\]]*$/.test(token.raw)) sentenceIndex += 1;
    return timed;
  });
}

export function findActiveWordIndex(words: readonly TimedSpeechWord[], positionMs: number): number {
  if (words.length === 0) return -1;
  const last = words.length - 1;
  if (!Number.isFinite(positionMs) || positionMs <= 0) return 0;
  for (let index = 0; index < words.length; index += 1) {
    if (positionMs < words[index]!.endMs) return index;
  }
  return last;
}

export function computePlaybackPositionMs(active: SpeechPlaybackPositionInput, now: number): number {
  if (active.phase === "preparing" || active.segmentDurationMs <= 0) return 0;
  const wall = active.phase === "paused" ? (active.pausedAt ?? active.segmentStartedAt) : now;
  const elapsed = wall - active.segmentStartedAt;
  return Math.max(0, Math.min(active.segmentDurationMs, elapsed));
}

/** Map each speech segment's words to rendered DOM word indices in reading order. */
export function buildSegmentDomMaps(
  segments: readonly string[],
  domTokens: readonly WordToken[],
): Array<Array<number | null>> {
  let cursor = 0;
  return segments.map((segment) => {
    const speechTokens = tokenizeSpeechWords(segment);
    const matches = alignSpeechTokensToDomTokens(speechTokens, domTokens, cursor);
    let maxMatched = cursor - 1;
    for (const match of matches) {
      if (match !== null && match > maxMatched) maxMatched = match;
    }
    if (maxMatched + 1 > cursor) cursor = maxMatched + 1;
    return matches;
  });
}
