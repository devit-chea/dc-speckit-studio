"""Dump the `specify` command tree to JSON (used to generate/verify routes).

Typer vendors its own click, so we duck-type instead of using isinstance().
"""
import json, sys
import typer
from specify_cli import app

def walk(cmd, path):
    subs = getattr(cmd, "commands", None)
    if subs:
        out = []
        for name, sub in sorted(subs.items()):
            out += walk(sub, path + [name])
        return out
    params = []
    for p in cmd.params:
        if p.name == "help":
            continue
        # click.Argument also has an `opts` list (its own name), so classify by dash prefix.
        opts = [o for o in (getattr(p, "opts", []) or []) if o.startswith("-")]
        is_arg = not opts
        params.append({
            "name": p.name,
            "kind": "argument" if is_arg else "option",
            "opts": opts,
            "flag": bool(getattr(p, "is_flag", False)),
            "multiple": bool(getattr(p, "multiple", False)),
            "required": bool(getattr(p, "required", False)),
        })
    return [{"path": path, "params": params}]

json.dump(walk(typer.main.get_command(app), []), sys.stdout, indent=1)
