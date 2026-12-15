import type { DirListing, FsEntry } from "../../../types/explorer";
import { filterMatcher } from "./entries";
import { listDir } from "./fs-client";

export async function recursiveFind(path: string, query: string, showHidden: boolean, showSystem: boolean, signal: AbortSignal): Promise<DirListing> {
  const root = await listDir(path);
  const matches = filterMatcher(query);
  const entries: FsEntry[] = [];
  const pending: { path: string; relativeDir: string }[] = [];

  function collect(listing: DirListing, relativeDir: string) {
    signal.throwIfAborted();
    for (const entry of listing.entries) {
      if (entry.hidden && (!showHidden || (entry.system && !showSystem))) continue;
      if (matches?.(entry.name)) {
        entries.push(relativeDir ? { ...entry, relativeDir } : entry);
      }
      // Junctions and other reparse points can lead back to an ancestor.
      if (entry.isDir && !entry.link) {
        pending.push({ path: entry.path, relativeDir: relativeDir ? `${relativeDir}\\${entry.name}` : entry.name });
      }
    }
  }

  collect(root, "");
  // Limit concurrent IPC calls even when a folder contains thousands of children.
  while (pending.length) {
    signal.throwIfAborted();
    await Promise.all(pending.splice(-6).map(async (folder) => {
      // A missing or inaccessible child should not hide matches in other branches.
      const listing = await listDir(folder.path).catch(() => null);
      if (listing) collect(listing, folder.relativeDir);
    }));
  }
  return { ...root, entries };
}
