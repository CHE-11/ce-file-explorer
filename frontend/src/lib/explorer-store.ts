import { createContext, useContext, type Dispatch } from "react";
import type { ExplorerSettings, ExplorerView } from "../../../types/app";
import type { DriveInfo } from "../../../types/storage";
import { normalizeExplorerSettings } from "./places-group";
import type {
  ColumnId,
  DetailsLayout,
  DirListing,
  ExplorerSession,
  GroupBy,
  ImageFormat,
  PaneState,
  PaneTab,
  RecentFolder,
  SortState,
  TabLocation,
} from "../../../types/explorer";
import type { ActivityEntry, UndoEntry } from "./operation-history";
import { isArchiveVirtualPath, isRecycleBinPath, isThisPcPath, nameOf, normalizePath, pathKey } from "./paths";
import { isExplorerView } from "./views";

export const DEFAULT_SORT: SortState = { key: "name", descending: false };
export const SIDEBAR_WIDTH = { min: 160, max: 480, initial: 230 };
export const PREVIEW_WIDTH = { min: 220, max: 900, initial: 340 };
export const PREVIEW_HEIGHT = { min: 96, max: 720, initial: 220 };

/** One pane can preview on the side. Two or three panes each preview along the bottom. */
export function previewBelow(paneCount: number, placement: string | undefined) {
  return paneCount > 1 || placement === "bottom";
}
export const MAX_PANES = 3;
const HISTORY_LIMIT = 50;

export const DEFAULT_DETAILS_LAYOUT: DetailsLayout = {
  fitText: true,
  rowHeight: 24,
  showIcon: true,
  iconSize: 16,
  align: {},
};

export const COLUMNS: { id: ColumnId; label: string; align: "left" | "right"; min: number; initial: number }[] = [
  { id: "name", label: "Name", align: "left", min: 120, initial: 320 },
  { id: "extension", label: "Ext", align: "left", min: 40, initial: 64 },
  { id: "size", label: "Size", align: "right", min: 60, initial: 90 },
  { id: "age", label: "Age", align: "right", min: 50, initial: 72 },
  { id: "modified", label: "Modified", align: "left", min: 90, initial: 136 },
  { id: "created", label: "Created", align: "left", min: 90, initial: 136 },
  { id: "attributes", label: "Attr", align: "left", min: 44, initial: 60 },
];

/** Live state of one tab. None of it is saved. */
export type TabData = {
  listing: DirListing | null;
  loading: boolean;
  error: string | null;
  /** Bumped to reload the folder. */
  version: number;
  /** Paths exactly as the listing reports them. */
  selected: string[];
  focused: string | null;
  anchor: string | null;
  filter: string;
  recursiveFind: boolean;
  renaming: string | null;
  /** Selected once the next listing arrives, such as the folder you came up from. */
  pendingSelect: string | null;
  pendingRename: boolean;
  /** Measured folder sizes, by path key. */
  sizes: Record<string, number>;
};

export type ConfirmRequest = {
  title: string;
  message: string;
  detail?: string[];
  confirmLabel: string;
  secondaryAction?: { label: string; onClick: () => void };
  destructive: boolean;
  onConfirm: () => void;
};

export type ContextMenuState = {
  x: number;
  y: number;
  pane: number;
  /** The folder the menu was opened in. Null for drives and the sidebar. */
  folder: string | null;
  paths: string[];
  /** Where the menu came from, so it can show the right items. */
  source: "pane" | "sidebar";
  /** The paths are folders that are not rows in the open listing, such as a path segment. */
  folders?: boolean;
  /** Set for favorites. `itemId` is null for the group header. */
  favorite?: { groupId: string; itemId: string | null };
  /** A drive entry in the sidebar or This PC, independent of folder aliases. */
  drive?: DriveInfo;
};

export type Notice = {
  id: number;
  text: string;
  tone: "info" | "error";
};

export type ExplorerState = {
  session: ExplorerSession;
  settings: ExplorerSettings;
  tabs: Record<string, TabData>;
  /** Path keys of files cut to the clipboard, shown dimmed. */
  cut: string[];
  confirm: ConfirmRequest | null;
  batchRename: string[] | null;
  driveDialog: { mode: "name" | "letter"; drive: DriveInfo } | null;
  /** Paths waiting in the BleachBit shred dialog. */
  bleach: string[] | null;
  /** A folder alias being named. `path` is empty until a folder is chosen. */
  alias: { path: string; groupId: string | null } | null;
  /** A pasted http(s) address waiting for a save option. */
  pasteUrl: { pane: number; folder: string; url: string } | null;
  /** Pane whose New item dialog is open. */
  newItem: number | null;
  /** Pane whose Create shortcut dialog is open. */
  shortcut: number | null;
  /** Folder that holds file templates, once it has been created. */
  templatesDir: string | null;
  settingsOpen: boolean;
  /** The computer-wide Deep Search window. */
  deepSearchOpen: boolean;
  /** The right-click menu editor. */
  contextMenuEditor: boolean;
  contextMenu: ContextMenuState | null;
  notice: Notice | null;
  /** A favorite group, or an item in it, being renamed in the sidebar. */
  sidebarRename: { groupId: string; itemId: string | null } | null;
  imageConvert: { paths: string[]; initialFormat?: ImageFormat } | null;
  patternSelect: number | null;
  quickLook: { pane: number } | null;
  basket: string[];
  basketOpen: boolean;
  commandPaletteOpen: boolean;
  activityLogOpen: boolean;
  conflictOpen: boolean;
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];
  activityLog: ActivityEntry[];
  home: string;
};

