import { ChevronDown, ChevronRight, Ellipsis, Monitor, Trash2 } from "lucide-react";
import type { MouseEvent, PointerEvent } from "react";
import type { FavoriteGroup as FavoriteGroupData, FavoriteItem } from "../../../../types/app";
import { cn } from "../../lib/cn";
import { beginPointerDrag } from "../../lib/drag";
import { iconKey } from "../../lib/icons";
import { useExplorerActions } from "../../lib/explorer-actions";
import { isPlacePath, isRecycleBinPath, isThisPcPath, nameOf, placeLabel, samePath } from "../../lib/paths";
import { sidebarIcon } from "../../lib/sidebar-icons";
import { FileIcon } from "./FileIcon";
import { InlineRename } from "./InlineRename";
import { SidebarGlyph } from "./SidebarGlyph";

type FavoriteGroupProps = {
  group: FavoriteGroupData;
  currentPath: string | null;
  /** The open tab when it is This PC or the Recycle Bin, so a place alias can show as current. */
  currentPlace: "this-pc" | "recycle-bin" | null;
  renamingGroup: boolean;
  renamingItem: string | null;
  onToggle: () => void;
  onOpen: (path: string, newTab: boolean) => void;
  onGroupMenu: (event: MouseEvent<HTMLElement>) => void;
  onItemMenu: (event: MouseEvent<HTMLElement>, item: FavoriteItem) => void;
  onRenameGroup: (name: string | null) => void;
  onRenameItem: (item: FavoriteItem, label: string | null) => void;
  onNewAlias: () => void;
  /** The built-in Favorites group shows its folders with no heading. */
  labeled?: boolean;
  /** Index in the saved group list, used when dragging the group. */
  orderIndex: number;
};

