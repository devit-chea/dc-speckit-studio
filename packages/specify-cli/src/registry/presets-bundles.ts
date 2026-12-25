import type { CommandSpec, ParamSpec } from "../types.js";
import { DANGER, J, arg, opt, optArg, spec, sw } from "./dsl.js";

const bundleInstallParams = (): ParamSpec[] => [
  arg("bundle", "id"),
  opt("integration", "--integration", "id"),
  sw("offline", "--offline"),
  sw("refresh", "--refresh"),
  opt("version", "--version", "str"),
];

export const PRESET_AND_BUNDLE_COMMANDS: readonly CommandSpec[] = [
  // ---- presets -------------------------------------------------------------------------
  spec("preset.list", "GET /presets", "preset list", "List installed presets", J),
  spec("preset.search", "GET /presets/search", "preset search", "Search preset catalogs", {
    params: [optArg("query", "str"), opt("tag", "--tag", "str"), opt("author", "--author", "str")],
  }),
  spec("preset.resolve", "GET /presets/resolve/:template", "preset resolve", "Resolve which preset provides a template", {
    params: [arg("template", "id")],
  }),
  spec("preset.info", "GET /presets/:preset", "preset info", "Show a preset", {
    ...J,
    params: [arg("preset", "id"), sw("versions", "--versions")],
  }),
  spec("preset.add", "POST /presets", "preset add", "Install a preset", {
    long: true,
    params: [
      optArg("preset", "id", { description: "Id, or a local directory when dev=true" }),
      opt("from", "--from", "url"),
      sw("dev", "--dev"),
      opt("priority", "--priority", "int"),
      opt("version", "--version", "str"),
    ],
  }),
  spec("preset.remove", "DELETE /presets/:preset", "preset remove", "Remove a preset", {
    ...DANGER,
    params: [arg("preset", "id")],
  }),
  spec("preset.enable", "POST /presets/:preset/enable", "preset enable", "Enable a preset", {
    params: [arg("preset", "id")],
  }),
  spec("preset.disable", "POST /presets/:preset/disable", "preset disable", "Disable a preset", {
    params: [arg("preset", "id")],
  }),
  spec("preset.set-priority", "PUT /presets/:preset/priority", "preset set-priority", "Set preset priority", {
    params: [arg("preset", "id"), arg("priority", "int")],
  }),
  spec("preset.update", "POST /presets/:preset/update", "preset update", "Update a preset", {
    long: true,
    params: [
      arg("preset", "id"),
      opt("from", "--from", "url"),
      sw("dev", "--dev"),
      opt("priority", "--priority", "int"),
    ],
  }),
  spec("preset.catalog.list", "GET /presets/catalogs", "preset catalog list", "List preset catalogs"),
  spec("preset.catalog.add", "POST /presets/catalogs", "preset catalog add", "Add a preset catalog", {
    params: [
      arg("url", "url"),
      opt("name", "--name", "id", { required: true }),
      opt("priority", "--priority", "int"),
      sw("install_allowed", "--install-allowed"),
      opt("description", "--description", "str"),
    ],
  }),
  spec("preset.catalog.remove", "DELETE /presets/catalogs/:name", "preset catalog remove", "Remove a preset catalog", {
    params: [arg("name", "id")],
  }),

  // ---- bundles -------------------------------------------------------------------------
  spec("bundle.search", "GET /bundles/search", "bundle search", "Search bundle catalogs", {
    ...J,
    params: [optArg("query", "str"), sw("offline", "--offline")],
  }),
  spec("bundle.list", "GET /bundles", "bundle list", "List installed bundles", J),
  spec("bundle.info", "GET /bundles/:bundle", "bundle info", "Show a bundle", {
    ...J,
    params: [arg("bundle", "id"), sw("offline", "--offline"), sw("versions", "--versions")],
  }),
  spec("bundle.add", "POST /bundles", "bundle add", "Add a bundle", {
    long: true,
    params: bundleInstallParams(),
  }),
  spec("bundle.install", "POST /bundles/install", "bundle install", "Install a bundle", {
    long: true,
    params: bundleInstallParams(),
  }),
  spec("bundle.remove", "DELETE /bundles/:bundle", "bundle remove", "Remove a bundle", {
    ...DANGER,
    params: [arg("bundle", "id")],
  }),
  spec("bundle.update", "POST /bundles/update", "bundle update", "Update one or all bundles", {
    long: true,
    params: [
      optArg("bundle", "id"),
      sw("all", "--all"),
      opt("integration", "--integration", "id"),
      sw("offline", "--offline"),
    ],
  }),
  spec("bundle.validate", "GET /bundles/validate", "bundle validate", "Validate a bundle directory", {
    params: [opt("path", "--path", "path"), sw("offline", "--offline")],
  }),
  spec("bundle.build", "POST /bundles/build", "bundle build", "Build a bundle archive", {
    params: [opt("path", "--path", "path"), opt("output", "--output", "path")],
  }),
  spec("bundle.init", "POST /bundles/init", "bundle init", "Scaffold a new bundle", {
    params: [optArg("bundle", "id"), opt("integration", "--integration", "id"), sw("offline", "--offline")],
  }),
  spec("bundle.catalog.list", "GET /bundles/catalogs", "bundle catalog list", "List bundle catalogs"),
  spec("bundle.catalog.add", "POST /bundles/catalogs", "bundle catalog add", "Add a bundle catalog", {
    params: [
      arg("url", "url"),
      opt("policy", "--policy", "str"),
      opt("priority", "--priority", "int"),
      opt("id", "--id", "id"),
    ],
  }),
  spec("bundle.catalog.remove", "DELETE /bundles/catalogs", "bundle catalog remove", "Remove a bundle catalog (id_or_url in query)", {
    params: [arg("id_or_url", "str")],
  }),
];
