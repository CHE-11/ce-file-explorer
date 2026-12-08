import {
  Clock,
  Command,
  Eye,
  File,
  Folder,
  FolderCog,
  FolderPlus,
  FolderSearch,
  HardDrive,
  History,
  Inbox,
  LayoutGrid,
  PencilRuler,
  Redo2,
  Settings,
  SlidersHorizontal,
  SquareTerminal,
  Star,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DriveInfo } from "../../../../types/storage";
import { cn } from "../../lib/cn";
import { expandScript } from "../../lib/context-menu";
import { displayName } from "../../lib/entries";
import { useExplorerActions } from "../../lib/explorer-actions";
import { activeTab, tabLabel, useExplorer } from "../../lib/explorer-store";
import { fuzzyScore } from "../../lib/fuzzy";
import { parentPath } from "../../lib/paths";
import { shellRunProgram, shellRunScript } from "../../lib/shell-client";
import { storageDrives } from "../../lib/storage-client";
import { VIEW_CHOICES } from "../../lib/views";
import { focusPane, requestFileViewDesigner } from "../Explorer/Pane";

type PaletteCategory = "Tabs" | "Files" | "Aliases" | "Drives" | "Recent" | "Views" | "Commands" | "Scripts";

type PaletteItem = {
  id: string;
  title: string;
  subtitle?: string;
  category: PaletteCategory;
  icon: LucideIcon;
  shortcut?: string;
  folderPath?: string;
  frecency?: number;
  run: (mode: "active" | "new-tab" | "other-pane") => void;
};

