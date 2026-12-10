import { Archive, ChevronRight, Monitor, Pencil } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { TabKind } from "../../../../types/explorer";
import { beginPointerDrag, type DragOutEffect, type DropRequest } from "../../lib/drag";
import { iconKey } from "../../lib/icons";
import { joinArchivePath, parentPath, pathSegments, splitArchivePath } from "../../lib/paths";

type BreadcrumbProps = {
  id: string;
  kind: TabKind;
  path: string;
  label: string;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onNavigate: (path: string) => void;
  onSegmentMenu: (event: MouseEvent<HTMLElement>, path: string) => void;
  onThisPc: () => void;
  onDrop: (request: DropRequest) => void;
  onDraggedOut?: (effect: DragOutEffect) => void;
};

/** The folder path as clickable parts. Click the empty space, or press Ctrl+L, to type a path. Drag a part to move that folder. */
export function Breadcrumb({ id, kind, path, label, editing, onEditingChange, onNavigate, onSegmentMenu, onThisPc, onDrop, onDraggedOut }: BreadcrumbProps) {
  const [draft, setDraft] = useState(path);
  const input = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing) {
      setDraft(kind === "folder" ? path : kind === "recycle-bin" ? "%RecycleBin%" : kind === "this-pc" ? "%ThisPC%" : "");
      window.requestAnimationFrame(() => input.current?.select());
    }
  }, [editing, kind, path]);

  useEffect(() => {
    const element = strip.current;
    if (element) {
      element.scrollLeft = element.scrollWidth;
    }
  }, [path]);

  const dragFolder = (event: PointerEvent<HTMLButtonElement>, folder: string) => {
    beginPointerDrag(event, {
      paths: [folder],
      source: parentPath(folder),
      folders: true,
      iconKey: iconKey({ isDir: true, extension: "", path: folder }),
      onDrop,
      onDraggedOut,
    });
  };

  if (editing) {
    return (
      <input
        id={`${id}-input`}
        ref={input}
        value={draft}
        aria-label="Folder path"
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            event.preventDefault();
            const next = draft.trim();
            onEditingChange(false);
            if (next) {
              onNavigate(next);
            }
          } else if (event.key === "Escape") {
            event.preventDefault();
            onEditingChange(false);
          }
        }}
        onBlur={() => onEditingChange(false)}
        className="h-7 min-w-0 flex-1 rounded-md border border-sky-500 bg-zinc-950 px-2 font-mono text-xs text-zinc-100 outline-none"
      />
    );
  }

  const archiveSplit = kind === "folder" ? splitArchivePath(path) : null;
  const segments = kind === "folder" ? pathSegments(archiveSplit ? archiveSplit.archive : path) : [];
  const innerParts = archiveSplit?.inner ? archiveSplit.inner.split("/").filter(Boolean) : [];
  const innerSegments = archiveSplit
    ? innerParts.map((part, idx) => ({
        label: part,
        path: joinArchivePath(archiveSplit.archive, innerParts.slice(0, idx + 1).join("/")),
      }))
    : [];

  return (
    <div id={id} title="Click to type a path (Ctrl+L)" className="flex h-7 min-w-0 flex-1 items-center rounded-md border border-zinc-800 bg-zinc-950">
    <div
      id={`${id}-segments`}
      ref={strip}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onEditingChange(true);
        }
      }}
      className="path-scroll flex h-full min-w-0 flex-1 cursor-text items-center overflow-x-auto overflow-y-hidden px-1 text-xs whitespace-nowrap"
    >
      <button
        id={`${id}-this-pc`}
        type="button"
        title="This PC"
        onClick={onThisPc}
        className="flex h-5 shrink-0 items-center rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      >
        <Monitor id={`${id}-this-pc-icon`} className="size-3.5" aria-hidden="true" />
      </button>
      {kind === "recycle-bin" ? (
        <>
          <ChevronRight id={`${id}-label-sep`} className="size-3 shrink-0 text-zinc-600" aria-hidden="true" />
          <span id={`${id}-label`} className="px-1 text-zinc-200">
            %RecycleBin%
          </span>
        </>
      ) : kind !== "folder" ? (
        <>
          <ChevronRight id={`${id}-label-sep`} className="size-3 shrink-0 text-zinc-600" aria-hidden="true" />
          <span id={`${id}-label`} className="px-1 text-zinc-200">
            {label}
          </span>
        </>
      ) : null}
      {segments.map((segment, index) => {
        const isArchiveRoot = archiveSplit !== null && index === segments.length - 1;
        const navPath = isArchiveRoot ? joinArchivePath(archiveSplit.archive, "") : segment.path;
        return (
          <span id={`${id}-part-${index}`} key={segment.path} className="flex shrink-0 items-center">
            <ChevronRight id={`${id}-sep-${index}`} className="size-3 shrink-0 text-zinc-600" aria-hidden="true" />
            <button
              id={`${id}-segment-${index}`}
              type="button"
              title={isArchiveRoot ? `${segment.path} (Archive)` : `${segment.path}\nDrag to move or copy this folder`}
              data-drop-path={isArchiveRoot ? undefined : segment.path}
              onPointerDown={(event) => {
                if (!isArchiveRoot) {
                  dragFolder(event, segment.path);
                }
              }}
              onClick={() => onNavigate(navPath)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onSegmentMenu(event, segment.path);
              }}
              className={
                index === segments.length - 1 && innerSegments.length === 0
                  ? "flex h-5 items-center gap-1 rounded px-1 text-zinc-100 hover:bg-zinc-800"
                  : "flex h-5 cursor-grab items-center gap-1 rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 active:cursor-grabbing"
              }
            >
              {isArchiveRoot ? <Archive id={`${id}-archive-icon`} className="size-3 text-amber-300" aria-hidden="true" /> : null}
              {segment.label}
            </button>
          </span>
        );
      })}
      {innerSegments.map((segment, index) => (
        <span id={`${id}-inner-part-${index}`} key={segment.path} className="flex shrink-0 items-center">
          <ChevronRight id={`${id}-inner-sep-${index}`} className="size-3 shrink-0 text-zinc-600" aria-hidden="true" />
          <button
            id={`${id}-inner-segment-${index}`}
            type="button"
            title={segment.path}
            onClick={() => onNavigate(segment.path)}
            className={
              index === innerSegments.length - 1
                ? "h-5 rounded px-1 text-sky-300 hover:bg-zinc-800"
                : "h-5 rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            }
          >
            {segment.label}
          </button>
        </span>
      ))}
    </div>
      <button
        id={`${id}-edit`}
        type="button"
        title="Edit path"
        aria-label="Edit path"
        onClick={() => onEditingChange(true)}
        className="mr-0.5 flex size-5 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
      >
        <Pencil id={`${id}-edit-icon`} className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
}
