import { SetMetadata } from "@nestjs/common";
import type { TelemetryMetadata } from "./telemetry.types.js";

export const TELEMETRY_META_KEY = "speckit:telemetry:meta";

/** Declaratively attaches static telemetry metadata to a controller or route handler. */
export const TelemetryMeta = (meta: TelemetryMetadata) => SetMetadata(TELEMETRY_META_KEY, meta);
