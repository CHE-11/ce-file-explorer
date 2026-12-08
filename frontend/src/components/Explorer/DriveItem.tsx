import type { MouseEvent } from "react";
import type { DriveInfo } from "../../../../types/storage";
import { cn } from "../../lib/cn";
import { formatBytes, formatDriveSpace } from "../../lib/format";
import { FileIcon } from "./FileIcon";
import { driveName, driveRoot } from "./ThisPcView";

type DriveItemProps = {
  drive: DriveInfo;
  current: boolean;
  onOpen: (path: string, newTab: boolean) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, path: string) => void;
};

/** A drive in the sidebar, with a bar for how full it is. */
export function DriveItem({ drive, current, onOpen, onContextMenu }: DriveItemProps) {
  const root = driveRoot(drive);
  const id = `nav-drive-${drive.letter[0]}`;
  const used = drive.total > 0 ? (drive.total - drive.free) / drive.total : 0;
  return (
    <button
      id={id}
      type="button"
      title={drive.total > 0 ? `${formatBytes(drive.free)} free of ${formatBytes(drive.total)}` : driveName(drive)}
      data-drop-path={root}
      aria-current={current ? "location" : undefined}
      onClick={() => onOpen(root, false)}
      onAuxClick={(event) => {
        if (event.button === 1) {
          event.preventDefault();
          onOpen(root, true);
        }
      }}
      onContextMenu={(event) => onContextMenu(event, root)}
      className={cn(
        "flex w-full flex-col gap-0.5 rounded-md px-2 py-1 text-left text-sm",
        current ? "bg-zinc-800 text-zinc-100" : "text-zinc-300 hover:bg-zinc-800/60",
      )}
    >
      <span id={`${id}-row`} className="flex min-w-0 items-center gap-2">
        <FileIcon id={`${id}-icon`} iconKey={root} isDir drive />
        <span id={`${id}-label`} className="min-w-0 flex-1 truncate">
          {driveName(drive)}
        </span>
        {drive.total > 0 ? (
          <span id={`${id}-size`} className="shrink-0 text-[10px] text-zinc-500 tabular-nums">
            {formatDriveSpace(drive.total - drive.free, drive.total)}
          </span>
        ) : null}
      </span>
      {drive.total > 0 ? (
        <span id={`${id}-bar`} className="ml-6 block h-1 overflow-hidden rounded-full bg-zinc-800">
          <span
            id={`${id}-bar-fill`}
            style={{ width: `${Math.round(used * 100)}%` }}
            className={cn("block h-full rounded-full", used > 0.9 ? "bg-red-500" : "bg-sky-500")}
          />
        </span>
      ) : null}
    </button>
  );
}