export type ExplorerAction =
  | { type: "navigate"; pane: number; location: TabLocation; select?: string | null; rename?: boolean }
  | { type: "history"; pane: number; delta: number }
  | { type: "openTab"; pane: number; location: TabLocation; activate?: boolean; query?: string; select?: string }
  | { type: "openLaunched"; folder: string; select?: string | null }
  | { type: "closeTab"; pane: number; tabId: string }
  | { type: "closeTabs"; pane: number; tabIds: string[]; replace?: boolean }
  | { type: "closeAllTabs" }
  | { type: "activateTab"; pane: number; tabId: string }
  | { type: "cycleTab"; pane: number; delta: number }
  | { type: "moveTab"; pane: number; from: number; to: number }
  | { type: "transferTab"; fromPane: number; from: number; toPane: number; to: number }
  | { type: "activatePane"; pane: number }
  | { type: "setPaneCount"; count: number }
  | { type: "layout"; patch: Partial<Pick<ExplorerSession, "paneSizes" | "collapsedPane" | "sidebarWidth" | "sidebarCollapsed" | "previewWidth" | "previewHeights" | "previewCollapsed">> }
  | { type: "columnWidth"; column: ColumnId; width: number }
  | { type: "toggleColumn"; column: ColumnId }
  | { type: "detailsLayout"; layout: DetailsLayout; hiddenColumns: ColumnId[]; columnWidths: Partial<Record<ColumnId, number>> }
  | { type: "setView"; pane: number; view: ExplorerView }
  | { type: "setSort"; pane: number; sort: SortState }
  | { type: "setQuery"; tabId: string; query: string }
  | { type: "loading"; tabId: string }
  | { type: "loaded"; tabId: string; listing: DirListing }
  | { type: "failed"; tabId: string; path: string; error: string }
  | { type: "refresh"; folders?: string[] }
  | { type: "select"; tabId: string; selected: string[]; focused?: string | null; anchor?: string | null }
  | { type: "filter"; tabId: string; filter: string; recursiveFind?: boolean }
  | { type: "rename"; tabId: string; path: string | null }
  | { type: "expectSelect"; tabId: string; path: string; rename?: boolean }
  | { type: "sizes"; tabId: string; sizes: Record<string, number> }
  | { type: "settings"; settings: ExplorerSettings }
  | { type: "cut"; paths: string[] }
  | { type: "confirm"; request: ConfirmRequest | null }
  | { type: "batchRename"; paths: string[] | null }
  | { type: "driveDialog"; request: ExplorerState["driveDialog"] }
  | { type: "driveLetterChanged"; from: string; to: string }
  | { type: "bleach"; paths: string[] | null }
  | { type: "alias"; request: { path: string; groupId: string | null } | null }
  | { type: "pasteUrl"; request: { pane: number; folder: string; url: string } | null }
  | { type: "newItem"; pane: number | null }
  | { type: "shortcut"; pane: number | null }
  | { type: "templatesDir"; path: string | null }
  | { type: "settingsOpen"; open: boolean }
  | { type: "deepSearch"; open: boolean }
  | { type: "contextMenuEditor"; open: boolean }
  | { type: "contextMenu"; menu: ContextMenuState | null }
  | { type: "notice"; text: string | null; tone?: Notice["tone"] }
  | { type: "sidebarRename"; target: { groupId: string; itemId: string | null } | null }
  | { type: "setGroupBy"; pane: number; groupBy: GroupBy }
  | { type: "toggleFlatView"; pane: number }
  | { type: "imageConvert"; request: { paths: string[]; initialFormat?: ImageFormat } | null }
  | { type: "patternSelect"; pane: number | null }
  | { type: "quickLook"; pane: number | null }
  | { type: "basketAdd"; paths: string[] }
  | { type: "basketRemove"; path: string }
  | { type: "basketClear" }
  | { type: "basketOpen"; open: boolean }
  | { type: "commandPalette"; open: boolean }
  | { type: "activityLogOpen"; open: boolean }
  | { type: "conflictOpen"; open: boolean }
  | { type: "recordOperation"; entry?: UndoEntry; activity?: ActivityEntry }
  | { type: "undoApplied"; id: string; redoEntry?: UndoEntry; activity?: ActivityEntry }
  | { type: "redoApplied"; id: string; undoEntry?: UndoEntry; activity?: ActivityEntry }
  | { type: "logActivity"; activity: ActivityEntry }
  | { type: "clearActivityLog" };

export function newId() {
  return crypto.randomUUID();
}

export function emptyTabData(): TabData {
  return {
    listing: null,
    loading: false,
    error: null,
    version: 0,
    selected: [],
    focused: null,
    anchor: null,
    filter: "",
    recursiveFind: false,
    renaming: null,
    pendingSelect: null,
    pendingRename: false,
    sizes: {},
  };
}

export function createTab(location: TabLocation, view: ExplorerView, query?: string): PaneTab {
  const normalized = cleanLocation(location);
  return {
    id: newId(),
    kind: normalized.kind,
    path: normalized.path,
    view,
    sort: DEFAULT_SORT,
    history: [normalized],
    historyIndex: 0,
    query,
  };
}

function cleanLocation(location: TabLocation): TabLocation {
  return location.kind === "folder" || location.kind === "search"
    ? { kind: location.kind, path: location.path ? normalizePath(location.path) : "" }
    : { kind: location.kind, path: "" };
}

function createPane(location: TabLocation, view: ExplorerView): PaneState {
  const tab = createTab(location, view);
  return { id: newId(), tabs: [tab], activeTabId: tab.id };
}

function equalSizes(count: number) {
  return Array.from({ length: count }, () => 1 / count);
}

