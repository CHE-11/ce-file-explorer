import { ChevronDown, ChevronLeft, ChevronRight, FolderPlus, RotateCw } from "lucide-react";
import type { MouseEvent } from "react";
import type { DriveInfo } from "../../../../types/storage";
import { cn } from "../../lib/cn";
import { useExplorerActions } from "../../lib/explorer-actions";
import { activeTab, useExplorer } from "../../lib/explorer-store";
import { samePath } from "../../lib/paths";
import { withoutPlacesGroup } from "../../lib/places-group";
import { useDrives } from "../../lib/use-places";
import { DriveItem } from "./DriveItem";
import { FavoriteGroup } from "./FavoriteGroup";

/** Left panel: drives and alias groups. Clicks open in the active pane. */
export function NavSidebar({ width, collapsed, onToggleCollapsed }: { width: number; collapsed: boolean; onToggleCollapsed: () => void }) {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const { drives, refreshing: drivesRefreshing, refresh: refreshDrives } = useDrives();
  const paneIndex = state.session.activePane;
  const tab = activeTab(state.session.panes[paneIndex] ?? state.session.panes[0]);
  const currentPath = tab.kind === "folder" ? tab.path : null;

  const open = (path: string, newTab: boolean) => {
    if (newTab) {
      actions.openInNewTab(paneIndex, path);
    } else {
      actions.openFolder(paneIndex, path);
    }
  };

  const menu = (event: MouseEvent<HTMLElement>, path: string, favorite?: { groupId: string; itemId: string | null }, drive?: DriveInfo) => {
    event.preventDefault();
    event.stopPropagation();
    dispatch({
      type: "contextMenu",
      menu: { x: event.clientX, y: event.clientY, pane: paneIndex, folder: null, paths: path ? [path] : [], source: "sidebar", favorite, drive },
    });
  };

  const rename = state.sidebarRename;
  const drivesCollapsed = state.settings.drivesCollapsed === true;
  const groups = withoutPlacesGroup(state.settings.favoriteGroups).filter((group) => !(group.id === "favorites" && group.items.length === 0));

  const groupView = (group: (typeof groups)[number]) => (
    <FavoriteGroup
      key={group.id}
      orderIndex={Math.max(0, groups.findIndex((each) => each.id === group.id))}
      group={group}
      labeled={group.id !== "favorites"}
      currentPath={currentPath}
      currentPlace={tab.kind === "this-pc" || tab.kind === "recycle-bin" ? tab.kind : null}
      renamingGroup={rename?.groupId === group.id && rename.itemId === null}
      renamingItem={rename?.groupId === group.id ? rename.itemId : null}
      onToggle={() => actions.toggleGroup(group.id)}
      onOpen={open}
      onGroupMenu={(event) => menu(event, "", { groupId: group.id, itemId: null })}
      onItemMenu={(event, item) => menu(event, item.path, { groupId: group.id, itemId: item.id })}
      onRenameGroup={(name) => {
        dispatch({ type: "sidebarRename", target: null });
        if (name !== null) {
          actions.renameGroup(group.id, name);
        }
      }}
      onRenameItem={(item, label) => {
        dispatch({ type: "sidebarRename", target: null });
        if (label !== null) {
          actions.renameFavorite(group.id, item.id, label);
        }
      }}
      onNewAlias={() => actions.startAlias("", group.id)}
    />
  );

  return (
    <nav id="app-sidebar" aria-label="Sidebar" style={{ width: collapsed ? 36 : width }} className="flex h-full min-h-0 shrink-0 flex-col bg-zinc-900/60 select-none">
      {collapsed ? <div id="nav-scroll" className="min-h-0 flex-1" /> : (
      <div id="nav-scroll" className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        <div id="nav-drives-section" style={{ marginBottom: "var(--sidebar-group-gap, 8px)" }}>
          <div id="nav-drives-header" className="flex h-6 items-center gap-1 rounded-md px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            <button
              id="nav-drives-toggle"
              type="button"
              aria-expanded={!drivesCollapsed}
              title={drivesCollapsed ? "Expand drives" : "Collapse drives"}
              onClick={() => actions.toggleDrives()}
              className="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-zinc-300"
            >
              {drivesCollapsed ? (
                <ChevronRight id="nav-drives-chevron" className="size-3 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown id="nav-drives-chevron" className="size-3 shrink-0" aria-hidden="true" />
              )}
              <span id="nav-drives-title">Drives</span>
            </button>
            {drivesCollapsed ? (
              <span id="nav-drives-count" className="text-[10px] font-normal text-zinc-600 normal-case">
                {drives.length}
              </span>
            ) : null}
            <button
              id="nav-drives-refresh"
              type="button"
              title="Refresh drives"
              aria-label="Refresh drives"
              disabled={drivesRefreshing}
              onClick={() => void refreshDrives()}
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-60"
            >
              <RotateCw id="nav-drives-refresh-icon" className={cn("size-3.5", drivesRefreshing && "animate-spin")} aria-hidden="true" />
            </button>
          </div>
          {drivesCollapsed ? null : (
            <div id="nav-drives" className="flex flex-col gap-0.5">
              {drives.map((drive) => (
                <DriveItem
                  key={drive.letter}
                  drive={drive}
                  current={currentPath !== null && samePath(currentPath, `${drive.letter.slice(0, 2)}\\`)}
                  onOpen={open}
                  onContextMenu={(event, path) => menu(event, path, undefined, drive)}
                />
              ))}
            </div>
          )}
        </div>

        {groups.map((group) => groupView(group))}
        <div id="nav-groups-end" data-group-insert="" className="relative h-2">
          <span id="nav-groups-end-line" className="alias-insert-line pointer-events-none absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-sky-400" />
        </div>
      </div>
      )}
      <div id="nav-footer" className={cn("flex shrink-0 items-center gap-0.5 border-t border-zinc-800 py-1", collapsed ? "justify-center px-0.5" : "px-1.5")}>
        {collapsed ? null : (
          <button
            id="nav-add-group"
            type="button"
            onClick={() => actions.addGroup("New group")}
            className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
          >
            <FolderPlus id="nav-add-group-icon" className="size-3.5 shrink-0" aria-hidden="true" />
            <span id="nav-add-group-label" className="truncate">New group</span>
          </button>
        )}
        <button
          id="nav-sidebar-collapse"
          type="button"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-pressed={collapsed}
          onClick={onToggleCollapsed}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
        >
          {collapsed ? (
            <ChevronRight id="nav-sidebar-collapse-icon" className="size-4" aria-hidden="true" />
          ) : (
            <ChevronLeft id="nav-sidebar-collapse-icon" className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </nav>
  );
}
