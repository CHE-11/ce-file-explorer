import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpToLine,
  Check,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Eye,
  FilePlus,
  Filter,
  Flame,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  FolderSymlink,
  Image as ImageIcon,
  Inbox,
  Info,
  LayoutGrid,
  List,
  MoreHorizontal,
  Palette,
  PanelRight,
  Pencil,
  PencilRuler,
  RotateCw,
  Scissors,
  SquareMousePointer,
  SquareTerminal,
  StarOff,
  Trash2,
  Unplug,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import type { SevenZipAction } from "../../../../types/explorer";
import type { ContextMenuEntry, ContextMenuMode } from "../../../../types/app";
import { builtinCommand, expandScript } from "../../lib/context-menu";
import { IMAGE_EXTENSIONS } from "../../lib/entries";
import { useExplorerActions } from "../../lib/explorer-actions";
import { activeTab, useExplorer, type ContextMenuState } from "../../lib/explorer-store";
import { cn } from "../../lib/cn";
import { isArchiveFile, isArchiveVirtualPath, isPlacePath, nameOf, parentPath, pathKey, placeLabel } from "../../lib/paths";
import { useIcon } from "../../lib/icons";
import { shellEject, shellRunProgram, shellRunScript } from "../../lib/shell-client";
import { focusPane } from "./Pane";
import { SidebarIconMenu } from "./SidebarIconMenu";

// 7-Zip reads more formats than the explorer's built-in archive viewer.
const SEVEN_ZIP_ARCHIVE = /\.(7z|zip|zipx|rar|tar|gz|tgz|bz2|tbz2?|xz|txz|lzma|zst|cab|iso|wim|arj|lzh|cpio|deb|rpm|jar|apk|dmg|vhdx?|xar)$/i;

type MenuPage = "menu" | "icons" | "seven-zip";

type Item =
  | {
      kind: "item";
      id: string;
      label: string;
      icon?: ComponentType<{ id?: string; className?: string }>;
      /** A program path whose shell icon replaces `icon` when Windows has one. */
      iconPath?: string;
      shortcut?: string;
      checked?: boolean;
      danger?: boolean;
      /** Opens another page of this menu instead of running. */
      submenu?: MenuPage;
      children?: Item[];
      run: () => void;
    }
  | { kind: "separator"; id: string };

function item(id: string, label: string, run: () => void, extra: Partial<Extract<Item, { kind: "item" }>> = {}): Item {
  const command = builtinCommand(id);
  const icon = command && !command.toggle ? command.icon : undefined;
  return { kind: "item", id, label, run, icon, ...extra };
}

/** Which saved menu applies to what was right-clicked. */
function menuMode(menu: ContextMenuState, paths: string[], singleFolder: string | null): ContextMenuMode {
  if (paths.length === 0) {
    return "folder";
  }
  if (menu.source === "sidebar") {
    return "sidebar";
  }
  if (paths.length > 1) {
    return "multiple";
  }
  return singleFolder ? "folder" : "file";
}

function separator(id: string): Item {
  return { kind: "separator", id };
}

export function ContextMenu() {
  const { state, dispatch } = useExplorer();
  const menu = state.contextMenu;
  if (!menu) {
    return null;
  }
  return <MenuBody key={`${menu.x}:${menu.y}:${menu.paths.join("|")}`} menu={menu} close={() => dispatch({ type: "contextMenu", menu: null })} />;
}

