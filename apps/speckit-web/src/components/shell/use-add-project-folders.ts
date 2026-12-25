import type { BrowserSpecKitRestClient, FolderListing, ProjectPathCheck } from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { formatError } from "../../api";

/** Wait after the last keystroke before asking the server to check a typed path. */
const PATH_CHECK_DEBOUNCE_MS = 300;

export interface FolderListingState {
  listing: FolderListing | null;
  isLoading: boolean;
  error: string | null;
}

/**
 * Loads the subfolders of `folderPath` (the server's home folder when null) while `isEnabled`.
 * A response for a folder the user has already left is dropped.
 */
export function useFolderListing(
  client: BrowserSpecKitRestClient | null,
  folderPath: string | null,
  isEnabled: boolean,
): FolderListingState {
  const [state, setState] = useState<FolderListingState>({ listing: null, isLoading: false, error: null });

  useEffect(() => {
    if (!client || !isEnabled) return;
    let isCurrent = true;
    setState((prev) => ({ ...prev, isLoading: true, error: null }));
    client
      .listFolders(folderPath ?? undefined)
      .then((listing) => isCurrent && setState({ listing, isLoading: false, error: null }))
      .catch((e: unknown) => isCurrent && setState((prev) => ({ ...prev, isLoading: false, error: formatError(e) })));
    return () => {
      isCurrent = false;
    };
  }, [client, folderPath, isEnabled]);

  return state;
}

export interface PathCheckState {
  /** The server's verdict for exactly the current path and id, or null while unknown. */
  check: ProjectPathCheck | null;
  isChecking: boolean;
  error: string | null;
}

/** Asks the server, debounced, whether `fullPath` (with an optional custom id) can be added. */
export function useProjectPathCheck(
  client: BrowserSpecKitRestClient | null,
  fullPath: string,
  customId: string,
): PathCheckState {
  const [state, setState] = useState<PathCheckState>({ check: null, isChecking: false, error: null });
  const trimmedPath = fullPath.trim();
  const trimmedId = customId.trim();

  useEffect(() => {
    setState({ check: null, isChecking: Boolean(client && trimmedPath), error: null });
    if (!client || !trimmedPath) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      client
        .validateProjectPath(trimmedPath, trimmedId || undefined)
        .then((check) => isCurrent && setState({ check, isChecking: false, error: null }))
        .catch((e: unknown) => isCurrent && setState({ check: null, isChecking: false, error: formatError(e) }));
    }, PATH_CHECK_DEBOUNCE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [client, trimmedPath, trimmedId]);

  return state;
}
