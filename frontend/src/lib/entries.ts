import type { FsEntry, GroupBy, SortState } from "../../../types/explorer";
import { pathKey } from "./paths";

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export type VisibleOptions = {
  showHidden: boolean;
  showSystem: boolean;
  filter: string;
  sort: SortState;
  sizes: Record<string, number>;
  /** When set, folders stay above files. Off, they follow the column sort. */
  foldersOnTop: boolean;
};

/** A filter with `*` or `?` is a wildcard pattern. Anything else matches part of the name. */
export function filterMatcher(filter: string) {
  const text = filter.trim().toLowerCase();
  if (!text) {
    return null;
  }
  if (/[*?]/.test(text)) {
    const pattern = text.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
    const regex = new RegExp(`^${pattern}$`, "i");
    return (name: string) => regex.test(name);
  }
  return (name: string) => name.toLowerCase().includes(text);
}

export function entrySize(entry: FsEntry, sizes: Record<string, number>) {
  if (!entry.isDir) {
    return entry.size;
  }
  return sizes[pathKey(entry.path)] ?? -1;
}

export function visibleEntries(entries: FsEntry[], options: VisibleOptions) {
  const match = filterMatcher(options.filter);
  const shown = entries.filter((entry) => {
    if (entry.system && entry.hidden && !options.showSystem) {
      return false;
    }
    if (entry.hidden && !options.showHidden) {
      return false;
    }
    return match ? match(entry.name) : true;
  });
  const { key, descending } = options.sort;
  const direction = descending ? -1 : 1;
  shown.sort((left, right) => {
    if (options.foldersOnTop && left.isDir !== right.isDir) {
      return left.isDir ? -1 : 1;
    }
    let result = 0;
    switch (key) {
      case "extension":
        result = collator.compare(left.extension, right.extension);
        break;
      case "size":
        result = entrySize(left, options.sizes) - entrySize(right, options.sizes);
        break;
      case "modified":
        result = left.modified - right.modified;
        break;
      case "created":
        result = left.created - right.created;
        break;
      case "attributes":
        result = collator.compare(left.attributeText, right.attributeText);
        break;
      default:
        break;
    }
    if (result === 0) {
      result = collator.compare(left.name, right.name);
    }
    return result * direction;
  });
  return shown;
}

export function displayName(entry: FsEntry, showExtensions: boolean) {
  if (showExtensions || entry.isDir || !entry.extension) {
    return entry.name;
  }
  return entry.name.slice(0, entry.name.length - entry.extension.length - 1);
}

const TYPE_NAMES: Record<string, string> = {
  exe: "Application",
  lnk: "Shortcut",
  url: "Internet shortcut",
  txt: "Text",
  md: "Markdown",
  pdf: "PDF",
  zip: "ZIP archive",
  "7z": "7-Zip archive",
  rar: "RAR archive",
  png: "PNG image",
  jpg: "JPEG image",
  jpeg: "JPEG image",
  gif: "GIF image",
  webp: "WebP image",
  svg: "SVG image",
  mp4: "MP4 video",
  mkv: "MKV video",
  mov: "QuickTime video",
  mp3: "MP3 audio",
  wav: "WAV audio",
  flac: "FLAC audio",
  dll: "Application extension",
  json: "JSON",
  docx: "Word document",
  xlsx: "Excel workbook",
  pptx: "PowerPoint presentation",
};

export function typeName(entry: Pick<FsEntry, "isDir" | "extension">) {
  if (entry.isDir) {
    return "Folder";
  }
  if (!entry.extension) {
    return "File";
  }
  return TYPE_NAMES[entry.extension] ?? `${entry.extension.toUpperCase()} file`;
}

export const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif", "jfif"]);
export const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "mkv"]);
export const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "oga", "flac", "m4a", "aac", "opus"]);
export const PDF_EXTENSIONS = new Set(["pdf"]);
/** Files the shell can make a picture of, so the grid asks for a thumbnail instead of the icon. */
export const THUMBNAIL_EXTENSIONS = new Set([
  ...IMAGE_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  "pdf",
  "psd",
  "tif",
  "tiff",
  "heic",
  "cr2",
  "nef",
  "dng",
  "docx",
  "pptx",
  "xlsx",
  "stl",
  "3mf",
]);

export type SelectionState = {
  selected: string[];
  focused: string | null;
  anchor: string | null;
};