export function CommandPalette() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const open = state.commandPaletteOpen;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery("");
    setActiveIndex(0);
    void storageDrives()
      .then(setDrives)
      .catch(() => undefined);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const activePane = state.session.activePane;
  const currentTab = activeTab(state.session.panes[activePane] ?? state.session.panes[0]);
  const currentData = state.tabs[currentTab.id];
  const activeFolder = currentTab.kind === "folder" ? currentTab.path : null;
  const selectedPaths = currentData?.selected ?? [];

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    // Open tabs & items inside open tabs
    for (let pIdx = 0; pIdx < state.session.panes.length; pIdx += 1) {
      const pane = state.session.panes[pIdx];
      for (const tab of pane.tabs) {
        const label = tabLabel(tab);
        items.push({
          id: `tab:${tab.id}`,
          title: label,
          subtitle: tab.path || `Pane ${pIdx + 1}`,
          category: "Tabs",
          icon: Folder,
          folderPath: tab.kind === "folder" ? tab.path : undefined,
          run: () => {
            dispatch({ type: "activatePane", pane: pIdx });
            dispatch({ type: "activateTab", pane: pIdx, tabId: tab.id });
          },
        });
        const listing = state.tabs[tab.id]?.listing;
        if (listing) {
          for (const entry of listing.entries) {
            const name = displayName(entry, state.settings.showExtensions);
            items.push({
              id: `entry:${tab.id}:${entry.path}`,
              title: name,
              subtitle: `${label}${state.session.panes.length > 1 ? ` · Pane ${pIdx + 1}` : ""}`,
              category: "Files",
              icon: entry.isDir ? Folder : File,
              folderPath: entry.isDir ? entry.path : undefined,
              run: (mode) => {
                if (mode === "new-tab" && entry.isDir) {
                  actions.openInNewTab(activePane, entry.path);
                  return;
                }
                if (mode === "other-pane" && entry.isDir) {
                  actions.openInOtherPane(activePane, entry.path);
                  return;
                }
                dispatch({ type: "activatePane", pane: pIdx });
                dispatch({ type: "activateTab", pane: pIdx, tabId: tab.id });
                dispatch({ type: "select", tabId: tab.id, selected: [entry.path], focused: entry.path, anchor: entry.path });
              },
            });
          }
        }
      }
    }

    // Aliases
    for (const group of state.settings.favoriteGroups) {
      for (const fav of group.items) {
        items.push({
          id: `alias:${fav.id}`,
          title: fav.label,
          subtitle: `${group.name} · ${fav.path}`,
          category: "Aliases",
          icon: Star,
          folderPath: fav.path,
          run: (mode) => {
            if (mode === "new-tab") {
              actions.openInNewTab(activePane, fav.path);
            } else if (mode === "other-pane") {
              actions.openInOtherPane(activePane, fav.path);
            } else {
              actions.openFolder(activePane, fav.path);
            }
          },
        });
      }
    }

    // Drives
    for (const drive of drives) {
      const root = `${drive.letter.slice(0, 2)}\\`;
      items.push({
        id: `drive:${drive.letter}`,
        title: drive.label ? `${drive.label} (${drive.letter})` : drive.letter,
        subtitle: root,
        category: "Drives",
        icon: HardDrive,
        folderPath: root,
        run: (mode) => {
          if (mode === "new-tab") {
            actions.openInNewTab(activePane, root);
          } else if (mode === "other-pane") {
            actions.openInOtherPane(activePane, root);
          } else {
            actions.openFolder(activePane, root);
          }
        },
      });
    }

    // Recent / frequent folders
    const now = Date.now();
    for (const recent of state.session.recentFolders ?? []) {
      const hoursAgo = Math.max(0.1, (now - recent.lastVisited) / 3_600_000);
      const frecency = Math.round((recent.visits * 10) / Math.log2(hoursAgo + 2));
      items.push({
        id: `recent:${recent.path}`,
        title: recent.path.split("\\").filter(Boolean).pop() ?? recent.path,
        subtitle: recent.path,
        category: "Recent",
        icon: Clock,
        folderPath: recent.path,
        frecency,
        run: (mode) => {
          if (mode === "new-tab") {
            actions.openInNewTab(activePane, recent.path);
          } else if (mode === "other-pane") {
            actions.openInOtherPane(activePane, recent.path);
          } else {
            actions.openFolder(activePane, recent.path);
          }
        },
      });
    }

    // Views
    for (const choice of VIEW_CHOICES) {
      items.push({
        id: `view:${choice.view}`,
        title: `View: ${choice.label}`,
        subtitle: choice.description,
        category: "Views",
        icon: choice.icon,
        run: () => dispatch({ type: "setView", pane: activePane, view: choice.view }),
      });
    }

    // Explorer Commands
    const cmds: Omit<PaletteItem, "category">[] = [
      { id: "cmd:1pane", title: "Layout: One pane", shortcut: "Ctrl+Alt+1", icon: LayoutGrid, run: () => dispatch({ type: "setPaneCount", count: 1 }) },
      { id: "cmd:2pane", title: "Layout: Two panes", shortcut: "Ctrl+Alt+2", icon: LayoutGrid, run: () => dispatch({ type: "setPaneCount", count: 2 }) },
      { id: "cmd:3pane", title: "Layout: Three panes", shortcut: "Ctrl+Alt+3", icon: LayoutGrid, run: () => dispatch({ type: "setPaneCount", count: 3 }) },
      { id: "cmd:preview", title: "Toggle Preview Panel", shortcut: "F3", icon: Eye, run: () => actions.toggleSetting("previewVisible") },
      { id: "cmd:hidden", title: "Toggle Hidden Files", shortcut: "Ctrl+H", icon: Eye, run: () => actions.toggleSetting("showHidden") },
      { id: "cmd:flat", title: "Toggle Flat / Branch View", shortcut: "Ctrl+B", icon: Folder, run: () => dispatch({ type: "toggleFlatView", pane: activePane }) },
      { id: "cmd:group-none", title: "Group by: None", icon: LayoutGrid, run: () => dispatch({ type: "setGroupBy", pane: activePane, groupBy: "none" }) },
      { id: "cmd:group-type", title: "Group by: Type", icon: LayoutGrid, run: () => dispatch({ type: "setGroupBy", pane: activePane, groupBy: "type" }) },
      { id: "cmd:group-date", title: "Group by: Date modified", icon: LayoutGrid, run: () => dispatch({ type: "setGroupBy", pane: activePane, groupBy: "modified" }) },
      { id: "cmd:group-size", title: "Group by: Size", icon: LayoutGrid, run: () => dispatch({ type: "setGroupBy", pane: activePane, groupBy: "size" }) },
      { id: "cmd:deep-search", title: "Open Deep Search", shortcut: "Ctrl+Shift+F", icon: FolderSearch, run: () => dispatch({ type: "deepSearch", open: true }) },
      { id: "cmd:folder-rules", title: "Folder Rules", icon: FolderCog, run: () => dispatch({ type: "folderRules", open: true }) },
      { id: "cmd:pattern-select", title: "Select by Pattern (Glob / Regex)", shortcut: "Ctrl+Shift+A", icon: Command, run: () => dispatch({ type: "patternSelect", pane: activePane }) },
      { id: "cmd:batch-rename", title: "Batch Rename Selection", icon: PencilRuler, run: () => actions.batchRename(selectedPaths) },
      { id: "cmd:new-folder", title: "New Folder", shortcut: "Ctrl+Shift+N", icon: FolderPlus, run: () => void actions.createNew(activePane, "folder") },
      { id: "cmd:basket", title: "Toggle Drop Basket", shortcut: "Ctrl+Shift+B", icon: Inbox, run: () => dispatch({ type: "basketOpen", open: !state.basketOpen }) },
      { id: "cmd:activity", title: "Toggle Activity Log", shortcut: "Ctrl+Shift+H", icon: History, run: () => dispatch({ type: "activityLogOpen", open: !state.activityLogOpen }) },
      { id: "cmd:undo", title: state.undoStack.length > 0 ? `Undo: ${state.undoStack[state.undoStack.length - 1].label}` : "Undo", shortcut: "Ctrl+Z", icon: Undo2, run: () => void actions.undo() },
      { id: "cmd:redo", title: state.redoStack.length > 0 ? `Redo: ${state.redoStack[state.redoStack.length - 1].label}` : "Redo", shortcut: "Ctrl+Y", icon: Redo2, run: () => void actions.redo() },
      { id: "cmd:designer", title: "File View Designer", icon: SlidersHorizontal, run: () => requestFileViewDesigner(activePane) },
      { id: "cmd:settings", title: "Open Settings", shortcut: "Ctrl+,", icon: Settings, run: () => dispatch({ type: "settingsOpen", open: true }) },
      { id: "cmd:ctx-editor", title: "Customize Right-Click Menus", icon: Command, run: () => dispatch({ type: "contextMenuEditor", open: true }) },
    ];
    for (const cmd of cmds) {
      items.push({ ...cmd, category: "Commands" });
    }

    // Custom Scripts & Open-in entries from user's context menus
    const seenScripts = new Set<string>();
    for (const rows of Object.values(state.settings.contextMenus)) {
      for (const row of rows) {
        if (!row.enabled || !row.target.trim() || (row.kind !== "script" && row.kind !== "open")) {
          continue;
        }
        const key = `${row.kind}:${row.label}:${row.target}`;
        if (seenScripts.has(key)) {
          continue;
        }
        seenScripts.add(key);
        const targetPaths = selectedPaths.length > 0 ? selectedPaths : activeFolder ? [activeFolder] : [];
        const folder = activeFolder ?? (targetPaths[0] ? parentPath(targetPaths[0]) : "") ?? "";
        items.push({
          id: `script:${row.id}`,
          title: row.label.trim() || row.target,
          subtitle: row.target,
          category: "Scripts",
          icon: SquareTerminal,
          run: () => {
            if (row.kind === "open") {
              void shellRunProgram(row.target.trim(), targetPaths).catch((err) => actions.fail(err));
            } else {
              const expanded = expandScript(row.target, targetPaths, folder);
              void shellRunScript(expanded).catch((err) => actions.fail(err));
            }
          },
        });
      }
    }

    return items;
  }, [state, drives, activePane, activeFolder, selectedPaths, actions, dispatch]);

  const filtered = useMemo(() => {
    const raw = query.trim();
    let pool = allItems;
    let search = raw;
    if (raw.startsWith(">")) {
      pool = allItems.filter((item) => item.category === "Commands" || item.category === "Views" || item.category === "Scripts");
      search = raw.slice(1).trim();
    } else if (raw.startsWith("@")) {
      pool = allItems.filter((item) => item.category === "Aliases" || item.category === "Drives" || item.category === "Recent");
      search = raw.slice(1).trim();
    } else if (raw.startsWith("#")) {
      pool = allItems.filter((item) => item.category === "Tabs" || item.category === "Files");
      search = raw.slice(1).trim();
    }

    if (!search) {
      const order: Record<PaletteCategory, number> = {
        Tabs: 0,
        Aliases: 1,
        Drives: 2,
        Recent: 3,
        Commands: 4,
        Views: 5,
        Scripts: 6,
        Files: 7,
      };
      return pool
        .slice()
        .sort((a, b) => order[a.category] - order[b.category] || (b.frecency ?? 0) - (a.frecency ?? 0))
        .slice(0, 60);
    }

    const scored: { item: PaletteItem; score: number }[] = [];
    for (const item of pool) {
      const mTitle = fuzzyScore(search, item.title);
      const mSub = item.subtitle ? fuzzyScore(search, item.subtitle) : null;
      const best = Math.max(mTitle ? mTitle.score + 20 : -Infinity, mSub ? mSub.score : -Infinity);
      if (best > -Infinity) {
        scored.push({ item, score: best + (item.frecency ?? 0) * 0.4 });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 60).map((s) => s.item);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const row = document.getElementById(`command-palette-item-${activeIndex}`);
    row?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  if (!open) {
    return null;
  }

  const close = () => {
    dispatch({ type: "commandPalette", open: false });
    window.setTimeout(() => focusPane(activePane), 0);
  };

  const execute = (item: PaletteItem | undefined, mode: "active" | "new-tab" | "other-pane") => {
    if (!item) {
      return;
    }
    close();
    item.run(mode);
  };

  return (
    <div
      id="command-palette-backdrop"
      onClick={close}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-[12vh] px-4 backdrop-blur-[2px]"
    >
      <div
        id="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <div id="command-palette-input-row" className="flex h-11 items-center gap-2 border-b border-zinc-800 px-3">
          <Command id="command-palette-icon" className="size-4 shrink-0 text-sky-400" aria-hidden="true" />
          <input
            id="command-palette-input"
            ref={inputRef}
            value={query}
            placeholder="Jump to folders, tabs, files, views, scripts… (> commands, @ folders, # tabs)"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
              }
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                const mode = event.ctrlKey || event.metaKey ? "new-tab" : event.altKey ? "other-pane" : "active";
                execute(filtered[activeIndex] ?? filtered[0], mode);
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
          />
          <button
            id="command-palette-close"
            type="button"
            aria-label="Close"
            onClick={close}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X id="command-palette-close-icon" className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div id="command-palette-list" ref={listRef} role="listbox" className="max-h-[54vh] overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <p id="command-palette-empty" className="px-4 py-6 text-center text-xs text-zinc-500">
              No matching folders, tabs, or commands.
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIndex;
              return (
                <button
                  id={`command-palette-item-${idx}`}
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item, "active")}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors",
                    selected ? "bg-zinc-800 text-zinc-100" : "text-zinc-300 hover:bg-zinc-800/60",
                  )}
                >
                  <Icon id={`command-palette-item-${idx}-icon`} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
                  <div id={`command-palette-item-${idx}-text`} className="min-w-0 flex-1">
                    <div id={`command-palette-item-${idx}-title`} className="truncate text-xs font-medium">
                      {item.title}
                    </div>
                    {item.subtitle ? (
                      <div id={`command-palette-item-${idx}-sub`} className="truncate text-[11px] text-zinc-500">
                        {item.subtitle}
                      </div>
                    ) : null}
                  </div>
                  <span id={`command-palette-item-${idx}-cat`} className="rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-500">
                    {item.category}
                  </span>
                  {item.shortcut ? (
                    <span id={`command-palette-item-${idx}-kbd`} className="text-[11px] text-zinc-500">
                      {item.shortcut}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        <footer id="command-palette-footer" className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-3 py-1.5 text-[11px] text-zinc-500">
          <span id="command-palette-hints">Enter: Open · Ctrl+Enter: New tab · Alt+Enter: Other pane</span>
          <span id="command-palette-prefixes">&gt; commands · @ folders · # tabs</span>
        </footer>
      </div>
    </div>
  );
}
