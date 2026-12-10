import { Archive, ArrowRightLeft, Copy, GripVertical, Inbox, PencilRuler, Trash2, X } from "lucide-react";
import { beginPointerDrag, useDragSession, type DragOutEffect } from "../../lib/drag";
import { useExplorerActions } from "../../lib/explorer-actions";
import { activeTab, useExplorer } from "../../lib/explorer-store";
import { plural } from "../../lib/format";
import { iconKey } from "../../lib/icons";
import { isArchiveVirtualPath, nameOf, parentPath } from "../../lib/paths";
import { Button } from "../Button";
import { FileIcon } from "./FileIcon";

export function DropBasket() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const drag = useDragSession();
  const items = state.basket;
  const open = state.basketOpen;

  const activePane = state.session.activePane;
  const tab = activeTab(state.session.panes[activePane] ?? state.session.panes[0]);
  const targetFolder = tab.kind === "folder" && tab.path && !isArchiveVirtualPath(tab.path) ? tab.path : null;

  const draggingFiles = drag !== null && !drag.alias && !drag.group && drag.paths.length > 0 && !drag.paths.some(isArchiveVirtualPath);

  if (!open) {
    if (!draggingFiles) {
      return null;
    }
    return (
      <div
        id="drop-basket-catch"
        data-drop-basket=""
        className="fixed bottom-4 left-4 z-30 flex items-center gap-2 rounded-xl border-2 border-dashed border-sky-500/70 bg-zinc-900/95 px-4 py-3 text-xs font-medium text-sky-200 shadow-2xl backdrop-blur-md"
      >
        <Inbox id="drop-basket-catch-icon" className="size-4 text-sky-400" aria-hidden="true" />
        Drop here to stage in Basket
      </div>
    );
  }

  const dragAll = (event: React.PointerEvent<HTMLElement>) => {
    if (items.length === 0) {
      return;
    }
    beginPointerDrag(event, {
      paths: items,
      source: null,
      folders: false,
      iconKey: iconKey({ isDir: false, extension: "", path: items[0] }),
      onDrop: (request) => {
        if (request.target.kind === "folder") {
          void actions.transfer(request.paths, request.target.path, request.copy);
        } else if (request.target.kind === "recycle") {
          actions.remove(request.paths, false);
        } else if (request.target.kind === "favorites") {
          actions.addFavorites(request.paths, request.target.groupId, request.target.index);
        }
      },
      onDraggedOut: (effect: DragOutEffect) => {
        if (effect === "move") {
          dispatch({ type: "basketClear" });
        }
      },
    });
  };

  return (
    <aside
      id="drop-basket"
      data-drop-basket=""
      aria-label="Drop Basket"
      className="fixed bottom-4 left-4 z-30 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-zinc-700/90 bg-zinc-900/95 shadow-2xl shadow-black/50 backdrop-blur-md select-none"
    >
      <header id="drop-basket-header" className="flex h-9 items-center gap-2 border-b border-zinc-800 px-3">
        <Inbox id="drop-basket-icon" className="size-4 text-sky-400" aria-hidden="true" />
        <span id="drop-basket-title" className="text-xs font-semibold text-zinc-100">
          Drop Basket
        </span>
        <span id="drop-basket-count" className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400 tabular-nums">
          {items.length}
        </span>
        {items.length > 0 ? (
          <button
            id="drop-basket-drag-all"
            type="button"
            title="Drag all staged items to a folder or another app"
            onPointerDown={dragAll}
            className="ml-auto flex cursor-grab items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-800 active:cursor-grabbing"
          >
            <GripVertical id="drop-basket-drag-icon" className="size-3 text-zinc-400" aria-hidden="true" />
            Drag all
          </button>
        ) : (
          <span id="drop-basket-spacer" className="ml-auto" />
        )}
        <button
          id="drop-basket-close"
          type="button"
          title="Hide Drop Basket (Ctrl+Shift+B)"
          aria-label="Hide Drop Basket"
          onClick={() => dispatch({ type: "basketOpen", open: false })}
          className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X id="drop-basket-close-icon" className="size-3.5" aria-hidden="true" />
        </button>
      </header>

      <div id="drop-basket-list" className="max-h-56 min-h-20 overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <p id="drop-basket-empty" className="px-2 py-5 text-center text-xs text-zinc-500">
            Drag files or folders here from any pane or Windows Explorer to stage them.
          </p>
        ) : (
          items.map((path, index) => (
            <div
              id={`drop-basket-item-${index}`}
              key={path}
              className="group flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-zinc-800/70"
            >
              <FileIcon id={`drop-basket-item-${index}-icon`} iconKey={iconKey({ isDir: false, extension: "", path })} isDir={false} className="size-4 shrink-0" />
              <div id={`drop-basket-item-${index}-info`} className="min-w-0 flex-1">
                <p id={`drop-basket-item-${index}-name`} title={path} className="truncate font-medium text-zinc-200">
                  {nameOf(path)}
                </p>
                <p id={`drop-basket-item-${index}-parent`} className="truncate text-[10px] text-zinc-500">
                  {parentPath(path) ?? ""}
                </p>
              </div>
              <button
                id={`drop-basket-item-${index}-remove`}
                type="button"
                title="Remove from basket"
                aria-label={`Remove ${nameOf(path)}`}
                onClick={() => dispatch({ type: "basketRemove", path })}
                className="rounded p-0.5 text-zinc-500 opacity-0 group-hover:opacity-100 hover:bg-zinc-700 hover:text-zinc-100"
              >
                <X id={`drop-basket-item-${index}-remove-icon`} className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))
        )}
      </div>

      {items.length > 0 ? (
        <footer id="drop-basket-footer" className="flex flex-wrap items-center gap-1 border-t border-zinc-800 bg-zinc-950/60 p-2">
          <Button
            id="drop-basket-copy"
            variant="outline"
            size="sm"
            disabled={!targetFolder}
            title={targetFolder ? `Copy ${plural(items.length, "item")} to ${targetFolder}` : "Open a folder to copy here"}
            onClick={() => {
              if (targetFolder) {
                void actions.transfer(items, targetFolder, true, activePane);
              }
            }}
          >
            <Copy id="drop-basket-copy-icon" className="size-3" />
            Copy here
          </Button>
          <Button
            id="drop-basket-move"
            variant="outline"
            size="sm"
            disabled={!targetFolder}
            title={targetFolder ? `Move ${plural(items.length, "item")} to ${targetFolder}` : "Open a folder to move here"}
            onClick={() => {
              if (targetFolder) {
                void actions.transfer(items, targetFolder, false, activePane).then(() => dispatch({ type: "basketClear" }));
              }
            }}
          >
            <ArrowRightLeft id="drop-basket-move-icon" className="size-3" />
            Move here
          </Button>
          <Button
            id="drop-basket-zip"
            variant="ghost"
            size="sm"
            title="Compress staged items to ZIP"
            onClick={() => void actions.compressToZip(activePane, items)}
          >
            <Archive id="drop-basket-zip-icon" className="size-3" />
          </Button>
          <Button
            id="drop-basket-rename"
            variant="ghost"
            size="sm"
            title="Batch rename staged items"
            onClick={() => actions.batchRename(items)}
          >
            <PencilRuler id="drop-basket-rename-icon" className="size-3" />
          </Button>
          <Button
            id="drop-basket-clear"
            variant="ghost"
            size="sm"
            title="Clear basket"
            onClick={() => dispatch({ type: "basketClear" })}
            className="ml-auto text-zinc-400 hover:text-red-300"
          >
            <Trash2 id="drop-basket-clear-icon" className="size-3" />
          </Button>
        </footer>
      ) : null}
    </aside>
  );
}
