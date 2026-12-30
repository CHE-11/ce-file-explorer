import type { MouseEvent, RefObject } from "react";
import type { DriveInfo } from "../../../../types/storage";
import { cn } from "../../lib/cn";
import { formatBytes } from "../../lib/format";
import { useDrives, useKnownFolders } from "../../lib/use-places";
import { FileIcon } from "./FileIcon";

type ThisPcViewProps = {
  idPrefix: string;
  viewRef: RefObject<HTMLDivElement | null>;
  onOpen: (path: string) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, path: string, drive?: DriveInfo) => void;
};

export function driveRoot(drive: DriveInfo) {
  return `${drive.letter.slice(0, 2)}\\`;
}

export function driveName(drive: DriveInfo) {
  const fallback =
    drive.kind === "network" ? "Network drive" : drive.kind === "optical" ? "DVD drive" : drive.removable ? "Removable disk" : "Local disk";
  return `${drive.label || fallback} (${drive.letter.slice(0, 2)})`;
}

export function ThisPcView({ idPrefix, viewRef, onOpen, onContextMenu }: ThisPcViewProps) {
  const { drives } = useDrives();
  const folders = useKnownFolders();
  return (
    <div id={`${idPrefix}-this-pc`} ref={viewRef} tabIndex={0} className="min-h-0 flex-1 overflow-auto p-4 outline-none">
      <h2 id={`${idPrefix}-this-pc-folders-title`} className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
        Folders
      </h2>
      <div id={`${idPrefix}-this-pc-folders`} className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2">
        {folders.map((folder) => (
          <button
            id={`${idPrefix}-this-pc-folder-${folder.id}`}
            key={folder.id}
            type="button"
            title={folder.path}
            data-drop-path={folder.path}
            onDoubleClick={() => onOpen(folder.path)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onOpen(folder.path);
              }
            }}
            onContextMenu={(event) => onContextMenu(event, folder.path)}
            className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left text-sm text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900 focus:border-sky-500 focus:outline-none"
          >
            <FileIcon id={`${idPrefix}-this-pc-folder-${folder.id}-icon`} iconKey={folder.path} isDir className="size-6" />
            <span id={`${idPrefix}-this-pc-folder-${folder.id}-label`} className="truncate">
              {folder.label}
            </span>
          </button>
        ))}
      </div>
      <h2 id={`${idPrefix}-this-pc-drives-title`} className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
        Drives
      </h2>
      <div id={`${idPrefix}-this-pc-drives`} className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-2">
        {drives.map((drive) => {
          const root = driveRoot(drive);
          const used = drive.total > 0 ? (drive.total - drive.free) / drive.total : 0;
          const id = `${idPrefix}-this-pc-drive-${drive.letter[0]}`;
          return (
            <button
              id={id}
              key={drive.letter}
              type="button"
              data-drop-path={root}
              onDoubleClick={() => onOpen(root)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  onOpen(root);
                }
              }}
              onContextMenu={(event) => onContextMenu(event, root, drive)}
              className="flex items-center gap-3 rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left hover:border-zinc-700 hover:bg-zinc-900 focus:border-sky-500 focus:outline-none"
            >
              <FileIcon id={`${id}-icon`} iconKey={root} isDir drive className="size-8" />
              <span id={`${id}-body`} className="min-w-0 flex-1">
                <span id={`${id}-name`} className="block truncate text-sm text-zinc-100">
                  {driveName(drive)}
                </span>
                {drive.total > 0 ? (
                  <>
                    <span id={`${id}-bar`} className="mt-1 block h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <span
                        id={`${id}-bar-fill`}
                        style={{ width: `${Math.round(used * 100)}%` }}
                        className={cn("block h-full rounded-full", used > 0.9 ? "bg-red-500" : "bg-sky-500")}
                      />
                    </span>
                    <span id={`${id}-space`} className="mt-1 block text-xs text-zinc-500">
                      {formatBytes(drive.free)} free of {formatBytes(drive.total)}
                    </span>
                  </>
                ) : (
                  <span id={`${id}-offline`} className="mt-1 block text-xs text-zinc-500">
                    {drive.kind === "network" ? "Disconnected" : "No media"}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