/** What a click on `path` does to the selection, Explorer-style. */
export function clickSelection(entries: FsEntry[], current: SelectionState, path: string, ctrl: boolean, shift: boolean): SelectionState {
  if (shift) {
    const anchor = current.anchor ?? current.focused ?? path;
    const range = rangeBetween(entries, anchor, path);
    const selected = ctrl ? union(current.selected, range) : range;
    return { selected, focused: path, anchor };
  }
  if (ctrl) {
    const has = current.selected.includes(path);
    return {
      selected: has ? current.selected.filter((each) => each !== path) : [...current.selected, path],
      focused: path,
      anchor: path,
    };
  }
  return { selected: [path], focused: path, anchor: path };
}

/**
 * Rubber-band selection. `hits` are the paths inside the rectangle.
 * `additive` keeps `base` (the selection when the drag started) and adds the hits.
 */
export function marqueeSelection(
  entries: FsEntry[],
  base: readonly string[],
  hits: readonly string[],
  additive: boolean,
  previous: SelectionState,
): SelectionState {
  const hit = new Set(hits);
  const keep = additive ? new Set(base) : null;
  const selected: string[] = [];
  let lastHit: string | null = null;
  for (const entry of entries) {
    const inside = hit.has(entry.path);
    if (inside || (keep?.has(entry.path) ?? false)) {
      selected.push(entry.path);
    }
    if (inside) {
      lastHit = entry.path;
    }
  }
  return {
    selected,
    focused: lastHit ?? previous.focused,
    anchor: lastHit ?? (additive ? previous.anchor : null),
  };
}

export type FocusMove = number | "home" | "end";

/** Moves the focused row with the keyboard. Shift extends from the anchor; Ctrl moves without selecting. */
export function moveSelection(entries: FsEntry[], current: SelectionState, move: FocusMove, shift: boolean, ctrl: boolean): SelectionState {
  if (entries.length === 0) {
    return current;
  }
  const index = current.focused ? entries.findIndex((entry) => entry.path === current.focused) : -1;
  let next: number;
  if (move === "home") {
    next = 0;
  } else if (move === "end") {
    next = entries.length - 1;
  } else if (index < 0) {
    next = move > 0 ? 0 : entries.length - 1;
  } else {
    next = Math.min(entries.length - 1, Math.max(0, index + move));
  }
  const path = entries[next].path;
  if (ctrl) {
    return { ...current, focused: path };
  }
  if (shift) {
    const anchor = current.anchor ?? current.focused ?? path;
    return { selected: rangeBetween(entries, anchor, path), focused: path, anchor };
  }
  return { selected: [path], focused: path, anchor: path };
}

function rangeBetween(entries: FsEntry[], from: string, to: string) {
  const start = entries.findIndex((entry) => entry.path === from);
  const end = entries.findIndex((entry) => entry.path === to);
  if (start < 0 || end < 0) {
    return [to];
  }
  const [low, high] = start <= end ? [start, end] : [end, start];
  return entries.slice(low, high + 1).map((entry) => entry.path);
}

function union(left: string[], right: string[]) {
  const seen = new Set(left);
  const merged = left.slice();
  for (const item of right) {
    if (!seen.has(item)) {
      seen.add(item);
      merged.push(item);
    }
  }
  return merged;
}

/** The first entry after the focused one whose name starts with `prefix`. */
export function typeAhead(entries: FsEntry[], focused: string | null, prefix: string) {
  const lower = prefix.toLowerCase();
  const start = focused ? entries.findIndex((entry) => entry.path === focused) : -1;
  const ordered = prefix.length > 1 ? [...entries.slice(Math.max(0, start)), ...entries.slice(0, Math.max(0, start))] : [...entries.slice(start + 1), ...entries.slice(0, start + 1)];
  return ordered.find((entry) => entry.name.toLowerCase().startsWith(lower)) ?? null;
}

export type EntryGroup = {
  id: string;
  label: string;
  entries: FsEntry[];
};

const DOC_EXTENSIONS = new Set(["pdf", "txt", "md", "markdown", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "rtf", "odt"]);
const ARCHIVE_EXTS = new Set(["zip", "tar", "tgz", "gz", "7z", "rar", "bz2", "xz"]);
const CODE_EXTENSIONS = new Set(["ts", "tsx", "js", "jsx", "rs", "py", "go", "java", "c", "cpp", "h", "hpp", "cs", "css", "scss", "html", "json", "yaml", "yml", "toml", "sh", "ps1", "sql"]);
const EXEC_EXTENSIONS = new Set(["exe", "msi", "bat", "cmd", "ps1", "lnk"]);

