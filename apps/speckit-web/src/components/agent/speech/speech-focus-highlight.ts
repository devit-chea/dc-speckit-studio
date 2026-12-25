import {
  tokenizeSpeechWords,
  type TimedSpeechWord,
  type WordToken,
} from "../../spaces/speech-highlight.js";

export const FOCUS_WORD_HIGHLIGHT = "sk-speech-focus-word";
export const SKIP_DOM_SELECTOR =
  "pre, table, svg, button, script, style, textarea, input, select, [aria-hidden='true'], .sk-markdown-block";

export interface DomWord {
  token: WordToken;
  node: Text;
}

function collectFromRoot(root: HTMLElement, words: DomWord[]): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(SKIP_DOM_SELECTOR)) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    for (const token of tokenizeSpeechWords(textNode.nodeValue ?? "")) {
      words.push({ token, node: textNode });
    }
    current = walker.nextNode();
  }
}

export function collectDomWordsFromRoots(roots: readonly HTMLElement[]): DomWord[] {
  const words: DomWord[] = [];
  for (const root of roots) collectFromRoot(root, words);
  return words;
}

export function collectDomWords(root: HTMLElement): DomWord[] {
  return collectDomWordsFromRoots([root]);
}

export function makeDomWordRange(start: DomWord, end: DomWord): Range {
  const range = document.createRange();
  range.setStart(start.node, start.token.start);
  range.setEnd(end.node, end.token.end);
  return range;
}

export function clearSpeechFocusHighlight(): void {
  const registry = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  registry?.delete(FOCUS_WORD_HIGHLIGHT);
}

export function setSpeechFocusHighlight(range: Range): void {
  const registry = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const ctor = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!registry || !ctor) return;
  registry.set(FOCUS_WORD_HIGHLIGHT, new ctor(range));
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function resolveMappedWord(
  segmentMap: ReadonlyArray<number | null>,
  wordIndex: number,
  words: readonly TimedSpeechWord[],
  sentenceIndex: number,
): number | null {
  if (segmentMap[wordIndex] !== null && segmentMap[wordIndex] !== undefined) return segmentMap[wordIndex]!;
  for (let index = wordIndex - 1; index >= 0 && words[index]?.sentenceIndex === sentenceIndex; index -= 1) {
    const match = segmentMap[index];
    if (match !== null && match !== undefined) return match;
  }
  for (let index = wordIndex + 1; index < words.length && words[index]?.sentenceIndex === sentenceIndex; index += 1) {
    const match = segmentMap[index];
    if (match !== null && match !== undefined) return match;
  }
  return null;
}
