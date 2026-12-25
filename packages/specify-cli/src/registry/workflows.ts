import type { CommandSpec } from "../types.js";
import { DANGER, J, arg, opt, optArg, spec, sw } from "./dsl.js";

export const WORKFLOW_COMMANDS: readonly CommandSpec[] = [
  spec("workflow.list", "GET /workflows", "workflow list", "List installed workflows"),
  spec("workflow.search", "GET /workflows/search", "workflow search", "Search workflow catalogs", {
    params: [optArg("query", "str"), opt("tag", "--tag", "str"), opt("author", "--author", "str")],
  }),
  spec("workflow.info", "GET /workflows/:workflow", "workflow info", "Show a workflow", {
    params: [arg("workflow", "id"), sw("versions", "--versions")],
  }),
  spec("workflow.add", "POST /workflows", "workflow add", "Install a workflow", {
    long: true,
    params: [
      arg("source", "source", { description: "Id, URL, or a local path when dev=true" }),
      sw("dev", "--dev"),
      opt("from", "--from", "url"),
      opt("version", "--version", "str"),
    ],
  }),
  spec("workflow.remove", "DELETE /workflows/:workflow", "workflow remove", "Remove a workflow", {
    ...DANGER,
    params: [arg("workflow", "id")],
  }),
  spec("workflow.update", "POST /workflows/update", "workflow update", "Update one or all workflows", {
    long: true,
    params: [optArg("workflow", "id")],
  }),
  spec("workflow.enable", "POST /workflows/:workflow/enable", "workflow enable", "Enable a workflow", {
    params: [arg("workflow", "id")],
  }),
  spec("workflow.disable", "POST /workflows/:workflow/disable", "workflow disable", "Disable a workflow", {
    params: [arg("workflow", "id")],
  }),
  spec("workflow.resolve", "GET /workflows/:workflow/resolve", "workflow resolve", "Resolve a workflow with overlays applied", {
    params: [arg("workflow", "id")],
  }),
  spec("workflow.run", "POST /workflows/runs", "workflow run", "Start a workflow run (executes workflow steps)", {
    ...J,
    long: true,
    params: [
      arg("source", "source"),
      opt("input", "--input", "kvmap", { multiple: false, description: "Object of workflow inputs" }),
    ],
  }),
  spec("workflow.resume", "POST /workflows/runs/:run/resume", "workflow resume", "Resume a paused workflow run", {
    ...J,
    long: true,
    params: [arg("run", "id"), opt("input", "--input", "kvmap")],
  }),
  spec("workflow.status", "GET /workflows/runs/:run", "workflow status", "Status of one run", {
    ...J,
    params: [arg("run", "id")],
  }),
  spec("workflow.status.all", "GET /workflows/runs", "workflow status", "Status of recent runs", J),
  spec("workflow.definition", "GET /workflows/runs/:run/definition", "workflow definition", "Definition a run was started with", {
    ...J,
    params: [arg("run", "id")],
  }),
  spec("workflow.catalog.list", "GET /workflows/catalogs", "workflow catalog list", "List workflow catalogs"),
  spec("workflow.catalog.add", "POST /workflows/catalogs", "workflow catalog add", "Add a workflow catalog", {
    params: [arg("url", "url"), opt("name", "--name", "id")],
  }),
  spec("workflow.catalog.remove", "DELETE /workflows/catalogs/:index", "workflow catalog remove", "Remove a workflow catalog by index", {
    params: [arg("index", "id")],
  }),

  // workflow steps
  spec("workflow.step.list", "GET /workflows/steps", "workflow step list", "List custom step types"),
  spec("workflow.step.search", "GET /workflows/steps/search", "workflow step search", "Search step catalogs", {
    params: [optArg("query", "str")],
  }),
  spec("workflow.step.info", "GET /workflows/steps/:step", "workflow step info", "Show a step type", {
    params: [arg("step", "id"), sw("versions", "--versions")],
  }),
  spec("workflow.step.add", "POST /workflows/steps", "workflow step add", "Install a step type", {
    long: true,
    params: [
      arg("step", "id", { description: "Id, or a local directory when dev=true" }),
      sw("dev", "--dev"),
      opt("from", "--from", "url"),
      sw("force", "--force"),
      opt("version", "--version", "str"),
    ],
  }),
  spec("workflow.step.remove", "DELETE /workflows/steps/:step", "workflow step remove", "Remove a step type", {
    params: [arg("step", "id")],
  }),
  spec("workflow.step.catalog.list", "GET /workflows/steps/catalogs", "workflow step catalog list", "List step catalogs"),
  spec("workflow.step.catalog.add", "POST /workflows/steps/catalogs", "workflow step catalog add", "Add a step catalog", {
    params: [arg("url", "url"), opt("name", "--name", "id")],
  }),
  spec("workflow.step.catalog.remove", "DELETE /workflows/steps/catalogs/:index", "workflow step catalog remove", "Remove a step catalog by index", {
    params: [arg("index", "id")],
  }),

  // workflow functions
  spec("workflow.function.list", "GET /workflows/functions", "workflow function list", "List workflow functions", J),
  spec("workflow.function.add", "POST /workflows/functions", "workflow function add", "Install a workflow function", {
    long: true,
    params: [
      arg("function", "id", { description: "Id, or a local directory when dev=true" }),
      sw("dev", "--dev"),
      opt("from", "--from", "url"),
      sw("force", "--force"),
    ],
  }),
  spec("workflow.function.remove", "DELETE /workflows/functions/:function", "workflow function remove", "Remove a workflow function", {
    params: [arg("function", "id")],
  }),

  // workflow overlays
  spec("workflow.overlay.list", "GET /workflows/:workflow/overlays", "workflow overlay list", "List overlays for a workflow", {
    params: [arg("workflow", "id")],
  }),
  spec("workflow.overlay.add", "POST /workflows/overlays", "workflow overlay add", "Add a workflow overlay", {
    params: [arg("source", "source"), opt("priority", "--priority", "int")],
  }),
  spec("workflow.overlay.enable", "POST /workflows/:workflow/overlays/:overlay/enable", "workflow overlay enable", "Enable an overlay", {
    params: [arg("workflow", "id"), arg("overlay", "id")],
  }),
  spec("workflow.overlay.disable", "POST /workflows/:workflow/overlays/:overlay/disable", "workflow overlay disable", "Disable an overlay", {
    params: [arg("workflow", "id"), arg("overlay", "id")],
  }),
  spec("workflow.overlay.remove", "DELETE /workflows/:workflow/overlays/:overlay", "workflow overlay remove", "Remove an overlay", {
    params: [arg("workflow", "id"), arg("overlay", "id")],
  }),
  spec("workflow.overlay.set-priority", "PUT /workflows/:workflow/overlays/:overlay/priority", "workflow overlay set-priority", "Set overlay priority", {
    params: [arg("workflow", "id"), arg("overlay", "id"), arg("priority", "int")],
  }),
];
