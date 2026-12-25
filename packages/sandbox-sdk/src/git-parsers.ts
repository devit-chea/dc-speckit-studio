export interface GitFileStatus {
  status: string;
  path: string;
}

export interface GitCommitSummary {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
}

export interface GitWorktreeEntry {
  path: string;
  head?: string;
  branch?: string;
  isDetached?: boolean;
  isBare?: boolean;
}

/** Standard Docker Sandboxes host remote name for a `--clone` sandbox. */
export function sandboxRemoteName(sandboxName: string): string {
  return `sandbox-${sandboxName}`;
}

/** Parses `git status --porcelain` lines into structured `{ status, path }` records. */
export function parsePorcelainStatus(stdout: string): GitFileStatus[] {
  const files: GitFileStatus[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    if (rawLine.length < 4) continue;
    const status = rawLine.slice(0, 2).trim() || rawLine.slice(0, 2);
    const filePath = rawLine.slice(3).trim();
    if (!filePath) continue;
    files.push({ status, path: filePath });
  }
  return files;
}

/**
 * Parses `git log --format=%H%x1f%h%x1f%s%x1f%an%x1f%aI` output into commit summaries.
 */
export function parseCommitLog(stdout: string): GitCommitSummary[] {
  const commits: GitCommitSummary[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [hash, shortHash, subject, author, date] = line.split("\x1f");
    if (!hash || !shortHash) continue;
    commits.push({
      hash: hash.trim(),
      shortHash: shortHash.trim(),
      subject: (subject ?? "").trim(),
      author: (author ?? "").trim(),
      date: (date ?? "").trim(),
    });
  }
  return commits;
}

/** Parses `git worktree list --porcelain` blocks into structured worktree entries. */
export function parseWorktreeList(stdout: string): GitWorktreeEntry[] {
  const entries: GitWorktreeEntry[] = [];
  const blocks = stdout.trim().split(/\r?\n\r?\n/);
  for (const block of blocks) {
    if (!block.trim()) continue;
    const entry: GitWorktreeEntry = { path: "" };
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("worktree ")) {
        entry.path = line.slice("worktree ".length).trim();
      } else if (line.startsWith("HEAD ")) {
        entry.head = line.slice("HEAD ".length).trim();
      } else if (line.startsWith("branch ")) {
        entry.branch = line.slice("branch ".length).trim().replace(/^refs\/heads\//, "");
      } else if (line === "detached") {
        entry.isDetached = true;
      } else if (line === "bare") {
        entry.isBare = true;
      }
    }
    if (entry.path) entries.push(entry);
  }
  return entries;
}