function previewHeights(saved: number[] | undefined, count: number) {
  return Array.from({ length: count }, (_, index) => clamp(saved?.[index] ?? PREVIEW_HEIGHT.initial, PREVIEW_HEIGHT.min, PREVIEW_HEIGHT.max));
}

function previewCollapsed(saved: boolean[] | undefined, count: number) {
  return Array.from({ length: count }, (_, index) => saved?.[index] === true);
}

function collapsedPaneIndex(saved: number | null | undefined, count: number) {
  return typeof saved === "number" && saved >= 0 && saved < count && count > 1 ? saved : null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Repairs a saved session so it matches the settings, or builds one from scratch. */
export function restoreSession(saved: ExplorerSession | null, settings: ExplorerSettings, home: string): ExplorerSession {
  const count = clamp(Math.round(settings.paneCount) || 2, 1, MAX_PANES);
  const start: TabLocation = home ? { kind: "folder", path: home } : { kind: "this-pc", path: "" };
  const panes: PaneState[] = [];
  for (const pane of saved?.panes ?? []) {
    const tabs = (pane.tabs ?? []).filter(validTab).map(repairTab);
    if (tabs.length === 0) {
      continue;
    }
    const activeTabId = tabs.some((tab) => tab.id === pane.activeTabId) ? pane.activeTabId : tabs[0].id;
    panes.push({ id: pane.id || newId(), tabs, activeTabId });
  }
  while (panes.length < count) {
    panes.push(createPane(start, settings.defaultView));
  }
  panes.length = count;
  const sizes = saved?.paneSizes?.length === count ? saved.paneSizes.map((size) => (Number.isFinite(size) && size > 0 ? size : 1)) : equalSizes(count);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return {
    panes,
    activePane: clamp(saved?.activePane ?? 0, 0, count - 1),
    paneSizes: sizes.map((size) => size / total),
    collapsedPane: collapsedPaneIndex(saved?.collapsedPane, count),
    sidebarWidth: clamp(saved?.sidebarWidth ?? SIDEBAR_WIDTH.initial, SIDEBAR_WIDTH.min, SIDEBAR_WIDTH.max),
    sidebarCollapsed: saved?.sidebarCollapsed === true,
    previewWidth: clamp(saved?.previewWidth ?? PREVIEW_WIDTH.initial, PREVIEW_WIDTH.min, PREVIEW_WIDTH.max),
    previewHeights: previewHeights(saved?.previewHeights, count),
    previewCollapsed: previewCollapsed(saved?.previewCollapsed, count),
    columnWidths: saved?.columnWidths ?? {},
    hiddenColumns: cleanHiddenColumns(settings.hiddenColumns ?? saved?.hiddenColumns ?? []),
    detailsLayout: repairDetailsLayout(saved?.detailsLayout),
    recentFolders: Array.isArray(saved?.recentFolders)
      ? saved.recentFolders
          .filter((item): item is RecentFolder => !!item && typeof item.path === "string" && item.path.trim().length > 0)
          .slice(0, 80)
      : [],
  };
}

function repairDetailsLayout(value: DetailsLayout | undefined): DetailsLayout {
  const align: DetailsLayout["align"] = {};
  for (const column of COLUMNS) {
    const chosen = value?.align?.[column.id];
    if (chosen === "left" || chosen === "right") {
      align[column.id] = chosen;
    }
  }
  const rowHeight = value?.rowHeight;
  const iconSize = value?.iconSize;
  return {
    fitText: value?.fitText !== false,
    rowHeight: clamp(Math.round(typeof rowHeight === "number" && Number.isFinite(rowHeight) ? rowHeight : DEFAULT_DETAILS_LAYOUT.rowHeight), 16, 72),
    showIcon: value?.showIcon !== false,
    iconSize: clamp(Math.round(typeof iconSize === "number" && Number.isFinite(iconSize) ? iconSize : DEFAULT_DETAILS_LAYOUT.iconSize), 12, 48),
    align,
  };
}

function validTab(tab: PaneTab | null | undefined): tab is PaneTab {
  return !!tab && typeof tab.id === "string" && ["folder", "this-pc", "search", "recycle-bin"].includes(tab.kind);
}

function repairTab(tab: PaneTab): PaneTab {
  const location = cleanLocation({ kind: tab.kind, path: tab.path ?? "" });
  if (location.kind === "folder" && !location.path) {
    location.kind = "this-pc";
  }
  const history = (tab.history ?? []).filter((entry) => entry && validTab({ ...tab, kind: entry.kind })).map(cleanLocation);
  const index = clamp(tab.historyIndex ?? history.length - 1, 0, Math.max(0, history.length - 1));
  const fixedHistory = history.length > 0 ? history : [location];
  return {
    id: tab.id,
    kind: location.kind,
    path: location.path,
    view: isExplorerView(tab.view) ? tab.view : "details",
    sort: tab.sort && typeof tab.sort.key === "string" ? { key: tab.sort.key, descending: !!tab.sort.descending } : DEFAULT_SORT,
    history: fixedHistory,
    historyIndex: history.length > 0 ? index : 0,
    query: tab.query,
    groupBy: tab.groupBy ?? "none",
    flatView: tab.flatView === true,
  };
}

/** Columns the details list can hide. Name stays. Unknown ids and duplicates are dropped. */
export function cleanHiddenColumns(columns: readonly string[]): ColumnId[] {
  const next: ColumnId[] = [];
  for (const column of columns) {
    const id = column.trim().toLowerCase() as ColumnId;
    if (id === "name" || !COLUMNS.some((each) => each.id === id) || next.includes(id)) {
      continue;
    }
    next.push(id);
  }
  return next;
}

function sameColumns(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((column, index) => column === right[index]);
}

/** Settings, with the column list cleaned when this file already has one. */
export function prepareExplorerSettings(settings: ExplorerSettings): ExplorerSettings {
  const normalized = normalizeExplorerSettings(settings);
  const columns = normalized.hiddenColumns;
  if (columns == null) {
    if (normalized.hiddenColumns === undefined) {
      return normalized;
    }
    const next = { ...normalized };
    delete next.hiddenColumns;
    return next;
  }
  const cleaned = cleanHiddenColumns(columns);
  if (sameColumns(columns, cleaned)) {
    return normalized;
  }
  return { ...normalized, hiddenColumns: cleaned };
}

export function initialState(session: ExplorerSession, settings: ExplorerSettings, home: string): ExplorerState {
  const tabs: Record<string, TabData> = {};
  for (const pane of session.panes) {
    for (const tab of pane.tabs) {
      tabs[tab.id] = emptyTabData();
    }
  }
  return {
    session,
    settings: prepareExplorerSettings(settings),
    tabs,
    cut: [],
    confirm: null,
    batchRename: null,
    driveDialog: null,
    bleach: null,
    alias: null,
    pasteUrl: null,
    newItem: null,
    shortcut: null,
    templatesDir: null,
    settingsOpen: false,
    deepSearchOpen: false,
    contextMenuEditor: false,
    contextMenu: null,
    notice: null,
    sidebarRename: null,
    imageConvert: null,
    patternSelect: null,
    quickLook: null,
    basket: [],
    basketOpen: false,
    commandPaletteOpen: false,
    activityLogOpen: false,
    conflictOpen: false,
    undoStack: [],
    redoStack: [],
    activityLog: [],
    home,
  };
}

export function activeTab(pane: PaneState) {
  return pane.tabs.find((tab) => tab.id === pane.activeTabId) ?? pane.tabs[0];
}

export function tabLabel(tab: Pick<PaneTab, "kind" | "path" | "query">) {
  switch (tab.kind) {
    case "this-pc":
      return "This PC";
    case "recycle-bin":
      return "Recycle Bin";
    case "search":
      return tab.query ? `Search: ${tab.query}` : "Deep Search";
    default:
      return nameOf(tab.path) || tab.path;
  }
}

let noticeId = 0;

function updatePane(state: ExplorerState, index: number, update: (pane: PaneState) => PaneState): ExplorerState {
  const pane = state.session.panes[index];
  if (!pane) {
    return state;
  }
  const panes = state.session.panes.slice();
  panes[index] = update(pane);
  return { ...state, session: { ...state.session, panes } };
}

function updateTab(pane: PaneState, tabId: string, update: (tab: PaneTab) => PaneTab): PaneState {
  return { ...pane, tabs: pane.tabs.map((tab) => (tab.id === tabId ? update(tab) : tab)) };
}

function updateData(state: ExplorerState, tabId: string, update: (data: TabData) => TabData): ExplorerState {
  const current = state.tabs[tabId] ?? emptyTabData();
  return { ...state, tabs: { ...state.tabs, [tabId]: update(current) } };
}

function findTab(state: ExplorerState, tabId: string) {
  for (const pane of state.session.panes) {
    const tab = pane.tabs.find((each) => each.id === tabId);
    if (tab) {
      return tab;
    }
  }
  return null;
}

function sameLocation(left: TabLocation, right: TabLocation) {
  return left.kind === right.kind && pathKey(left.path) === pathKey(right.path);
}

function recordRecentFolder(recent: RecentFolder[] | undefined, path: string): RecentFolder[] {
  const clean = normalizePath(path);
  if (!clean || isArchiveVirtualPath(clean)) {
    return recent ?? [];
  }
  const key = pathKey(clean);
  const existing = (recent ?? []).find((r) => pathKey(r.path) === key);
  const rest = (recent ?? []).filter((r) => pathKey(r.path) !== key);
  const next: RecentFolder = {
    path: clean,
    visits: (existing?.visits ?? 0) + 1,
    lastVisited: Date.now(),
  };
  return [next, ...rest].slice(0, 80);
}

/** Moves the tab to `location` and clears what it showed before. */
function goTo(state: ExplorerState, paneIndex: number, location: TabLocation, push: boolean, select: string | null, rename: boolean) {
  const pane = state.session.panes[paneIndex];
  if (!pane) {
    return state;
  }
  const tab = activeTab(pane);
  const next = cleanLocation(location);
  const nextState = updatePane(state, paneIndex, (current) =>
    updateTab(current, tab.id, (each) => {
      if (!push) {
        return { ...each, kind: next.kind, path: next.path, flatView: false };
      }
      const history = each.history.slice(0, each.historyIndex + 1);
      history.push(next);
      const trimmed = history.slice(-HISTORY_LIMIT);
      return { ...each, kind: next.kind, path: next.path, flatView: false, history: trimmed, historyIndex: trimmed.length - 1 };
    }),
  );
  const previous = nextState.tabs[tab.id] ?? emptyTabData();
  const recentFolders =
    next.kind === "folder" && next.path ? recordRecentFolder(nextState.session.recentFolders, next.path) : nextState.session.recentFolders;
  return {
    ...nextState,
    session: { ...nextState.session, activePane: paneIndex, recentFolders },
    tabs: {
      ...nextState.tabs,
      // Keep the current listing up until the new folder arrives, so the view does not blank out.
      [tab.id]: {
        ...previous,
        loading: true,
        error: null,
        version: previous.version + 1,
        selected: [],
        focused: null,
        anchor: null,
        renaming: null,
        filter: "",
        recursiveFind: false,
        pendingSelect: select,
        pendingRename: rename,
      },
    },
  };
}

function settleSelection(data: TabData, listing: DirListing): TabData {
  const byKey = new Map(listing.entries.map((entry) => [pathKey(entry.path), entry.path]));
  const keep = (path: string | null) => (path ? (byKey.get(pathKey(path)) ?? null) : null);
  let selected = data.selected.map((path) => keep(path)).filter((path): path is string => path !== null);
  let focused = keep(data.focused);
  let anchor = keep(data.anchor);
  let renaming = keep(data.renaming);
  let pendingSelect = data.pendingSelect;
  let pendingRename = data.pendingRename;
  const wanted = keep(data.pendingSelect);
  if (wanted) {
    selected = [wanted];
    focused = wanted;
    anchor = wanted;
    if (pendingRename) {
      renaming = wanted;
    }
    pendingSelect = null;
    pendingRename = false;
  }
  return { ...data, listing, loading: false, error: null, selected, focused, anchor, renaming, pendingSelect, pendingRename };
}

/** Opens a folder Windows handed the app. An existing tab for that folder is focused. */
function openLaunched(state: ExplorerState, folder: string, select: string | null): ExplorerState {
  if (isRecycleBinPath(folder) || isThisPcPath(folder)) {
    return explorerReducer(state, {
      type: "openTab",
      pane: state.session.activePane,
      location: isThisPcPath(folder) ? { kind: "this-pc", path: "" } : { kind: "recycle-bin", path: "" },
      activate: true,
    });
  }
  const path = normalizePath(folder);
  if (!path) {
    return state;
  }
  const wanted = pathKey(path);
  const selected = select ? normalizePath(select) : null;
  for (let paneIndex = 0; paneIndex < state.session.panes.length; paneIndex += 1) {
    const pane = state.session.panes[paneIndex];
    const tab = pane.tabs.find((item) => item.kind === "folder" && pathKey(item.path) === wanted);
    if (!tab) {
      continue;
    }
    const activated = updatePane(state, paneIndex, (current) => ({ ...current, activeTabId: tab.id }));
    const refreshed = updateData(activated, tab.id, (data) => ({
      ...data,
      version: data.version + 1,
      pendingSelect: selected ?? data.pendingSelect,
    }));
    return { ...refreshed, session: { ...refreshed.session, activePane: paneIndex } };
  }
  return explorerReducer(state, {
    type: "openTab",
    pane: state.session.activePane,
    location: { kind: "folder", path },
    select: selected ?? undefined,
  });
}

/** Removes tabs from one pane. The last tab stays unless `replace` opens a new This PC tab. */
function closeTabs(state: ExplorerState, paneIndex: number, tabIds: string[], replace: boolean): ExplorerState {
  const pane = state.session.panes[paneIndex];
  if (!pane || tabIds.length === 0) {
    return state;
  }
  const remove = new Set(tabIds);
  const kept = pane.tabs.filter((tab) => !remove.has(tab.id));
  if (kept.length === pane.tabs.length) {
    return state;
  }
  if (kept.length === 0 && !replace) {
    return state;
  }
  const data = { ...state.tabs };
  for (const tab of pane.tabs) {
    if (remove.has(tab.id)) {
      delete data[tab.id];
    }
  }
  let tabs = kept;
  if (tabs.length === 0) {
    const fresh = createTab({ kind: "this-pc", path: "" }, state.settings.defaultView);
    tabs = [fresh];
    data[fresh.id] = emptyTabData();
  }
  const activeIndex = pane.tabs.findIndex((tab) => tab.id === pane.activeTabId);
  const activeTabId = tabs.some((tab) => tab.id === pane.activeTabId) ? pane.activeTabId : tabs[Math.min(Math.max(activeIndex, 0), tabs.length - 1)].id;
  const next = updatePane({ ...state, tabs: data }, paneIndex, (current) => ({ ...current, tabs, activeTabId }));
  return next;
}

export function explorerReducer(state: ExplorerState, action: ExplorerAction): ExplorerState {
  switch (action.type) {
    case "navigate": {
      const pane = state.session.panes[action.pane];
      if (!pane) {
        return state;
      }
      const tab = activeTab(pane);
      if (sameLocation(tab, cleanLocation(action.location))) {
        const refreshed = updateData(state, tab.id, (data) => ({
          ...data,
          version: data.version + 1,
          pendingSelect: action.select ?? data.pendingSelect,
          pendingRename: action.rename ?? data.pendingRename,
        }));
        return { ...refreshed, session: { ...refreshed.session, activePane: action.pane } };
      }
      return goTo(state, action.pane, action.location, true, action.select ?? null, action.rename ?? false);
    }
    case "history": {
      const pane = state.session.panes[action.pane];
      if (!pane) {
        return state;
      }
      const tab = activeTab(pane);
      const index = tab.historyIndex + action.delta;
      const location = tab.history[index];
      if (!location) {
        return state;
      }
      const selectChild = action.delta < 0 && tab.kind === "folder" ? tab.path : null;
      const moved = goTo(state, action.pane, location, false, selectChild, false);
      return updatePane(moved, action.pane, (current) => updateTab(current, tab.id, (each) => ({ ...each, historyIndex: index })));
    }
    case "openLaunched":
      return openLaunched(state, action.folder, action.select ?? null);
    case "openTab": {
      const pane = state.session.panes[action.pane];
      if (!pane) {
        return state;
      }
      const view = activeTab(pane)?.view ?? state.settings.defaultView;
      const tab = createTab(action.location, view, action.query);
      const index = pane.tabs.findIndex((each) => each.id === pane.activeTabId);
      const withTab = updatePane(state, action.pane, (current) => {
        const tabs = current.tabs.slice();
        tabs.splice(index + 1, 0, tab);
        return { ...current, tabs, activeTabId: action.activate === false ? current.activeTabId : tab.id };
      });
      const recentFolders =
        tab.kind === "folder" && tab.path ? recordRecentFolder(withTab.session.recentFolders, tab.path) : withTab.session.recentFolders;
      return {
        ...withTab,
        session: { ...withTab.session, activePane: action.activate === false ? withTab.session.activePane : action.pane, recentFolders },
        tabs: { ...withTab.tabs, [tab.id]: { ...emptyTabData(), pendingSelect: action.select ?? null } },
      };
    }
    case "closeTab":
      return closeTabs(state, action.pane, [action.tabId], false);
    case "closeTabs":
      return closeTabs(state, action.pane, action.tabIds, action.replace === true);
    case "closeAllTabs": {
      let next = state;
      for (let pane = 0; pane < state.session.panes.length; pane += 1) {
        const ids = next.session.panes[pane]?.tabs.map((tab) => tab.id) ?? [];
        next = closeTabs(next, pane, ids, true);
      }
      return next;
    }
    case "activateTab": {
      const next = updatePane(state, action.pane, (pane) => ({ ...pane, activeTabId: action.tabId }));
      const refreshed = updateData(next, action.tabId, (data) => ({ ...data, version: data.version + 1 }));
      return { ...refreshed, session: { ...refreshed.session, activePane: action.pane } };
    }
    case "cycleTab": {
      const pane = state.session.panes[action.pane];
      if (!pane || pane.tabs.length < 2) {
        return state;
      }
      const index = pane.tabs.findIndex((tab) => tab.id === pane.activeTabId);
      const target = pane.tabs[(index + action.delta + pane.tabs.length) % pane.tabs.length];
      return explorerReducer(state, { type: "activateTab", pane: action.pane, tabId: target.id });
    }
    case "moveTab":
      return updatePane(state, action.pane, (pane) => {
        const tabs = pane.tabs.slice();
        const [moved] = tabs.splice(action.from, 1);
        if (!moved) {
          return pane;
        }
        tabs.splice(clamp(action.to, 0, tabs.length), 0, moved);
        return { ...pane, tabs };
      });
    case "transferTab": {
      if (action.fromPane === action.toPane) {
        return state;
      }
      const fromPane = state.session.panes[action.fromPane];
      const toPane = state.session.panes[action.toPane];
      const moving = fromPane?.tabs[action.from];
      if (!fromPane || !toPane || !moving) {
        return state;
      }
      let sourceTabs = fromPane.tabs.filter((_, index) => index !== action.from);
      let tabs = state.tabs;
      if (sourceTabs.length === 0) {
        const replacement = createTab({ kind: moving.kind, path: moving.path }, moving.view, moving.query);
        sourceTabs = [replacement];
        tabs = { ...tabs, [replacement.id]: emptyTabData() };
      }
      const sourceActive =
        fromPane.activeTabId === moving.id ? sourceTabs[Math.min(action.from, sourceTabs.length - 1)].id : fromPane.activeTabId;
      const destTabs = toPane.tabs.slice();
      destTabs.splice(clamp(action.to, 0, destTabs.length), 0, moving);
      const panes = state.session.panes.slice();
      panes[action.fromPane] = { ...fromPane, tabs: sourceTabs, activeTabId: sourceActive };
      panes[action.toPane] = { ...toPane, tabs: destTabs, activeTabId: moving.id };
      return { ...state, tabs, session: { ...state.session, panes, activePane: action.toPane } };
    }
    case "activatePane":
      if (action.pane === state.session.activePane || !state.session.panes[action.pane]) {
        return state;
      }
      return { ...state, session: { ...state.session, activePane: action.pane } };
    case "setPaneCount": {
      const count = clamp(action.count, 1, MAX_PANES);
      const panes = state.session.panes.slice(0, count);
      const tabs = { ...state.tabs };
      const source = activeTab(state.session.panes[state.session.activePane] ?? state.session.panes[0]);
      while (panes.length < count) {
        const pane = createPane(source ? { kind: source.kind, path: source.path } : { kind: "this-pc", path: "" }, state.settings.defaultView);
        tabs[pane.tabs[0].id] = emptyTabData();
        panes.push(pane);
      }
      for (const pane of state.session.panes.slice(count)) {
        for (const tab of pane.tabs) {
          delete tabs[tab.id];
        }
      }
      return {
        ...state,
        tabs,
        settings: { ...state.settings, paneCount: count },
        session: {
          ...state.session,
          panes,
          paneSizes: equalSizes(count),
          collapsedPane: null,
          previewHeights: previewHeights(state.session.previewHeights, count),
          previewCollapsed: previewCollapsed(state.session.previewCollapsed, count),
          activePane: Math.min(state.session.activePane, count - 1),
        },
      };
    }
    case "layout":
      return {
        ...state,
        session: {
          ...state.session,
          ...action.patch,
          sidebarWidth: clamp(action.patch.sidebarWidth ?? state.session.sidebarWidth, SIDEBAR_WIDTH.min, SIDEBAR_WIDTH.max),
          sidebarCollapsed: action.patch.sidebarCollapsed !== undefined ? action.patch.sidebarCollapsed === true : state.session.sidebarCollapsed,
          previewWidth: clamp(action.patch.previewWidth ?? state.session.previewWidth, PREVIEW_WIDTH.min, PREVIEW_WIDTH.max),
          previewHeights: previewHeights(action.patch.previewHeights ?? state.session.previewHeights, state.session.panes.length),
          previewCollapsed: previewCollapsed(action.patch.previewCollapsed ?? state.session.previewCollapsed, state.session.panes.length),
          collapsedPane: collapsedPaneIndex(
            action.patch.collapsedPane !== undefined ? action.patch.collapsedPane : state.session.collapsedPane,
            state.session.panes.length,
          ),
        },
      };
    case "columnWidth": {
      const column = COLUMNS.find((each) => each.id === action.column);
      const width = Math.round(Math.max(column?.min ?? 40, action.width));
      return { ...state, session: { ...state.session, columnWidths: { ...state.session.columnWidths, [action.column]: width } } };
    }
    case "toggleColumn": {
      if (action.column === "name") {
        return state;
      }
      const current = state.settings.hiddenColumns ?? state.session.hiddenColumns;
      const hiddenColumns = current.includes(action.column)
        ? current.filter((column) => column !== action.column)
        : [...current, action.column];
      return {
        ...state,
        settings: { ...state.settings, hiddenColumns },
        session: { ...state.session, hiddenColumns },
      };
    }
    case "detailsLayout": {
      const hiddenColumns = cleanHiddenColumns(action.hiddenColumns);
      const columnWidths: Partial<Record<ColumnId, number>> = {};
      for (const column of COLUMNS) {
        const width = action.columnWidths[column.id];
        if (typeof width === "number" && Number.isFinite(width)) {
          columnWidths[column.id] = Math.round(Math.max(column.min, width));
        }
      }
      return {
        ...state,
        settings: { ...state.settings, hiddenColumns },
        session: { ...state.session, hiddenColumns, columnWidths, detailsLayout: repairDetailsLayout(action.layout) },
      };
    }
    case "setView":
      return updatePane(state, action.pane, (pane) => updateTab(pane, pane.activeTabId, (tab) => ({ ...tab, view: action.view })));
    case "setSort":
      return updatePane(state, action.pane, (pane) => updateTab(pane, pane.activeTabId, (tab) => ({ ...tab, sort: action.sort })));
    case "setQuery": {
      const panes = state.session.panes.map((pane) =>
        pane.tabs.some((tab) => tab.id === action.tabId) ? updateTab(pane, action.tabId, (tab) => ({ ...tab, query: action.query })) : pane,
      );
      return { ...state, session: { ...state.session, panes } };
    }
    case "loading":
      return updateData(state, action.tabId, (data) => ({ ...data, loading: true }));
    case "loaded": {
      const tab = findTab(state, action.tabId);
      if (!tab || tab.kind !== "folder" || pathKey(tab.path) !== pathKey(action.listing.path)) {
        return state;
      }
      const withData = updateData(state, action.tabId, (data) => settleSelection(data, action.listing));
      if (tab.path === action.listing.path) {
        return withData;
      }
      const panes = withData.session.panes.map((pane) =>
        updateTab(pane, action.tabId, (each) => ({ ...each, path: action.listing.path })),
      );
      return { ...withData, session: { ...withData.session, panes } };
    }
    case "failed": {
      const tab = findTab(state, action.tabId);
      if (!tab || pathKey(tab.path) !== pathKey(action.path)) {
        return state;
      }
      return updateData(state, action.tabId, (data) => ({ ...data, loading: false, listing: null, error: action.error }));
    }
    case "refresh": {
      const keys = action.folders ? new Set(action.folders.map(pathKey)) : null;
      const tabs = { ...state.tabs };
      for (const pane of state.session.panes) {
        for (const tab of pane.tabs) {
          if (tab.kind !== "folder" || (keys && !keys.has(pathKey(tab.path)))) {
            continue;
          }
          const data = tabs[tab.id] ?? emptyTabData();
          tabs[tab.id] = { ...data, version: data.version + 1 };
        }
      }
      return { ...state, tabs };
    }
    case "select":
      return updateData(state, action.tabId, (data) => ({
        ...data,
        selected: action.selected,
        focused: action.focused === undefined ? data.focused : action.focused,
        anchor: action.anchor === undefined ? data.anchor : action.anchor,
      }));
    case "filter":
      return updateData(state, action.tabId, (data) => ({
        ...data,
        filter: action.filter,
        recursiveFind: action.recursiveFind ?? data.recursiveFind,
      }));
    case "rename":
      return updateData(state, action.tabId, (data) => ({ ...data, renaming: action.path }));
    case "expectSelect":
      return updateData(state, action.tabId, (data) => {
        const entry = data.listing?.entries.find((each) => pathKey(each.path) === pathKey(action.path));
        if (entry) {
          return {
            ...data,
            selected: [entry.path],
            focused: entry.path,
            anchor: entry.path,
            renaming: action.rename ? entry.path : data.renaming,
            version: data.version + 1,
          };
        }
        return { ...data, pendingSelect: action.path, pendingRename: !!action.rename, version: data.version + 1 };
      });
    case "sizes":
      return updateData(state, action.tabId, (data) => ({ ...data, sizes: { ...data.sizes, ...action.sizes } }));
    case "settings": {
      const prepared = prepareExplorerSettings(action.settings);
      const hiddenColumns = prepared.hiddenColumns ?? state.settings.hiddenColumns ?? state.session.hiddenColumns;
      const settings = prepared.hiddenColumns === hiddenColumns ? prepared : { ...prepared, hiddenColumns };
      const session = sameColumns(state.session.hiddenColumns, hiddenColumns) ? state.session : { ...state.session, hiddenColumns };
      return { ...state, settings, session };
    }
    case "cut":
      return { ...state, cut: action.paths.map(pathKey) };
    case "confirm":
      return { ...state, confirm: action.request };
    case "batchRename":
      return { ...state, batchRename: action.paths };
    case "driveDialog":
      return { ...state, driveDialog: action.request };
    case "driveLetterChanged": {
      const remap = (path: string) => path.slice(0, 2).toUpperCase() === action.from ? action.to + path.slice(2) : path;
      const tabs = { ...state.tabs };
      const panes = state.session.panes.map((pane) => ({
        ...pane,
        tabs: pane.tabs.map((tab) => {
          const path = remap(tab.path);
          // Drop stale entries and selections before the watcher reloads this folder.
          if (path !== tab.path) tabs[tab.id] = emptyTabData();
          return { ...tab, path, history: tab.history.map((entry) => ({ ...entry, path: remap(entry.path) })) };
        }),
      }));
      const recentFolders = state.session.recentFolders?.map((entry) => ({ ...entry, path: remap(entry.path) }));
      return {
        ...state,
        session: { ...state.session, panes, recentFolders },
        tabs,
        basket: state.basket.map(remap),
        driveDialog: null,
        notice: { id: ++noticeId, text: `Windows changed the drive letter from ${action.from} to ${action.to}`, tone: "info" },
      };
    }
    case "bleach":
      return { ...state, bleach: action.paths };
    case "alias":
      return { ...state, alias: action.request };
    case "pasteUrl":
      return { ...state, pasteUrl: action.request };
    case "newItem":
      return { ...state, newItem: action.pane };
    case "shortcut":
      return { ...state, shortcut: action.pane };
    case "templatesDir":
      return { ...state, templatesDir: action.path };
    case "settingsOpen":
      return { ...state, settingsOpen: action.open };
    case "deepSearch":
      return { ...state, deepSearchOpen: action.open };
    case "contextMenuEditor":
      return { ...state, contextMenuEditor: action.open };
    case "contextMenu":
      return { ...state, contextMenu: action.menu };
    case "notice":
      return {
        ...state,
        notice: action.text ? { id: ++noticeId, text: action.text, tone: action.tone ?? "info" } : null,
      };
    case "sidebarRename":
      return { ...state, sidebarRename: action.target };
    case "setGroupBy":
      return updatePane(state, action.pane, (pane) => updateTab(pane, pane.activeTabId, (tab) => ({ ...tab, groupBy: action.groupBy })));
    case "toggleFlatView": {
      const pane = state.session.panes[action.pane];
      const currentTab = pane ? activeTab(pane) : null;
      if (!currentTab || currentTab.kind !== "folder" || isArchiveVirtualPath(currentTab.path)) {
        return state;
      }
      const nextState = updatePane(state, action.pane, (p) => updateTab(p, currentTab.id, (t) => ({ ...t, flatView: !t.flatView })));
      return updateData(nextState, currentTab.id, (data) => ({ ...data, loading: true, version: data.version + 1 }));
    }
    case "imageConvert":
      return { ...state, imageConvert: action.request };
    case "patternSelect":
      return { ...state, patternSelect: action.pane };
    case "quickLook":
      return { ...state, quickLook: action.pane === null ? null : { pane: action.pane } };
    case "basketAdd": {
      const seen = new Set(state.basket.map(pathKey));
      const added = action.paths.filter((p) => p && !isArchiveVirtualPath(p) && !seen.has(pathKey(p)));
      if (added.length === 0) {
        return { ...state, basketOpen: true };
      }
      return { ...state, basket: [...state.basket, ...added], basketOpen: true };
    }
    case "basketRemove":
      return { ...state, basket: state.basket.filter((p) => pathKey(p) !== pathKey(action.path)) };
    case "basketClear":
      return { ...state, basket: [] };
    case "basketOpen":
      return { ...state, basketOpen: action.open };
    case "commandPalette":
      return { ...state, commandPaletteOpen: action.open };
    case "activityLogOpen":
      return { ...state, activityLogOpen: action.open };
    case "conflictOpen":
      return { ...state, conflictOpen: action.open };
    case "recordOperation": {
      const undoStack = action.entry ? [...state.undoStack, action.entry].slice(-50) : state.undoStack;
      const redoStack = action.entry ? [] : state.redoStack;
      const activityLog = action.activity ? [action.activity, ...state.activityLog].slice(0, 100) : state.activityLog;
      return { ...state, undoStack, redoStack, activityLog };
    }
    case "undoApplied": {
      const undoStack = state.undoStack.filter((item) => item.id !== action.id);
      const redoStack = action.redoEntry ? [...state.redoStack, action.redoEntry].slice(-50) : state.redoStack;
      const activityLog = action.activity ? [action.activity, ...state.activityLog].slice(0, 100) : state.activityLog;
      return { ...state, undoStack, redoStack, activityLog };
    }
    case "redoApplied": {
      const redoStack = state.redoStack.filter((item) => item.id !== action.id);
      const undoStack = action.undoEntry ? [...state.undoStack, action.undoEntry].slice(-50) : state.undoStack;
      const activityLog = action.activity ? [action.activity, ...state.activityLog].slice(0, 100) : state.activityLog;
      return { ...state, undoStack, redoStack, activityLog };
    }
    case "logActivity":
      return { ...state, activityLog: [action.activity, ...state.activityLog].slice(0, 100) };
    case "clearActivityLog":
      return { ...state, activityLog: [] };
    default:
      return state;
  }
}

type ExplorerContextValue = {
  state: ExplorerState;
  dispatch: Dispatch<ExplorerAction>;
};

export const ExplorerContext = createContext<ExplorerContextValue | null>(null);

export function useExplorer() {
  const value = useContext(ExplorerContext);
  if (!value) {
    throw new Error("useExplorer must be used inside the explorer page");
  }
  return value;
}
