import type { ExplorerView } from "./app";

/** One file or folder in a listing. Times are Unix seconds. */
export type FsEntry = {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: number;
  created: number;
  accessed: number;
  attributes: number;
  /** Like `d-r--`: directory, archive, read-only, hidden, system. */
  attributeText: string;
  hidden: boolean;
  system: boolean;
  link: boolean;
  cloudOnly: boolean;
  /** Lowercase, without the dot. Empty for folders. */
  extension: string;
};

export type DirListing = {
  path: string;
  parent: string | null;
  entries: FsEntry[];
  free: number | null;
  total: number | null;
};

export type KnownFolder = {
  id: string;
  label: string;
  path: string;
};

export type OpResult = {
  /** Paths that exist after the operation. */
  created: string[];
  /** The user cancelled part of it. */
  aborted: boolean;
};

export type TransferPhase = "measuring" | "running" | "done";

/** Copy or move progress, including the write speed for the chart. */
export type TransferProgress = {
  id: number;
  phase: TransferPhase;
  kind: "copy" | "move";
  dest: string;
  current: string;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  bytesPerSecond: number;
  /** 0 to 1. Used when the byte total is still unknown. */
  fraction: number;
  aborted: boolean;
  failed: boolean;
};

export type IconResult = {
  key: string;
  data: string | null;
};

export type TextPreview = {
  text: string;
  truncated: boolean;
  binary: boolean;
  size: number;
};

export type FileDetails = {
  company: string | null;
  description: string | null;
  product: string | null;
  version: string | null;
};

export type ClipboardFiles = {
  paths: string[];
  /** The files were cut, so pasting moves them. */
  cut: boolean;
};

export type MenuResult = {
  /** Canonical verb of the chosen item, like `open`, `delete`, or `rename`. */
  verb: string | null;
  invoked: boolean;
};

export type ModifierKeys = {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
};

export type SortKey = "name" | "extension" | "size" | "modified" | "created" | "attributes";

export type SortState = {
  key: SortKey;
  descending: boolean;
};

/** What a tab shows: a folder, the drive list, a Deep Search, or the Recycle Bin. */
export type TabKind = "folder" | "this-pc" | "search" | "recycle-bin";

export type PaneTab = {
  id: string;
  kind: TabKind;
  /** The folder for `folder` tabs, and the search scope for `search` tabs. */
  path: string;
  view: ExplorerView;
  sort: SortState;
  /** Locations visited in this tab, oldest first. */
  history: TabLocation[];
  historyIndex: number;
  /** The Deep Search query of a `search` tab. */
  query?: string;
};

export type TabLocation = {
  kind: TabKind;
  path: string;
};

export type PaneState = {
  id: string;
  tabs: PaneTab[];
  activeTabId: string;
};

export type ColumnId = "name" | "extension" | "size" | "age" | "modified" | "created" | "attributes";

/** How the details list is drawn. Missing fields keep the built-in layout. */
export type DetailsLayout = {
  /** Row height follows the text. `rowHeight` is used when this is off. */
  fitText: boolean;
  rowHeight: number;
  showIcon: boolean;
  iconSize: number;
  align: Partial<Record<ColumnId, "left" | "right">>;
};

/** Tabs and layout, kept in the local `settings.json` only. */
export type ExplorerSession = {
  panes: PaneState[];
  activePane: number;
  /** Fractions of the pane area, one per pane, summing to 1. */
  paneSizes: number[];
  /** A pane hidden by the center bar. Null when every pane is open. */
  collapsedPane: number | null;
  sidebarWidth: number;
  /** The left sidebar is folded away. The saved width is kept for when it opens. */
  sidebarCollapsed: boolean;
  previewWidth: number;
  /** Height of the preview along the bottom of each pane, in pixels. */
  previewHeights: number[];
  /** The bottom preview of each pane is folded down to its title bar. */
  previewCollapsed: boolean[];
  columnWidths: Partial<Record<ColumnId, number>>;
  /** The same column list as settings, kept here so this computer still has it. */
  hiddenColumns: ColumnId[];
  /** Details list layout from the file view designer. */
  detailsLayout: DetailsLayout;
};