function MenuBody({ menu, close }: { menu: ContextMenuState; close: () => void }) {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const panel = useRef<HTMLDivElement>(null);
  const pageRef = useRef<MenuPage>("menu");
  const [page, setPage] = useState<MenuPage>("menu");
  const [position, setPosition] = useState({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) {
      return;
    }
    const rect = element.getBoundingClientRect();
    setPosition({
      left: Math.max(4, Math.min(menu.x, window.innerWidth - rect.width - 4)),
      top: Math.max(4, Math.min(menu.y, window.innerHeight - rect.height - 4)),
    });
    const previous = pageRef.current;
    pageRef.current = page;
    const focus =
      page === "icons"
        ? (element.querySelector<HTMLButtonElement>("[aria-checked='true']") ?? element.querySelector<HTMLButtonElement>("button"))
        : previous !== "menu" && page === "menu"
          ? element.querySelector<HTMLButtonElement>(previous === "icons" ? "#context-menu-fav-icon" : "#context-menu-seven-zip")
          : element.querySelector<HTMLButtonElement>("button");
    focus?.focus({ preventScroll: true });
  }, [menu.x, menu.y, page]);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) {
        close();
      }
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (pageRef.current !== "menu") {
          setPage("menu");
          return;
        }
        close();
        focusPane(menu.pane);
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [close, menu.pane]);

  const root = buildItems(menu, state, actions, dispatch);
  const sevenZip = root.find((entry) => entry.id === "seven-zip");
  const items = page === "seven-zip" && sevenZip?.kind === "item"
    ? [item("back", "7-Zip", () => undefined, { icon: ArrowLeft, submenu: "menu" }), separator("back-sep"), ...(sevenZip.children ?? [])]
    : root;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    }
    if (event.key === "ArrowRight" && page === "menu" && buttons[index]?.hasAttribute("aria-haspopup")) {
      event.preventDefault();
      buttons[index].click();
    }
    if (event.key === "ArrowLeft" && page !== "menu") {
      event.preventDefault();
      setPage("menu");
    }
  };

  return (
    <div
      id="context-menu"
      ref={panel}
      role="menu"
      style={position}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-50 max-h-[90vh] min-w-56 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl select-none"
    >
      {page === "icons" && menu.favorite?.itemId ? (
        <SidebarIconMenu
          path={menu.paths[0] ?? ""}
          icon={
            state.settings.favoriteGroups
              .find((group) => group.id === menu.favorite?.groupId)
              ?.items.find((entry) => entry.id === menu.favorite?.itemId)?.icon
          }
          onBack={() => setPage("menu")}
          onPick={(icon) => {
            const favorite = menu.favorite;
            if (favorite?.itemId) {
              actions.setFavoriteIcon(favorite.groupId, favorite.itemId, icon);
            }
            close();
            focusPane(menu.pane);
          }}
        />
      ) : (
        items.map((entry, index) => {
          if (entry.kind === "separator") {
            return index === 0 || items[index - 1]?.kind === "separator" ? null : (
              <div id={`context-menu-${entry.id}`} key={entry.id} role="separator" className="my-1 h-px bg-zinc-800" />
            );
          }
          return (
            <MenuButton
              key={entry.id}
              entry={entry}
              onClick={() => {
                if (entry.submenu) {
                  setPage(entry.submenu);
                  return;
                }
                close();
                focusPane(menu.pane);
                entry.run();
              }}
            />
          );
        })
      )}
    </div>
  );
}

function MenuButton({ entry, onClick }: { entry: Extract<Item, { kind: "item" }>; onClick: () => void }) {
  const Icon = entry.icon;
  const shell = useIcon(entry.iconPath || null);
  return (
    <button
      id={`context-menu-${entry.id}`}
      type="button"
      role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={entry.checked}
      aria-haspopup={entry.submenu && entry.submenu !== "menu" ? "menu" : undefined}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1 text-left outline-none hover:bg-zinc-800 focus:bg-zinc-800",
        entry.danger ? "text-red-300" : "text-zinc-200",
      )}
    >
      <span id={`context-menu-${entry.id}-icon-wrap`} className="flex size-4 shrink-0 items-center justify-center text-zinc-400">
        {entry.checked ? (
          <Check id={`context-menu-${entry.id}-check`} className="size-3.5 text-sky-400" />
        ) : shell ? (
          <img id={`context-menu-${entry.id}-icon`} src={shell} alt="" className="size-3.5 object-contain" />
        ) : Icon ? (
          <Icon id={`context-menu-${entry.id}-icon`} className="size-3.5" />
        ) : null}
      </span>
      <span id={`context-menu-${entry.id}-label`} className="flex-1 truncate">
        {entry.label}
      </span>
      {entry.submenu && entry.submenu !== "menu" ? (
        <ChevronRight id={`context-menu-${entry.id}-chevron`} className="size-3.5 text-zinc-500" aria-hidden="true" />
      ) : entry.shortcut ? (
        <span id={`context-menu-${entry.id}-shortcut`} className="pl-4 text-xs text-zinc-500">
          {entry.shortcut}
        </span>
      ) : null}
    </button>
  );
}

