import type { FolderInfo } from './protocol';

/**
 * Returns the previously selected folder when it is still part of the workspace,
 * otherwise falls back to the first folder. Returns undefined for an empty workspace.
 */
export function pickPreferredFolder(
  folders: readonly FolderInfo[],
  preferredUri: string | undefined,
): FolderInfo | undefined {
  if (preferredUri) {
    const preferred = folders.find((folder) => folder.uri === preferredUri);
    if (preferred) {
      return preferred;
    }
  }

  return folders[0];
}
