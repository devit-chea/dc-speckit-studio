import type { ApiKeyIdentity } from "../../common/types.js";

export interface TelemetryMetadata {
  project?: string;
  group?: string;
  feature?: string;
  shareId?: string;
  action?: string;
  command?: string;
  sandboxed?: boolean;
  sandboxMode?: string;
  sandboxPolicy?: { globalPreset: string; denyNetwork: string[] };
}

export interface TelemetryEntry extends TelemetryMetadata {
  ts: string;
  keyId: string;
  keyName: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
}

export interface TelemetryRequestState {
  startMs: number;
  auth?: ApiKeyIdentity;
  meta: TelemetryMetadata;
}
