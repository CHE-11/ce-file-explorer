import { LoaderCircle } from "lucide-react";
import type { FsEntry } from "../../../../types/explorer";

export function isPartialDownload(entry: FsEntry) {
  return !entry.isDir && !entry.cloudOnly && !entry.link && /\.(crdownload|part|partial)$/i.test(entry.name);
}

// Browsers can reserve the final length before writing any downloaded bytes.
export const partialDownloadLabel = "Incomplete download. Downloaded size unavailable.";

export function DownloadActivity({ id, tile }: { id: string; tile?: boolean }) {
  return (
    <span
      id={id}
      className={tile ? "absolute bottom-0 rounded-full bg-zinc-900 p-1 text-sky-300" : "shrink-0 text-sky-400"}
      title={partialDownloadLabel}
      role="img"
      aria-label={partialDownloadLabel}
    >
      <LoaderCircle id={`${id}-spinner`} className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
    </span>
  );
}
