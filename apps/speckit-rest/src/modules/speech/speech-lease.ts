import crypto from "node:crypto";
import { SPEECH_LEASE_TTL_MS, SPEECH_PLAYBACK_ID_RE } from "./speech.runtime.js";

export interface PlaybackLease {
  id: string;
  expiresAt: number;
}

export type LeaseAcquireResult =
  | { ok: true; lease: PlaybackLease }
  | { ok: false; retryAfterMs: number };

/**
 * Pure in-memory single-active playback lease store. It stores only an opaque id and expiry,
 * never reply text, audio, or caller identity.
 */
export class SpeechLeaseStore {
  private active: PlaybackLease | null = null;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs: number = SPEECH_LEASE_TTL_MS,
    private readonly idFactory: () => string = () => crypto.randomBytes(16).toString("hex"),
  ) {}

  private expireIfNeeded(): void {
    if (this.active !== null && this.active.expiresAt <= this.now()) {
      this.active = null;
    }
  }

  acquire(): LeaseAcquireResult {
    const now = this.now();
    this.expireIfNeeded();
    if (this.active !== null) {
      return { ok: false, retryAfterMs: Math.max(1, this.active.expiresAt - now) };
    }
    const lease: PlaybackLease = {
      id: this.idFactory(),
      expiresAt: now + this.ttlMs,
    };
    this.active = lease;
    return { ok: true, lease: { ...lease } };
  }

  renew(id: string): PlaybackLease | null {
    this.expireIfNeeded();
    if (!this.active || !SPEECH_PLAYBACK_ID_RE.test(id) || this.active.id !== id) return null;
    this.active = { ...this.active, expiresAt: this.now() + this.ttlMs };
    return { ...this.active };
  }

  release(id: string): boolean {
    this.expireIfNeeded();
    if (!this.active || !SPEECH_PLAYBACK_ID_RE.test(id) || this.active.id !== id) return false;
    this.active = null;
    return true;
  }

  assertActive(id: string): boolean {
    this.expireIfNeeded();
    return this.active !== null && SPEECH_PLAYBACK_ID_RE.test(id) && this.active.id === id;
  }

  sweep(): void {
    this.expireIfNeeded();
  }

  clearAll(): void {
    this.active = null;
  }
}