function buildItems(
  menu: ContextMenuState,
  state: ReturnType<typeof useExplorer>["state"],
  actions: ReturnType<typeof useExplorerActions>,
  dispatch: ReturnType<typeof useExplorer>["dispatch"],
): Item[] {
  const pane = menu.pane;
  const paths = menu.paths;
  const tab = activeTab(state.session.panes[pane] ?? state.session.panes[0]);
  const listing = state.tabs[tab.id]?.listing;
  const byKey = new Map((listing?.entries ?? []).map((entry) => [pathKey(entry.path), entry]));
  const isDir = (path: string) => {
    if (menu.source === "sidebar" || menu.folder === null) {
      return true;
    }
    const known = byKey.get(pathKey(path));
    return known ? known.isDir : menu.folders === true;
  };
  const single = paths.length === 1 ? paths[0] : null;
  const place = single !== null && isPlacePath(single);
  const singleFolder = single && isDir(single) && !place ? single : null;
  const allFolders = paths.length > 0 && paths.every(isDir);
  const multiplePanes = state.session.panes.length > 1;
  const favorite = menu.favorite;
  const groups = state.settings.favoriteGroups;

  if (favorite && favorite.itemId === null) {
    const entries = [
      item("group-rename", "Rename group", () => dispatch({ type: "sidebarRename", target: { groupId: favorite.groupId, itemId: null } }), { icon: Pencil }),
      item("group-alias", "New alias…", () => actions.startAlias("", favorite.groupId), { icon: FolderSymlink }),
    ];
    if (tab.kind === "folder" && tab.path) {
      const folder = tab.path;
      entries.splice(
        1,
        0,
        item("group-add-current", "Add current folder to group", () => actions.addFavorites([folder], favorite.groupId), { icon: FolderPlus }),
      );
    }
    const index = groups.findIndex((group) => group.id === favorite.groupId);
    const canUp = index > 0;
    const canDown = index >= 0 && index < groups.length - 1;
    if (canUp) {
      entries.push(item("group-up", "Move up", () => actions.moveGroup(favorite.groupId, index - 1), { icon: ArrowUp }));
    }
    if (canDown) {
      entries.push(item("group-down", "Move down", () => actions.moveGroup(favorite.groupId, index + 1), { icon: ArrowDown }));
    }
    if (canUp) {
      entries.push(item("group-top", "Move to top", () => actions.moveGroup(favorite.groupId, 0), { icon: ArrowUpToLine }));
    }
    if (canDown) {
      entries.push(item("group-bottom", "Move to bottom", () => actions.moveGroup(favorite.groupId, groups.length - 1), { icon: ArrowDownToLine }));
    }
    entries.push(separator("group-sep"), item("group-delete", "Delete group", () => actions.removeGroup(favorite.groupId), { icon: Trash2, danger: true }));
    return entries;
  }

  const items: Item[] = [];
  if (paths.length > 0) {
    items.push(
      item(
        "open",
        "Open",
        () => {
          if (single && isDir(single)) {
            actions.openFolder(pane, single);
          } else {
            void actions.openPaths(pane, paths.map((path) => ({ path, isDir: isDir(path) })));
          }
        },
        { icon: FolderOpen, shortcut: "Enter" },
      ),
    );
    if (single && menu.source === "pane" && !isDir(single) && !isArchiveVirtualPath(single) && /\.lnk$/i.test(single)) {
      items.push(item("open-shortcut-location", "Open Shortcut Location", () => void actions.openShortcutLocation(pane, single), { icon: FolderSearch }));
    }
    if (single && (singleFolder || place)) {
      const target = single;
      items.push(item("open-tab", "Open in new tab", () => actions.openInNewTab(pane, target), { icon: PanelRight, shortcut: "Ctrl+Enter" }));
      items.push(item("open-other", "Open in other pane", () => actions.openInOtherPane(pane, target), { icon: ArrowRightLeft }));
    }
    if (single && menu.source === "pane" && !place) {
      items.push(
        item(
          "quick-look",
          "Quick Look",
          () => {
            dispatch({ type: "select", tabId: tab.id, selected: [single], focused: single, anchor: single });
            dispatch({ type: "quickLook", pane });
          },
          { icon: Eye, shortcut: "Space" },
        ),
      );
    }
    if (single && menu.source === "sidebar" && menu.removable) {
      items.push(separator("drive-sep"));
      items.push(item("eject", "Eject", () => void shellEject(single), { icon: Unplug }));
    }
    if (single && !isDir(single)) {
      items.push(item("open-with", "Open with…", () => void actions.openWith(single), { icon: ExternalLink }));
    }

    if (favorite?.itemId) {
      const itemId = favorite.itemId;
      items.push(separator("fav-sep"));
      items.push(item("fav-rename", "Rename alias", () => dispatch({ type: "sidebarRename", target: { groupId: favorite.groupId, itemId } }), { icon: Pencil }));
      items.push(item("fav-icon", "Change icon", () => undefined, { icon: Palette, submenu: "icons" }));
      const group = groups.find((each) => each.id === favorite.groupId);
      const position = group?.items.findIndex((each) => each.id === itemId) ?? -1;
      if (group && position > 0) {
        items.push(item("fav-up", "Move up", () => actions.moveFavorite(group.id, itemId, group.id, position - 1)));
      }
      if (group && position >= 0 && position < group.items.length - 1) {
        items.push(item("fav-down", "Move down", () => actions.moveFavorite(group.id, itemId, group.id, position + 1)));
      }
      for (const other of groups.filter((each) => each.id !== favorite.groupId)) {
        items.push(item(`fav-move-${other.id}`, `Move to ${other.name}`, () => actions.moveFavorite(favorite.groupId, itemId, other.id, other.items.length)));
      }
      items.push(item("fav-remove", "Remove alias", () => actions.removeFavorite(favorite.groupId, itemId), { icon: StarOff }));
    }

    if (menu.source === "pane" && menu.folder) {
      const hasReal = paths.some((p) => !isArchiveVirtualPath(p));
      const imagePaths = paths.filter((p) => {
        if (isDir(p) || isArchiveVirtualPath(p)) {
          return false;
        }
        const dot = p.lastIndexOf(".");
        return dot >= 0 && IMAGE_EXTENSIONS.has(p.slice(dot + 1).toLowerCase());
      });
      const archivePaths = paths.filter((p) => !isDir(p) && isArchiveFile(p));

      items.push(separator("clip-sep"));
      items.push(item("cut", "Cut", () => void actions.copyToClipboard(paths, true), { icon: Scissors, shortcut: "Ctrl+X" }));
      items.push(item("copy", "Copy", () => void actions.copyToClipboard(paths, false), { icon: Copy, shortcut: "Ctrl+C" }));
      if (singleFolder) {
        items.push(item("paste-into", "Paste into folder", () => void actions.paste(pane, singleFolder), { icon: ClipboardPaste }));
      }
      if (multiplePanes) {
        items.push(item("copy-other", "Copy to other pane", () => actions.copyToOtherPane(pane, false, paths), { icon: Copy }));
        items.push(item("move-other", "Move to other pane", () => actions.copyToOtherPane(pane, true, paths), { icon: ArrowRightLeft }));
      }
      if (hasReal) {
        items.push(item("add-to-basket", "Add to Drop Basket", () => dispatch({ type: "basketAdd", paths }), { icon: Inbox }));
      }
      if (imagePaths.length > 0) {
        items.push(separator("img-sep"));
        items.push(item("image-to-webp", "Convert to WebP", () => void actions.convertImages({ paths: imagePaths, format: "webp" }), { icon: ImageIcon }));
        items.push(item("image-to-png", "Convert to PNG", () => void actions.convertImages({ paths: imagePaths, format: "png" }), { icon: ImageIcon }));
        items.push(item("image-to-jpg", "Convert to JPG", () => void actions.convertImages({ paths: imagePaths, format: "jpg", quality: 88 }), { icon: ImageIcon }));
        items.push(item("image-resize", "Convert / Resize image…", () => actions.openImageConvert(imagePaths, "keep"), { icon: ImageIcon }));
      }
      if (paths.every((path) => !isPlacePath(path) && !isArchiveVirtualPath(path) && parentPath(path))) {
        const children: Item[] = [];
        const add = (action: SevenZipAction, label: string) =>
          children.push(item(`seven-zip-${action}`, label, () => void actions.sevenZip(action, paths), { icon: Archive }));
        if (paths.every((path) => !isDir(path) && SEVEN_ZIP_ARCHIVE.test(path))) {
          if (single) {
            add("open", "Open archive");
            add("extract", "Extract files…");
          }
          add("here", "Extract here");
          add("folder", single ? "Extract to named folder" : "Extract each to its own folder");
          add("test", single ? "Test archive" : "Test archives");
          children.push(separator("seven-zip-sep"));
        }
        add("add", "Add to archive…");
        add("sevenZip", "Compress to .7z");
        add("zip", "Compress to .zip");
        items.push(item("seven-zip", "7-Zip", () => undefined, { submenu: "seven-zip", children }));
      }
      if (archivePaths.length > 0) {
        items.push(separator("arch-sep"));
        items.push(
          item(
            "extract-smart",
            "Extract here (smart)",
            () => {
              for (const arch of archivePaths) {
                void actions.extractSmart(pane, arch, false);
              }
            },
            { icon: Archive },
          ),
        );
        items.push(
          item(
            "extract-to-folder",
            "Extract to folder",
            () => {
              for (const arch of archivePaths) {
                void actions.extractSmart(pane, arch, true);
              }
            },
            { icon: Archive },
          ),
        );
      }
      if (hasReal) {
        items.push(item("compress-zip", "Compress to ZIP", () => void actions.compressToZip(pane, paths), { icon: Archive }));
      }
      items.push(separator("edit-sep"));
      if (single) {
        const target = single;
        items.push(
          item(
            "rename",
            "Rename",
            () => {
              const parent = parentPath(target);
              if (menu.folders && parent && !byKey.has(pathKey(target))) {
                dispatch({ type: "navigate", pane, location: { kind: "folder", path: parent }, select: target, rename: true });
                return;
              }
              actions.startRename(pane);
            },
            { icon: Pencil, shortcut: "F2" },
          ),
        );
      }
      items.push(item("batch-rename", "Batch rename…", () => actions.batchRename(paths), { icon: PencilRuler, shortcut: paths.length > 1 ? "F2" : undefined }));
      items.push(item("delete", "Delete", () => actions.remove(paths, false), { icon: Trash2, shortcut: "Del", danger: true }));
      items.push(item("delete-permanent", "Delete permanently", () => actions.remove(paths, true), { icon: X, shortcut: "Shift+Del", danger: true }));
      items.push(
        item("bleach", paths.length > 1 ? `BleachBit shred ${paths.length} items…` : "BleachBit shred…", () => actions.bleach(paths), {
          icon: Flame,
          shortcut: "Ctrl+Shift+Del",
          danger: true,
        }),
      );
    }

    items.push(separator("tools-sep"));
    if (single && menu.source === "pane" && !place && !isArchiveVirtualPath(single)) {
      const target = single;
      items.push(item("create-shortcut", "Create Shortcut", () => void actions.createShortcutFor(pane, [target], "beside")));
      items.push(item("create-shortcut-desktop", "Create Shortcut on Desktop", () => void actions.createShortcutFor(pane, [target], "desktop")));
    }
    if (allFolders && !favorite) {
      if (paths.length === 1) {
        items.push(item("alias", "Create alias…", () => actions.startAlias(paths[0]), { icon: FolderSymlink }));
      } else {
        items.push(item("aliases", `Create aliases for ${paths.length} folders`, () => actions.addFavorites(paths), { icon: FolderSymlink }));
      }
    }
    items.push(
      item("copy-path", paths.length === 1 ? "Copy path" : "Copy paths", () => void actions.copyText(paths.join("\r\n"), paths.length === 1 ? "path" : "paths"), {
        icon: ClipboardCopy,
        shortcut: "Ctrl+Shift+C",
      }),
    );
    if (paths.length > 1) {
      items.push(item("copy-names", "Copy names", () => void actions.copyText(paths.map(placeLabel).join("\r\n"), "names"), { icon: ClipboardCopy }));
    }
    if (single) {
      items.push(item("copy-name", "Copy name", () => void actions.copyText(place ? placeLabel(single) : nameOf(single), "name"), { icon: ClipboardCopy }));
    }
    if (singleFolder) {
      items.push(item("terminal", "Open in Terminal", () => void actions.terminal(singleFolder), { icon: SquareTerminal }));
      items.push(item("search-here", "Deep Search here", () => actions.openSearch(pane, singleFolder), { icon: FolderSearch }));
    }
    if (single && !place) {
      items.push(item("reveal", "Show in File Explorer", () => void actions.reveal(single), { icon: ExternalLink }));
    }
    if (!place) {
      items.push(separator("props-sep"));
      items.push(item("properties", "Properties", () => void actions.properties(paths), { icon: Info, shortcut: "Alt+Enter" }));
      const parent = single ? parentPath(single) : paths.length > 0 ? parentPath(paths[0]) : null;
      const nativeFolder = menu.folder ?? parent;
      if (nativeFolder && (single ? parentPath(single) : true)) {
        items.push(item("more", "More options", () => void actions.nativeMenu(pane, nativeFolder, paths), { icon: MoreHorizontal }));
      }
    }
    const config = state.settings.contextMenus[menuMode(menu, paths, singleFolder)];
    return arrangeMenu(items, config, customRows(menu, config, actions));
  }

  const folder = menu.folder;
  if (!folder) {
    return [item("refresh", "Refresh", () => actions.refresh(pane), { icon: RotateCw, shortcut: "F5" })];
  }
  const settings = state.settings;
  items.push(item("new-folder", "New folder", () => void actions.createNew(pane, "folder"), { icon: FolderPlus, shortcut: "Ctrl+Shift+N" }));
  items.push(item("new-file", "New text file", () => void actions.createNew(pane, "file"), { icon: FilePlus }));
  items.push(separator("clip-sep"));
  items.push(item("paste-into", "Paste", () => void actions.paste(pane), { icon: ClipboardPaste, shortcut: "Ctrl+V" }));
  items.push(separator("view-sep"));
  items.push(item("refresh", "Refresh", () => actions.refresh(pane), { icon: RotateCw, shortcut: "F5" }));
  items.push(
    item("select-all", "Select all", () => {
      const data = state.tabs[tab.id];
      const shown = (data?.listing?.entries ?? []).filter((entry) => (settings.showHidden || !entry.hidden) && (settings.showSystem || !(entry.hidden && entry.system)));
      dispatch({ type: "select", tabId: tab.id, selected: shown.map((entry) => entry.path) });
    }, { icon: SquareMousePointer, shortcut: "Ctrl+A" }),
  );
  items.push(
    item("invert-selection", "Invert selection", () => {
      const data = state.tabs[tab.id];
      const selectedSet = new Set(data?.selected ?? []);
      const shown = (data?.listing?.entries ?? []).filter((entry) => (settings.showHidden || !entry.hidden) && (settings.showSystem || !(entry.hidden && entry.system)));
      const next = shown.filter((entry) => !selectedSet.has(entry.path)).map((entry) => entry.path);
      dispatch({ type: "select", tabId: tab.id, selected: next, focused: next[0] ?? data?.focused ?? null, anchor: next[0] ?? null });
    }, { icon: SquareMousePointer, shortcut: "Ctrl+I" }),
  );
  items.push(item("select-pattern", "Select by pattern…", () => dispatch({ type: "patternSelect", pane }), { icon: Filter, shortcut: "Ctrl+Shift+A" }));
  if (!isArchiveVirtualPath(folder)) {
    items.push(item("toggle-flat-view", "Flat view", () => dispatch({ type: "toggleFlatView", pane }), { checked: tab.flatView === true, shortcut: "Ctrl+B" }));
  }
  items.push(
    item("view-details", "Details view", () => dispatch({ type: "setView", pane, view: "details" }), {
      icon: List,
      checked: tab.view === "details" ? true : undefined,
    }),
  );
  items.push(
    item("view-grid", "Thumbnail view", () => dispatch({ type: "setView", pane, view: "grid" }), {
      icon: LayoutGrid,
      checked: tab.view === "grid" ? true : undefined,
    }),
  );
  items.push(item("toggle-hidden", "Show hidden items", () => actions.toggleSetting("showHidden"), { checked: settings.showHidden, shortcut: "Ctrl+H" }));
  items.push(item("toggle-extensions", "Show file extensions", () => actions.toggleSetting("showExtensions"), { checked: settings.showExtensions }));
  items.push(item("toggle-sizes", "Show folder sizes", () => actions.toggleSetting("folderSizes"), { checked: settings.folderSizes }));
  items.push(separator("tools-sep"));
  if (!isArchiveVirtualPath(folder) && !isPlacePath(folder)) {
    items.push(item("create-shortcut", "Create Shortcut", () => void actions.createShortcutFor(pane, [folder], "inside")));
    items.push(item("create-shortcut-desktop", "Create Shortcut on Desktop", () => void actions.createShortcutFor(pane, [folder], "desktop")));
  }
  items.push(item("alias", "Create alias…", () => actions.startAlias(folder), { icon: FolderSymlink }));
  items.push(item("copy-path", "Copy path", () => void actions.copyText(folder, "path"), { icon: ClipboardCopy, shortcut: "Ctrl+Shift+C" }));
  items.push(item("copy-name", "Copy name", () => void actions.copyText(nameOf(folder), "name"), { icon: ClipboardCopy }));
  items.push(item("terminal", "Open in Terminal", () => void actions.terminal(folder), { icon: SquareTerminal }));
  items.push(item("search-here", "Deep Search here", () => actions.openSearch(pane, folder), { icon: FolderSearch }));
  items.push(item("reveal", "Show in File Explorer", () => void actions.reveal(folder), { icon: ExternalLink }));
  items.push(separator("props-sep"));
  items.push(item("properties", "Properties", () => void actions.properties([folder]), { icon: Info, shortcut: "Alt+Enter" }));
  items.push(item("more", "More options", () => void actions.nativeMenu(pane, folder, []), { icon: MoreHorizontal }));
  const config = state.settings.contextMenus.folder;
  return arrangeMenu(items, config, customRows(menu, config, actions));
}

