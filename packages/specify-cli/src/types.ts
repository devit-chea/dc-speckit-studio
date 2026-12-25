export type Risk = "read" | "write" | "danger";

export type ParamType =
  | "id" //     identifier such as an extension/preset/workflow id
  | "str" //    free text (no NULs, bounded length)
  | "int"
  | "bool"
  | "url" //    http(s) URL without embedded credentials
  | "path" //   filesystem path that must resolve inside an allowed root
  | "source" // workflow source: URL, path inside a root, or id
  | "kvmap"; // {key: value} map rendered as repeated key=value options

export interface ParamSpec {
  /** Input field name (query string / JSON body / route param). */
  name: string;
  /** CLI option flag, e.g. `--from`. Absent means a positional argument. */
  flag?: string;
  type: ParamType;
  required?: boolean;
  /** Accept a list; the flag is repeated once per item. */
  multiple?: boolean;
  /** Option that lets the CLI execute unvetted remote code; requires allowTrust. */
  trust?: boolean;
  description?: string;
}

export type Scope = "project" | "global";

export interface CommandSpec {
  id: string;
  /** CLI words, e.g. ["extension", "list"]. */
  cli: string[];
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** Route relative to `/v1/projects/:projectId` (project scope) or `/v1` (global scope). */
  route: string;
  scope: Scope;
  risk: Risk;
  /** The CLI supports `--json`; consumers automatically request it. */
  json: boolean;
  /** Runs as a background job by default (long-running operation hint). */
  long?: boolean;
  /** Danger commands require `confirm: true`. Always, unless/when a named param says otherwise. */
  confirm?: boolean;
  confirmUnless?: string;
  confirmWhen?: string;
  /** Extra args always appended (e.g. `--force` so the CLI never prompts on stdin). */
  fixedArgs?: string[];
  summary: string;
  params: ParamSpec[];
}

/** Uniform structured response envelope for `specify` CLI executions. */
export interface Envelope {
  ok: boolean;
  command: string;
  argv: string[];
  exitCode: number | null;
  format: "json" | "text";
  data?: unknown;
  /** Best-effort structured extraction for CLI commands that lack --json. */
  parsed?: unknown;
  stdout?: string;
  stderr?: string;
  error?: { code: string; message: string; details?: unknown };
  durationMs: number;
  truncated?: boolean;
}
