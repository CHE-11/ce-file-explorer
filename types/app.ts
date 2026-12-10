import type { ColumnId } from "./explorer";
import type { CaseMode, CaseTarget, RenameKind } from "./rename";

export type RenamePreset = {
  id: string;
  name: string;
  kind: RenameKind;
  text: string;
  replacement: string;
  start: number;
  pad: number;
  caseMode?: CaseMode;
  caseTarget?: CaseTarget;
  caseInsensitive?: boolean;
};

export type FavoriteItem = {
  id: string;
  label: string;
  path: string;
  /** A sidebar icon id. Omitted keeps the Windows icon for this folder. */
  icon?: string;
};

export type FavoriteGroup = {
  id: string;
  name: string;
  collapsed: boolean;
  items: FavoriteItem[];
};

/** `details` is the Default list and `grid` is the thumbnail grid. The rest are list variants. */
export type ExplorerView = "name-only" | "details" | "detailed" | "thumbs-details" | "adaptive" | "grid" | "powershell";

/** Where the preview sits when only one pane is open. Split panes always use the bottom of each pane. */
export type PreviewPlacement = "side" | "bottom";

/** One row in the right-click menu. An empty `contextMenu` keeps the built-in menu. */
export type ContextMenuEntry = {
  id: string;
  kind: "builtin" | "separator" | "open" | "script";
  /** Built-in command id when `kind` is `builtin`. */
  builtin: string;
  label: string;
  /** A program path for Open in, or a command line for a script. */
  target: string;
  enabled: boolean;
};

/** What was right-clicked: one file, one folder (or empty space in an open folder), several items, or a sidebar drive or alias. */
export type ContextMenuMode = "file" | "folder" | "multiple" | "sidebar";

/** One right-click menu per mode. An empty list keeps that built-in menu. */
export type ContextMenus = Record<ContextMenuMode, ContextMenuEntry[]>;

/** The `explorer` section of `ce-file-explorer.json`. */
export type ExplorerSettings = {
  favoriteGroups: FavoriteGroup[];
  showHidden: boolean;
  showSystem: boolean;
  showExtensions: boolean;
  /** Measure folders and show their size in the Size column. */
  folderSizes: boolean;
  confirmDelete: boolean;
  defaultView: ExplorerView;
  /** One to three panes side by side. */
  paneCount: number;
  previewVisible: boolean;
  /** Side or bottom. Split panes ignore this and preview along the bottom of each pane. */
  previewPlacement: PreviewPlacement;
  /** The Drives section in the sidebar is collapsed. */
  drivesCollapsed: boolean;
  /** Folders stay above files. Off mixes them into the current sort. */
  foldersOnTop: boolean;
  /** Double-clicking a tab closes it. On when an older file omits the key. */
  closeTabOnDoubleClick: boolean;
  /** The single menu of older builds. Read once and split into `contextMenus`. */
  contextMenu?: ContextMenuEntry[];
  /** Custom right-click menus by mode. An empty list keeps that built-in menu. */
  contextMenus: ContextMenus;
  /**
   * Columns hidden in the details list. Name cannot be hidden.
   * Omitted on an older file; the list saved with the session is copied once.
   */
  hiddenColumns?: ColumnId[];
  /** Saved Batch Rename presets. */
  renamePresets?: RenamePreset[];
  /** Use the in-app transfer queue and conflict resolver instead of Windows shell progress. */
  inAppTransfers?: boolean;
};

/** Whether this copy opens folders and drives for the current Windows account. */
export type DefaultExplorerStatus = {
  /** Folders and drives both open with this copy. */
  registered: boolean;
  /** This copy owns at least one of those registrations. */
  owned: boolean;
  /** The folder command currently registered, or empty when Windows Explorer still handles folders. */
  command: string;
};

/** A folder Windows asked the app to open. `select` is a file to highlight inside it. */
export type LaunchRequest = {
  folder: string;
  select: string | null;
};

/** What a Deep Search window is opened with. `opener` is the label of the explorer window that opened it. */
export type DeepSearchWindowSeed = {
  query: string;
  opener: string;
};

/** Sent from a Deep Search window to an explorer window to show a result there. */
export type DeepSearchNavigate = {
  folder: string;
  select: string | null;
};

export type AppSettings = {
  settingsFolder: string;
  settingsFile: string;
  shared: boolean;
  warning: string | null;
  fontZoom: number;
  density: string;
  explorerDensity: string;
  /** Text size for the file list and thumbnail view. An older file omits this and matches `fontZoom`. */
  explorerZoom: number;
  /** Height of each file row, in pixels. An older file omits this and rows stay 24 px. */
  explorerRowHeight: number;
  fontFamily: string;
  fontWeight: number;
  explorerFontWeight: number;
  sidebarFontWeight: number;
  sidebarZoom: number;
  sidebarDensity: string;
  /** Vertical space between sidebar groups, in pixels. */
  sidebarGroupSpacing: number;
  theme: string;
  colorMode: string;
  explorer: ExplorerSettings;
};
