import type { CommandSpec } from "../types.js";
import { G, J, arg, opt, optArg, spec, sw } from "./dsl.js";

export const CORE_COMMANDS: readonly CommandSpec[] = [
  // ---- global / system -----------------------------------------------------------------
  spec("version", "GET /version", "version", "CLI version, runtime and feature flags", {
    ...G,
    ...J,
    params: [sw("features", "--features")],
  }),
  spec("check", "GET /check", "check", "Check that required tools are installed", G),
  spec("self.check", "GET /self/check", "self check", "Check for a newer specify release", G),
  spec("self.upgrade", "POST /self/upgrade", "self upgrade", "Upgrade the specify CLI in place", {
    ...G,
    risk: "danger",
    confirm: true,
    confirmUnless: "dry_run",
    long: true,
    params: [sw("dry_run", "--dry-run"), opt("tag", "--tag", "str")],
  }),
];

export const EVENTS_AND_ARTIFACTS_COMMANDS: readonly CommandSpec[] = [
  // ---- events --------------------------------------------------------------------------
  spec("event.run", "POST /events/run", "event run", "Run an event-driven command", {
    params: [arg("command_name", "id"), arg("event_name", "id"), optArg("timeout", "int")],
  }),

  // ---- artifacts -----------------------------------------------------------------------
  spec("artifact.list", "GET /artifacts", "artifact list", "List commands, templates, scripts and hooks", J),
  spec("artifact.info", "GET /artifacts/:name", "artifact info", "Show one artifact and its composition stack", {
    ...J,
    params: [arg("name", "id"), opt("kind", "--kind", "id")],
  }),
  spec("artifact.lookup", "GET /artifacts/lookup", "artifact lookup", "Look up an artifact by lookup id (lookup_id in query)", {
    ...J,
    params: [arg("lookup_id", "str")],
  }),
];
