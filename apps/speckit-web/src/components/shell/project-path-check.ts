import type { ProjectPathCheck } from "@speckit-studio/client/browser";

export interface PathCheckStatus {
  type: "success" | "warning" | "error";
  message: string;
}

/** The Add project path field's status line for a server check (none while unchecked). */
export function describePathCheck(check: ProjectPathCheck | null): PathCheckStatus | undefined {
  if (!check) return undefined;
  switch (check.status) {
    case "ready":
      return { type: "success", message: `Will be added as “${check.id}” from ${check.resolvedPath}` };
    case "already_added":
      return { type: "warning", message: `Already added as “${check.existing.id}”` };
    case "invalid":
      return { type: "error", message: check.problem.message };
  }
}

export function canAddProject(check: ProjectPathCheck | null): boolean {
  return check?.status === "ready";
}

export interface FolderCrumb {
  label: string;
  path: string;
}

/** One breadcrumb per folder of an absolute POSIX path, starting at "/". */
export function folderBreadcrumbs(folderPath: string): FolderCrumb[] {
  const crumbs: FolderCrumb[] = [{ label: "/", path: "/" }];
  let current = "";
  for (const segment of folderPath.split("/").filter(Boolean)) {
    current += `/${segment}`;
    crumbs.push({ label: segment, path: current });
  }
  return crumbs;
}
