import type { CommandSpec } from "../types.js";
import { DANGER, J, arg, opt, optArg, spec, sw } from "./dsl.js";

export const EXTENSION_COMMANDS: readonly CommandSpec[] = [
  spec("extension.list", "GET /extensions", "extension list", "List installed extensions", {
    ...J,
    params: [sw("available", "--available"), sw("all", "--all")],
  }),
  spec("extension.search", "GET /extensions/search", "extension search", "Search extension catalogs", {
    params: [
      optArg("query", "str"),
      opt("tag", "--tag", "str"),
      opt("author", "--author", "str"),
      sw("verified", "--verified"),
    ],
  }),
  spec("extension.info", "GET /extensions/:extension", "extension info", "Show an extension", {
    ...J,
    params: [arg("extension", "id"), sw("versions", "--versions")],
  }),
  spec("extension.add", "POST /extensions", "extension add", "Install an extension", {
    long: true,
    params: [
      optArg("extension", "id", { description: "Id, or a local directory when dev=true" }),
      sw("dev", "--dev"),
      opt("from", "--from", "url"),
      sw("force", "--force"),
      opt("priority", "--priority", "int"),
      opt("version", "--version", "str"),
    ],
  }),
  spec("extension.remove", "DELETE /extensions/:extension", "extension remove", "Remove an extension", {
    ...DANGER,
    fixedArgs: ["--force"],
    params: [arg("extension", "id"), sw("keep_config", "--keep-config")],
  }),
  spec("extension.enable", "POST /extensions/:extension/enable", "extension enable", "Enable an extension", {
    params: [arg("extension", "id")],
  }),
  spec("extension.disable", "POST /extensions/:extension/disable", "extension disable", "Disable an extension", {
    params: [arg("extension", "id")],
  }),
  spec("extension.set-priority", "PUT /extensions/:extension/priority", "extension set-priority", "Set extension priority", {
    params: [arg("extension", "id"), arg("priority", "int")],
  }),
  spec("extension.update", "POST /extensions/update", "extension update", "Update one or all extensions", {
    long: true,
    params: [optArg("extension", "id")],
  }),
  spec("extension.catalog.list", "GET /extensions/catalogs", "extension catalog list", "List extension catalogs"),
  spec("extension.catalog.add", "POST /extensions/catalogs", "extension catalog add", "Add an extension catalog", {
    params: [
      arg("url", "url"),
      opt("name", "--name", "id", { required: true }),
      opt("priority", "--priority", "int"),
      sw("install_allowed", "--install-allowed"),
      opt("description", "--description", "str"),
    ],
  }),
  spec("extension.catalog.remove", "DELETE /extensions/catalogs/:name", "extension catalog remove", "Remove an extension catalog", {
    params: [arg("name", "id")],
  }),
];
