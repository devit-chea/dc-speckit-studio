import { SetMetadata } from "@nestjs/common";

/** Route metadata marking an endpoint as state-mutating (blocked with `403 read_only_mode` when `--readonly` is enabled). */
export const MUTATING_ROUTE_KEY = "speckit:mutating";

/** Marks a controller class or route handler as mutating so `ReadOnlyGuard` blocks it under `SPECKIT_REST_READONLY=1`. */
export const Mutating = () => SetMetadata(MUTATING_ROUTE_KEY, true);
