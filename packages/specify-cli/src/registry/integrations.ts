import type { CommandSpec } from "../types.js";
import { DANGER, J, arg, opt, optArg, spec, sw } from "./dsl.js";

export const INTEGRATION_COMMANDS: readonly CommandSpec[] = [
  spec("integration.list", "GET /integrations", "integration list", "List coding-agent integrations", {
    params: [sw("catalog", "--catalog")],
  }),
  spec("integration.status", "GET /integrations/status", "integration status", "Integration status", J),
  spec("integration.search", "GET /integrations/search", "integration search", "Search integrations", {
    params: [optArg("query", "str"), opt("tag", "--tag", "str"), opt("author", "--author", "str")],
  }),
  spec("integration.info", "GET /integrations/:integration", "integration info", "Show an integration", {
    params: [arg("integration", "id"), sw("versions", "--versions")],
  }),
  spec("integration.install", "POST /integrations", "integration install", "Install an integration", {
    long: true,
    params: [
      arg("key", "id"),
      opt("script", "--script", "str"),
      sw("force", "--force"),
      opt("integration_options", "--integration-options", "str"),
      sw("trust_integration", "--trust-integration", { trust: true }),
    ],
  }),
  spec("integration.uninstall", "DELETE /integrations", "integration uninstall", "Uninstall an integration (key in query; default integration if omitted)", {
    ...DANGER,
    fixedArgs: ["--force"],
    params: [optArg("key", "id")],
  }),
  spec("integration.switch", "POST /integrations/switch", "integration switch", "Switch the active integration", {
    ...DANGER,
    long: true,
    params: [
      arg("target", "id"),
      opt("script", "--script", "str"),
      sw("force", "--force"),
      sw("refresh_shared_infra", "--refresh-shared-infra"),
      opt("integration_options", "--integration-options", "str"),
      sw("trust_integration", "--trust-integration", { trust: true }),
    ],
  }),
  spec("integration.use", "POST /integrations/use", "integration use", "Set the default integration", {
    params: [arg("key", "id"), sw("force", "--force")],
  }),
  spec("integration.upgrade", "POST /integrations/upgrade", "integration upgrade", "Upgrade an integration", {
    long: true,
    params: [
      optArg("key", "id"),
      sw("force", "--force"),
      opt("script", "--script", "str"),
      opt("integration_options", "--integration-options", "str"),
      sw("trust_integration", "--trust-integration", { trust: true }),
    ],
  }),
  spec("integration.scaffold", "POST /integrations/scaffold", "integration scaffold", "Scaffold a new integration", {
    params: [arg("key", "id"), opt("type", "--type", "str")],
  }),
  spec("integration.catalog.list", "GET /integrations/catalogs", "integration catalog list", "List integration catalogs"),
  spec("integration.catalog.add", "POST /integrations/catalogs", "integration catalog add", "Add an integration catalog", {
    params: [arg("url", "url"), opt("name", "--name", "id")],
  }),
  spec("integration.catalog.remove", "DELETE /integrations/catalogs/:index", "integration catalog remove", "Remove an integration catalog by index", {
    params: [arg("index", "id")],
  }),
];
