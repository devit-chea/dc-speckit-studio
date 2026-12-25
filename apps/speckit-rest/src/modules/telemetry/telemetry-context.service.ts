import { AsyncLocalStorage } from "node:async_hooks";
import { Injectable } from "@nestjs/common";
import type { ApiKeyIdentity } from "../../common/types.js";
import type { TelemetryMetadata, TelemetryRequestState } from "./telemetry.types.js";

const REQUEST_ALS = new AsyncLocalStorage<TelemetryRequestState>();
const STATE_BY_RAW_REQ = new WeakMap<object, TelemetryRequestState>();

/** Normalizes adapter-wrapped requests (e.g., Fastify's `req.raw`) to the underlying Node `IncomingMessage`. */
export function rawRequestKey(req: object): object {
  const raw = (req as { raw?: unknown }).raw;
  return raw && typeof raw === "object" ? raw : req;
}

/**
 * Concurrency-isolated per-request telemetry context backed by
 * Node's `AsyncLocalStorage` plus a `WeakMap` keyed on the underlying Node `IncomingMessage`.
 */
@Injectable()
export class TelemetryContext {
  run<T>(rawReq: object, state: TelemetryRequestState, fn: () => T): T {
    STATE_BY_RAW_REQ.set(rawRequestKey(rawReq), state);
    return REQUEST_ALS.run(state, fn);
  }

  get(): TelemetryRequestState | undefined {
    return REQUEST_ALS.getStore();
  }

  getForRequest(req: object): TelemetryRequestState | undefined {
    return STATE_BY_RAW_REQ.get(rawRequestKey(req)) ?? REQUEST_ALS.getStore();
  }

  setAuth(auth: ApiKeyIdentity, req?: object): void {
    const state = (req ? this.getForRequest(req) : this.get());
    if (state) {
      state.auth = auth;
      return;
    }
    if (req) {
      STATE_BY_RAW_REQ.set(rawRequestKey(req), { startMs: Date.now(), auth, meta: {} });
    }
  }

  setMeta(meta: Partial<TelemetryMetadata>, req?: object): void {
    const state = req ? this.getForRequest(req) : this.get();
    if (!state) return;
    Object.assign(state.meta, meta);
  }
}