function typeBucket(entry: FsEntry): { id: string; label: string; order: number } {
  if (entry.isDir) {
    return { id: "folders", label: "Folders", order: 0 };
  }
  const ext = entry.extension;
  if (IMAGE_EXTENSIONS.has(ext)) {
    return { id: "images", label: "Images", order: 1 };
  }
  if (VIDEO_EXTENSIONS.has(ext)) {
    return { id: "video", label: "Video", order: 2 };
  }
  if (AUDIO_EXTENSIONS.has(ext)) {
    return { id: "audio", label: "Audio", order: 3 };
  }
  if (DOC_EXTENSIONS.has(ext)) {
    return { id: "docs", label: "Documents", order: 4 };
  }
  if (ARCHIVE_EXTS.has(ext)) {
    return { id: "archives", label: "Archives", order: 5 };
  }
  if (CODE_EXTENSIONS.has(ext)) {
    return { id: "code", label: "Code & Config", order: 6 };
  }
  if (EXEC_EXTENSIONS.has(ext)) {
    return { id: "apps", label: "Applications & Scripts", order: 7 };
  }
  return { id: "other", label: "Other", order: 8 };
}

function dateBucket(modifiedSec: number, nowMs: number): { id: string; label: string; order: number } {
  if (!modifiedSec) {
    return { id: "unknown", label: "Unknown date", order: 6 };
  }
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 6 * 86_400_000;
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();
  const ms = modifiedSec * 1000;
  if (ms >= startOfToday) {
    return { id: "today", label: "Today", order: 0 };
  }
  if (ms >= startOfYesterday) {
    return { id: "yesterday", label: "Yesterday", order: 1 };
  }
  if (ms >= startOfWeek) {
    return { id: "week", label: "Earlier this week", order: 2 };
  }
  if (ms >= startOfMonth) {
    return { id: "month", label: "Earlier this month", order: 3 };
  }
  if (ms >= startOfYear) {
    return { id: "year", label: "Earlier this year", order: 4 };
  }
  return { id: "older", label: "Older", order: 5 };
}

function sizeBucket(entry: FsEntry, sizes: Record<string, number>): { id: string; label: string; order: number } {
  const bytes = entrySize(entry, sizes);
  if (entry.isDir && bytes < 0) {
    return { id: "folders", label: "Folders", order: 0 };
  }
  if (bytes === 0) {
    return { id: "empty", label: "Empty (0 B)", order: 1 };
  }
  if (bytes < 10 * 1024) {
    return { id: "tiny", label: "Tiny (< 10 KB)", order: 2 };
  }
  if (bytes < 1024 * 1024) {
    return { id: "small", label: "Small (< 1 MB)", order: 3 };
  }
  if (bytes < 100 * 1024 * 1024) {
    return { id: "medium", label: "Medium (< 100 MB)", order: 4 };
  }
  if (bytes < 1024 * 1024 * 1024) {
    return { id: "large", label: "Large (< 1 GB)", order: 5 };
  }
  return { id: "huge", label: "Huge (≥ 1 GB)", order: 6 };
}

function nameBucket(entry: FsEntry): { id: string; label: string; order: number } {
  const first = entry.name.trim().charAt(0).toUpperCase();
  if (first >= "A" && first <= "Z") {
    return { id: `letter-${first}`, label: first, order: 1 + first.charCodeAt(0) - 65 };
  }
  return { id: "symbol", label: "0–9 / #", order: 0 };
}

export function groupEntries(entries: FsEntry[], groupBy: GroupBy, sizes: Record<string, number>, nowMs = Date.now()): EntryGroup[] {
  if (groupBy === "none") {
    return [{ id: "all", label: "", entries }];
  }
  const map = new Map<string, { id: string; label: string; order: number; entries: FsEntry[] }>();
  for (const entry of entries) {
    const bucket =
      groupBy === "type"
        ? typeBucket(entry)
        : groupBy === "modified"
          ? dateBucket(entry.modified, nowMs)
          : groupBy === "size"
            ? sizeBucket(entry, sizes)
            : nameBucket(entry);
    let group = map.get(bucket.id);
    if (!group) {
      group = { ...bucket, entries: [] };
      map.set(bucket.id, group);
    }
    group.entries.push(entry);
  }
  return Array.from(map.values())
    .sort((a, b) => a.order - b.order)
    .map(({ id, label, entries: list }) => ({ id, label, entries: list }));
}

export function compilePatternMatcher(
  pattern: string,
  useRegex: boolean,
  caseSensitive: boolean,
): { match: ((name: string) => boolean) | null; error: string | null } {
  const trimmed = pattern.trim();
  if (!trimmed) {
    return { match: null, error: null };
  }
  const flags = caseSensitive ? "" : "i";
  if (useRegex) {
    try {
      const re = new RegExp(trimmed, flags);
      return { match: (name: string) => re.test(name), error: null };
    } catch (err) {
      return { match: null, error: err instanceof Error ? err.message : "Invalid regex" };
    }
  }
  const escaped = trimmed.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  const re = new RegExp(`^${escaped}$`, flags);
  return { match: (name: string) => re.test(name), error: null };
}