const OPEN_IDS = new Set(["open", "open-tab", "open-other", "open-with"]);

function isFavoriteRow(entry: Item) {
  return entry.kind === "separator" ? entry.id === "fav-sep" : entry.id.startsWith("fav-");
}

function collapseSeparators(rows: Item[]): Item[] {
  const out: Item[] = [];
  for (const row of rows) {
    if (row.kind === "separator" && (out.length === 0 || out[out.length - 1].kind === "separator")) {
      continue;
    }
    out.push(row);
  }
  while (out.length > 0 && out[out.length - 1].kind === "separator") {
    out.pop();
  }
  return out;
}

/** Applies a saved menu. An empty config keeps the menu that was built in code. */
function arrangeMenu(built: Item[], config: ContextMenuEntry[], customs: Item[]): Item[] {
  if (config.length === 0) {
    return collapseSeparators(built);
  }
  const favorites = built.filter(isFavoriteRow);
  const byId = new Map(built.filter((entry) => entry.kind === "item" && !isFavoriteRow(entry)).map((entry) => [entry.id, entry]));
  const customById = new Map(customs.filter((entry) => entry.kind === "item").map((entry) => [entry.id, entry]));
  const out: Item[] = [];
  for (const entry of config) {
    if (!entry.enabled) {
      continue;
    }
    if (entry.kind === "separator") {
      out.push(separator(entry.id));
      continue;
    }
    if (entry.kind === "builtin") {
      const found = byId.get(entry.builtin);
      if (found) {
        out.push(found);
      }
      continue;
    }
    const found = customById.get(entry.id);
    if (found) {
      out.push(found);
    }
  }
  if (favorites.length > 0) {
    let at = 0;
    for (let index = 0; index < out.length; index += 1) {
      const row = out[index];
      if (row.kind === "item" && OPEN_IDS.has(row.id)) {
        at = index + 1;
      }
    }
    out.splice(at, 0, ...favorites);
  }
  return collapseSeparators(out);
}

function customRows(menu: ContextMenuState, config: ContextMenuEntry[], actions: ReturnType<typeof useExplorerActions>): Item[] {
  const paths = menu.paths.length > 0 ? menu.paths : menu.folder ? [menu.folder] : [];
  const folder = menu.folder ?? (paths[0] ? parentPath(paths[0]) : "") ?? "";
  const rows: Item[] = [];
  for (const entry of config) {
    if (!entry.enabled || !entry.target.trim()) {
      continue;
    }
    if (entry.kind === "open") {
      const program = entry.target.trim();
      rows.push(
        item(entry.id, entry.label.trim() || "Open in", () => {
          void shellRunProgram(program, paths).catch((error) => actions.fail(error));
        }, { icon: ExternalLink, iconPath: program }),
      );
    } else if (entry.kind === "script") {
      const command = expandScript(entry.target, paths, folder);
      rows.push(
        item(entry.id, entry.label.trim() || "Script", () => {
          void shellRunScript(command).catch((error) => actions.fail(error));
        }, { icon: SquareTerminal }),
      );
    }
  }
  return rows;
}