/** A named, collapsible list of folder aliases. Drag a row to reorder it or move it to another group. Drop a folder on the name or between rows to add it there. */
export function FavoriteGroup({
  group,
  currentPath,
  currentPlace,
  renamingGroup,
  renamingItem,
  onToggle,
  onOpen,
  onGroupMenu,
  onItemMenu,
  onRenameGroup,
  onRenameItem,
  onNewAlias,
  labeled = true,
  orderIndex,
}: FavoriteGroupProps) {
  const actions = useExplorerActions();
  const id = `nav-group-${group.id}`;
  const showItems = !labeled || !group.collapsed;

  const dragItem = (event: PointerEvent<HTMLElement>, item: FavoriteItem, index: number) => {
    if (renamingItem === item.id) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest("input, textarea")) {
      return;
    }
    beginPointerDrag(event, {
      paths: [item.path],
      source: null,
      folders: !isPlacePath(item.path),
      iconKey: isPlacePath(item.path) ? null : iconKey({ isDir: true, extension: "", path: item.path }),
      glyph: sidebarIcon(item.icon)?.id ?? null,
      alias: { groupId: group.id, itemId: item.id, index },
      onDrop: (request) => {
        if (request.target.kind !== "favorites") {
          return;
        }
        let toIndex = request.target.index;
        if (request.target.groupId === group.id && index < toIndex) {
          toIndex -= 1;
        }
        actions.moveFavorite(group.id, item.id, request.target.groupId, toIndex);
      },
    });
  };

  const dragGroup = (event: PointerEvent<HTMLElement>) => {
    if (!labeled || renamingGroup) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && (target.closest("input, textarea") || target.closest(`#${id}-menu`))) {
      return;
    }
    beginPointerDrag(event, {
      paths: [],
      source: null,
      folders: false,
      iconKey: null,
      group: { groupId: group.id, index: orderIndex, name: group.name },
      onDrop: (request) => {
        if (request.target.kind !== "groupOrder") {
          return;
        }
        let toIndex = request.target.index;
        if (orderIndex < toIndex) {
          toIndex -= 1;
        }
        actions.moveGroup(group.id, toIndex);
      },
    });
  };

  return (
    <div
      id={id}
      data-sidebar-group={group.id}
      data-sidebar-group-index={orderIndex}
      data-group-insert=""
      style={{ marginBottom: "var(--sidebar-group-gap, 8px)" }}
      className="relative"
    >
      <span id={`${id}-group-line`} className="alias-insert-line pointer-events-none absolute inset-x-2 top-0 z-20 h-0.5 rounded-full bg-sky-400" />
      {labeled ? (
      <div
        id={`${id}-header`}
        data-drop-favorites={group.id}
        data-drop-favorites-index={0}
        onPointerDown={dragGroup}
        onContextMenu={onGroupMenu}
        className="relative flex h-6 items-center gap-1 rounded-md px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase"
      >
        <button
          id={`${id}-toggle`}
          type="button"
          aria-expanded={!group.collapsed}
          title={group.collapsed ? "Expand" : "Collapse"}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-zinc-300"
        >
          {group.collapsed ? (
            <ChevronRight id={`${id}-chevron`} className="size-3 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown id={`${id}-chevron`} className="size-3 shrink-0" aria-hidden="true" />
          )}
          {renamingGroup ? null : (
            <span id={`${id}-name`} className="truncate">
              {group.name}
            </span>
          )}
        </button>
        {renamingGroup ? (
          <InlineRename
            id={`${id}-rename`}
            name={group.name}
            isDir
            onCommit={(name) => onRenameGroup(name)}
            onCancel={() => onRenameGroup(null)}
            className="text-xs normal-case"
          />
        ) : null}
        {group.collapsed && group.items.length > 0 ? (
          <span id={`${id}-count`} className="text-[10px] font-normal text-zinc-600 normal-case">
            {group.items.length}
          </span>
        ) : null}
        <button
          id={`${id}-menu`}
          type="button"
          title={`${group.name} menu`}
          aria-label={`${group.name} menu`}
          onClick={onGroupMenu}
          className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <Ellipsis id={`${id}-menu-icon`} className="size-4" aria-hidden="true" />
        </button>
        <span id={`${id}-drop-line`} className="alias-insert-line pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-sky-400" />
      </div>
      ) : null}
      {showItems ? (
        <div id={`${id}-items`} role="list">
          {group.items.length === 0 ? (
            <button
              id={`${id}-insert-0`}
              type="button"
              data-drop-favorites={group.id}
              data-drop-favorites-index={0}
              onClick={onNewAlias}
              className="alias-drop-box mx-2 my-1 flex min-h-14 items-center justify-center rounded-md border border-dashed border-zinc-600 px-2 py-2 text-center text-xs text-zinc-500 hover:border-zinc-400 hover:text-zinc-300"
            >
              Click to Add or Drop Folder here
            </button>
          ) : null}
          {group.items.map((item, index) => {
            const itemId = `${id}-item-${item.id}`;
            const place = isThisPcPath(item.path) ? "this-pc" : isRecycleBinPath(item.path) ? "recycle-bin" : null;
            const current = place ? currentPlace === place : currentPath !== null && samePath(currentPath, item.path);
            const shown = place ? placeLabel(item.path) : nameOf(item.path);
            return (
              <div
                id={itemId}
                key={item.id}
                role="listitem"
                title={item.label === shown ? item.path : `${item.label} — ${item.path}`}
                data-drop-path={place ? undefined : item.path}
                data-drop-recycle={place === "recycle-bin" ? "" : undefined}
                data-alias-group={group.id}
                data-alias-index={index}
                aria-current={current ? "location" : undefined}
                onPointerDown={(event) => dragItem(event, item, index)}
                onClick={() => onOpen(item.path, false)}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    onOpen(item.path, true);
                  }
                }}
                onContextMenu={(event) => onItemMenu(event, item)}
                className={cn(
                  "relative flex h-7 cursor-default items-center gap-2 rounded-md px-2 text-sm",
                  current ? "bg-zinc-800 text-zinc-100" : "text-zinc-300 hover:bg-zinc-800/60",
                )}
              >
                <AliasInsert id={`${id}-insert-${index}`} groupId={group.id} index={index} className="absolute -top-1 right-0 left-0 z-20 h-2" />
                <SidebarGlyph id={`${itemId}-icon`} icon={item.icon}>
                  {place === "this-pc" ? (
                    <Monitor id={`${itemId}-icon`} className="size-4 shrink-0 text-sky-400" aria-hidden="true" />
                  ) : place === "recycle-bin" ? (
                    <Trash2 id={`${itemId}-icon`} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
                  ) : (
                    <FileIcon id={`${itemId}-icon`} iconKey={iconKey({ isDir: true, extension: "", path: item.path })} isDir />
                  )}
                </SidebarGlyph>
                {renamingItem === item.id ? (
                  <InlineRename
                    id={`${itemId}-rename`}
                    name={item.label}
                    isDir
                    onCommit={(label) => onRenameItem(item, label)}
                    onCancel={() => onRenameItem(item, null)}
                  />
                ) : (
                  <span id={`${itemId}-label`} className="truncate">
                    {item.label}
                  </span>
                )}
              </div>
            );
          })}
          {group.items.length > 0 ? (
            <AliasInsert
              id={`${id}-insert-${group.items.length}`}
              groupId={group.id}
              index={group.items.length}
              className="relative z-20 h-2"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The gap where a dropped folder becomes an alias. A line appears on the gap under the pointer. */
function AliasInsert({ id, groupId, index, className }: { id: string; groupId: string; index: number; className: string }) {
  return (
    <div id={id} data-drop-favorites={groupId} data-drop-favorites-index={index} className={className}>
      <span id={`${id}-line`} className="alias-insert-line pointer-events-none absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-sky-400" />
    </div>
  );
}
