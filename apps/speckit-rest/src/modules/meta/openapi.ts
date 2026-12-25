import { COMMANDS, SDD_COMMANDS, type CommandSpec, type ParamSpec } from "@speckit-studio/specify-cli";
import { ASSESS_STAGES, BUG_STAGES } from "../workspaces/workspaces.service.js";
import { buildStaticOpenApiPaths, OPENAPI_BEARER, OPENAPI_COMPONENTS_SCHEMAS } from "./openapi-paths.js";

type Schema = Record<string, unknown>;

function schemaFor(p: ParamSpec): Schema {
  let s: Schema;
  switch (p.type) {
    case "bool":
      s = { type: "boolean" };
      break;
    case "int":
      s = { type: "integer" };
      break;
    case "kvmap":
      s = { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } };
      break;
    case "url":
      s = { type: "string", format: "uri" };
      break;
    case "path":
      s = { type: "string", description: "Must resolve inside an allowed project root" };
      break;
    default:
      s = { type: "string" };
  }
  if (p.multiple) s = { type: "array", items: s };
  if (p.description) s = { ...s, description: p.description };
  return s;
}

const toOpenApiPath = (p: string) => p.replace(/:([A-Za-z_]+)/g, "{$1}");

function operation(spec: CommandSpec): Schema {
  const pathNames = new Set([...spec.route.matchAll(/:([A-Za-z_]+)/g)].map((m) => m[1]!));
  const parameters: Schema[] = [];
  if (spec.scope === "project") {
    parameters.push({ name: "projectId", in: "path", required: true, schema: { type: "string" } });
  }
  for (const n of pathNames) {
    parameters.push({ name: n, in: "path", required: true, schema: { type: "string" } });
  }

  const rest = spec.params.filter((p) => !pathNames.has(p.name));
  const queryish = spec.method === "GET" || spec.method === "DELETE";
  const reserved: ParamSpec[] = [];
  if (spec.risk === "danger" || spec.confirmWhen) {
    reserved.push({ name: "confirm", type: "bool", description: "Required acknowledgement for destructive operations" });
  }
  reserved.push({ name: "async", type: "bool", description: "Run as a background job and return 202 with a job id" });

  const op: Schema = {
    operationId: spec.id,
    summary: spec.summary,
    description: `Runs \`specify ${spec.cli.join(" ")}\`. Risk: ${spec.risk}.`,
    tags: [spec.cli[0]],
    "x-speckit-risk": spec.risk,
    parameters,
    responses: {
      "200": { description: "Command completed", content: { "application/json": { schema: { $ref: "#/components/schemas/Envelope" } } } },
      "202": { description: "Accepted as a background job", content: { "application/json": { schema: { $ref: "#/components/schemas/JobAccepted" } } } },
      "400": { description: "Invalid request" },
      "401": { description: "Missing or invalid API key" },
      "403": { description: "Forbidden (read-only mode, path or trust restriction)" },
      "404": { description: "Unknown project" },
      "422": { description: "The CLI command failed", content: { "application/json": { schema: { $ref: "#/components/schemas/Envelope" } } } },
      "428": { description: "Confirmation required" },
    },
  };

  if (queryish) {
    for (const p of [...rest, ...reserved]) {
      parameters.push({ name: p.name, in: "query", required: !!p.required, schema: schemaFor(p) });
    }
  } else {
    const props: Record<string, Schema> = {};
    const required: string[] = [];
    for (const p of [...rest, ...reserved.filter((r) => r.name === "confirm")]) {
      props[p.name] = schemaFor(p);
      if (p.required) required.push(p.name);
    }
    parameters.push({ name: "async", in: "query", required: false, schema: { type: "boolean" } });
    op.requestBody = {
      required: required.length > 0,
      content: {
        "application/json": {
          schema: { type: "object", additionalProperties: false, properties: props, ...(required.length ? { required } : {}) },
        },
      },
    };
  }
  return op;
}

export function buildOpenApi(version: string): Schema {
  const paths: Record<string, Record<string, Schema>> = {};
  for (const spec of COMMANDS) {
    const full = (spec.scope === "project" ? "/v1/projects/{projectId}" : "/v1") + toOpenApiPath(spec.route);
    (paths[full] ??= {})[spec.method.toLowerCase()] = operation(spec);
  }
  Object.assign(
    paths,
    buildStaticOpenApiPaths({
      sddCommands: SDD_COMMANDS,
      bugStages: BUG_STAGES,
      assessStages: ASSESS_STAGES,
    }),
  );

  return {
    openapi: "3.1.0",
    info: {
      title: "Spec Kit REST",
      version,
      description: "HTTP wrapper around the GitHub Spec Kit `specify` CLI. Protected by API keys via `Authorization: Bearer <api-key>`.",
    },
    servers: [{ url: "/", description: "Current speckit-rest server" }],
    security: OPENAPI_BEARER,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
        shareTokenAuth: { type: "apiKey", in: "header", name: "X-Share-Token" },
      },
      schemas: OPENAPI_COMPONENTS_SCHEMAS,
    },
    paths,
  };
}
