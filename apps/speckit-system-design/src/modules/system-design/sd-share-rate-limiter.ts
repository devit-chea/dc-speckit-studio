import { Injectable } from "@nestjs/common";

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface SdShareRateLimitPolicy {
  publicReadMax: number;
  publicReadWindowMs: number;
  unlockIpMax: number;
  unlockIpWindowMs: number;
  unlockFailureMax: number;
  unlockFailureWindowMs: number;
  maxBuckets: number;
}

const DEFAULT_POLICY: SdShareRateLimitPolicy = {
  publicReadMax: 60,
  publicReadWindowMs: 60_000,
  unlockIpMax: 20,
  unlockIpWindowMs: 60_000,
  unlockFailureMax: 5,
  unlockFailureWindowMs: 300_000,
  maxBuckets: 10_000,
};

/**
 * Bounded in-memory sliding-window rate limiter for public shared canvas reads
 * and password unlock brute-force protection.
 */
@Injectable()
export class SdShareRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private policy: SdShareRateLimitPolicy = { ...DEFAULT_POLICY };

  configure(override: Partial<SdShareRateLimitPolicy>): void {
    this.policy = { ...DEFAULT_POLICY, ...override };
    this.buckets.clear();
  }

  reset(): void {
    this.buckets.clear();
  }

  checkPublicRead(clientIp: string, nowMs = Date.now()): RateLimitCheckResult {
    return this.consume(
      `read:${normalizeIp(clientIp)}`,
      this.policy.publicReadMax,
      this.policy.publicReadWindowMs,
      nowMs,
    );
  }

  checkUnlockIp(clientIp: string, nowMs = Date.now()): RateLimitCheckResult {
    return this.consume(
      `unlock-ip:${normalizeIp(clientIp)}`,
      this.policy.unlockIpMax,
      this.policy.unlockIpWindowMs,
      nowMs,
    );
  }

  checkUnlockLockout(clientIp: string, shareId: string, nowMs = Date.now()): RateLimitCheckResult {
    const key = `unlock-fail:${normalizeIp(clientIp)}:${shareId}`;
    const recent = this.pruneWindow(key, this.policy.unlockFailureWindowMs, nowMs);
    if (recent.length >= this.policy.unlockFailureMax) {
      const oldest = recent[0] ?? nowMs;
      const retryAfterMs = Math.max(1_000, oldest + this.policy.unlockFailureWindowMs - nowMs);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1_000) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordUnlockFailure(clientIp: string, shareId: string, nowMs = Date.now()): RateLimitCheckResult {
    const key = `unlock-fail:${normalizeIp(clientIp)}:${shareId}`;
    const recent = this.pruneWindow(key, this.policy.unlockFailureWindowMs, nowMs);
    recent.push(nowMs);
    this.setBucket(key, recent);
    if (recent.length >= this.policy.unlockFailureMax) {
      const oldest = recent[0] ?? nowMs;
      const retryAfterMs = Math.max(1_000, oldest + this.policy.unlockFailureWindowMs - nowMs);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1_000) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  clearUnlockFailures(clientIp: string, shareId: string): void {
    this.buckets.delete(`unlock-fail:${normalizeIp(clientIp)}:${shareId}`);
  }

  private consume(key: string, max: number, windowMs: number, nowMs: number): RateLimitCheckResult {
    if (max <= 0) return { allowed: true, retryAfterSeconds: 0 };
    const recent = this.pruneWindow(key, windowMs, nowMs);
    if (recent.length >= max) {
      const oldest = recent[0] ?? nowMs;
      const retryAfterMs = Math.max(1_000, oldest + windowMs - nowMs);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1_000) };
    }
    recent.push(nowMs);
    this.setBucket(key, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private pruneWindow(key: string, windowMs: number, nowMs: number): number[] {
    const existing = this.buckets.get(key);
    if (!existing || existing.length === 0) return [];
    const cutoff = nowMs - windowMs;
    const recent = existing.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      this.buckets.delete(key);
    } else if (recent.length !== existing.length) {
      this.buckets.set(key, recent);
    }
    return recent;
  }

  private setBucket(key: string, entries: number[]): void {
    if (!this.buckets.has(key) && this.buckets.size >= this.policy.maxBuckets) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey !== undefined) this.buckets.delete(firstKey);
    }
    this.buckets.set(key, entries);
  }
}

function normalizeIp(ip: string | undefined): string {
  const trimmed = ip?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "unknown";
}
