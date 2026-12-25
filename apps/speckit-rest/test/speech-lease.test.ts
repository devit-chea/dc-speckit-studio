import { afterEach, describe, expect, it, vi } from "vitest";
import { SpeechLeaseStore } from "../src/modules/speech/speech-lease.js";
import { SPEECH_LEASE_TTL_MS, SPEECH_PLAYBACK_ID_RE } from "../src/modules/speech/speech.runtime.js";

describe("SpeechLeaseStore", () => {
  afterEach(() => vi.useRealTimers());

  it("acquires a 32-hex lease with TTL, rejects a second acquire with retryAfterMs, and expires lazily", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T00:00:00.000Z"));
    const store = new SpeechLeaseStore();
    const first = store.acquire();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.lease.id).toMatch(SPEECH_PLAYBACK_ID_RE);
    expect(first.lease.expiresAt).toBe(Date.now() + SPEECH_LEASE_TTL_MS);

    const busy = store.acquire();
    expect(busy).toEqual({ ok: false, retryAfterMs: SPEECH_LEASE_TTL_MS });
    expect(store.assertActive(first.lease.id)).toBe(true);

    vi.advanceTimersByTime(SPEECH_LEASE_TTL_MS + 1);
    expect(store.assertActive(first.lease.id)).toBe(false);
    const next = store.acquire();
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.lease.id).not.toBe(first.lease.id);
  });

  it("renews an active lease by TTL and rejects malformed/unknown ids", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const store = new SpeechLeaseStore();
    const obtained = store.acquire();
    if (!obtained.ok) throw new Error("expected lease");
    vi.advanceTimersByTime(10_000);
    const renewed = store.renew(obtained.lease.id);
    expect(renewed?.expiresAt).toBe(Date.now() + SPEECH_LEASE_TTL_MS);
    expect(store.renew("bad-id")).toBeNull();
    expect(store.renew("f".repeat(32))).toBeNull();
    expect(store.renew("A".repeat(32))).toBeNull();
  });

  it("releases idempotently, sweeps, and clears on shutdown", () => {
    const store = new SpeechLeaseStore();
    const obtained = store.acquire();
    if (!obtained.ok) throw new Error("expected lease");
    expect(store.release(obtained.lease.id)).toBe(true);
    expect(store.release(obtained.lease.id)).toBe(false);
    expect(store.release("bad-id")).toBe(false);
    expect(store.assertActive(obtained.lease.id)).toBe(false);
    store.sweep();
    const second = store.acquire();
    if (!second.ok) throw new Error("expected second lease");
    store.clearAll();
    expect(store.assertActive(second.lease.id)).toBe(false);
  });
});
