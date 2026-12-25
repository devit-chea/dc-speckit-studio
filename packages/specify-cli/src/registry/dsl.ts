import type { CommandSpec, ParamSpec, Risk, Scope } from "../types.js";

type Extra = Partial<Pick<ParamSpec, "required" | "multiple" | "trust" | "description">>;

export const arg = (name: string, type: ParamSpec["type"], e: Extra = {}): ParamSpec => ({
  name,
  type,
  required: true,
  ...e,
});

export const optArg = (name: string, type: ParamSpec["type"], e: Extra = {}): ParamSpec => ({
  name,
  type,
  ...e,
});

export const opt = (name: string, flag: string, type: ParamSpec["type"], e: Extra = {}): ParamSpec => ({
  name,
  flag,
  type,
  ...e,
});

export const sw = (name: string, flag: string, e: Extra = {}): ParamSpec => ({
  name,
  flag,
  type: "bool",
  ...e,
});

export interface DefOpts {
  risk?: Risk;
  json?: boolean;
  long?: boolean;
  confirm?: boolean;
  confirmUnless?: string;
  confirmWhen?: string;
  fixedArgs?: string[];
  scope?: Scope;
  params?: ParamSpec[];
}

export function spec(id: string, http: string, cli: string, summary: string, o: DefOpts = {}): CommandSpec {
  const [method, route] = http.split(" ") as [CommandSpec["method"], string];
  return {
    id,
    cli: cli.split(" "),
    method,
    route,
    scope: o.scope ?? "project",
    risk: o.risk ?? (method === "GET" ? "read" : "write"),
    json: o.json ?? false,
    ...(o.long ? { long: true } : {}),
    ...(o.confirm ? { confirm: true } : {}),
    ...(o.confirmUnless ? { confirmUnless: o.confirmUnless } : {}),
    ...(o.confirmWhen ? { confirmWhen: o.confirmWhen } : {}),
    ...(o.fixedArgs ? { fixedArgs: o.fixedArgs } : {}),
    summary,
    params: o.params ?? [],
  };
}

export const G = { scope: "global" as Scope };
export const J = { json: true };
export const DANGER = { risk: "danger" as Risk, confirm: true };
