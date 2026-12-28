import type { ExplorerView } from "./app";

export type RunFileRequest = {
  path: string;
  command: string;
  asAdministrator: boolean;
};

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
  linkKind?: "symlink" | "junction";
  cloudOnly: boolean;
  /** Lowercase, without the dot. Empty for folders. */
  extension: string;
  /** Relative subfolder path from the root folder in Flat View. */
  relativeDir?: string;
};

export type HardLinkPaths = string[];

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

export type MovedPair = {
  from: string;
  to: string;
};

export type OpResult = {
  /** Paths that exist after the operation. */
  created: string[];
  /** The user cancelled part of it. */
  aborted: boolean;
  /** Source -> destination pairs for moves (used for accurate Undo). */
  movedPairs?: MovedPair[];
};

/** What the program under the cursor did with a drag that left the window. */
export type DragOutEffect = "copy" | "move" | "link" | "none";

export type DragOutResult = {
  effect: DragOutEffect;
};

export type TransferPhase = "queued" | "measuring" | "running" | "paused" | "conflict" | "done";

/** File operation progress. Removal jobs count items and have no byte rate. */
export type TransferProgress = {
  id: number;
  phase: TransferPhase;
  kind: "copy" | "move" | "extract" | "compress" | "sevenZip" | "delete" | "recycle";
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
  paused?: boolean;
  error?: string | null;
};

export type TransferConflict = {
  jobId: number;
  kind: "copy" | "move" | "extract";
  sourcePath: string;
  destPath: string;
  sourceSize: number;
  destSize: number;
  sourceModified: number;
  destModified: number;
  isDir: boolean;
  remaining: number;
};

export type ConflictResolution = "replace" | "keep-newer" | "rename" | "skip" | "cancel";

export type ImageFormat = "png" | "jpg" | "webp" | "keep";

export type ImageTransformRequest = {
  paths: string[];
  format: ImageFormat;
  maxWidth?: number | null;
  maxHeight?: number | null;
  scalePercent?: number | null;
  quality?: number | null;
  overwrite?: boolean;
};

export type ImageTransformFailed = {
  path: string;
  reason: string;
};

export type ImageTransformResult = {
  created: string[];
  failed: ImageTransformFailed[];
};

export type IconResult = {
  key: string;
  data: string | null;
};

/** The MIME type Windows associates with an extension. */
export type ContentTypeResult = {
  extension: string;
  mime: string | null;
};

export type TextEncoding = "Utf8" | "Utf8Bom" | "Utf16Le" | "Utf16Be";

export type PngCopy = { path: string; pngBase64: string };

export type TextSave = {
  path: string;
  encoding: TextEncoding;
  text: string;
  /** Exact decoded source, or null for a destination chosen in Save As. */
  original: string | null;
};

export type TextPreview = {
  encoding: TextEncoding | null;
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

export type CodeRunStarted = {
  id: string;
};

export type CodeRunOutput = {
  id: string;
  stream: "stdout" | "stderr";
  text: string;
};

export type CodeRunExit = {
  id: string;
  code: number | null;
  error: string | null;
};

export type SevenZipAction = "open" | "extract" | "here" | "folder" | "test" | "add" | "sevenZip" | "zip";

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

export type GroupBy = "none" | "type" | "modified" | "size" | "name";

export type SortState = {
  key: SortKey;
  descending: boolean;
};

export type RecentFolder = {
  path: string;
  visits: number;
  lastVisited: number;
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
  /** Group headers in list view. */
  groupBy?: GroupBy;
  /** Flat / Branch view showing all nested files. */
  flatView?: boolean;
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
  /** Recently visited folders for fuzzy jump and frecency ranking. */
  recentFolders?: RecentFolder[];
};
