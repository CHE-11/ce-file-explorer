import {
  Archive,
  ArrowLeftRight,
  ArrowRightLeft,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Eye,
  File,
  FilePlus,
  Files,
  Filter,
  Flame,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  FolderSymlink,
  Image as ImageIcon,
  Inbox,
  Info,
  LayoutGrid,
  Link2,
  List,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pencil,
  PencilRuler,
  Play,
  RotateCw,
  Scissors,
  SeparatorHorizontal,
  Shield,
  SquareMousePointer,
  SquareTerminal,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ContextMenuEntry, ContextMenuMode, ContextMenus } from "../../../types/app";

export type BuiltinCommand = {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  shortcut?: string;
  danger?: boolean;
  /** A check mark toggle rather than an action. */
  toggle?: boolean;
  modes: ContextMenuMode[];
};

export type ContextMenuModeInfo = {
  id: ContextMenuMode;
  label: string;
  description: string;
  icon: LucideIcon;
};

export const CONTEXT_MENU_MODES: ContextMenuModeInfo[] = [
  { id: "file", label: "File", description: "One file is right-clicked.", icon: File },
  { id: "folder", label: "Folder", description: "One folder is right-clicked, in a pane, on This PC, or in the empty area of an open folder.", icon: Folder },
  { id: "multiple", label: "Multiple selection", description: "Two or more items are selected and right-clicked.", icon: Files },
  { id: "sidebar", label: "Sidebar item", description: "A drive or alias in the sidebar is right-clicked.", icon: PanelLeft },
  { id: "convert", label: "Convert", description: "Image tools use selected images. Programs and scripts use all selected files.", icon: ArrowLeftRight },
];

const ITEMS: ContextMenuMode[] = ["file", "folder", "multiple"];
const FOLDERS: ContextMenuMode[] = ["folder", "sidebar"];
const SINGLE: ContextMenuMode[] = ["file", "folder", "sidebar"];
const ANY_ITEM: ContextMenuMode[] = ["file", "folder", "multiple", "sidebar"];

/** Built-in commands the editor can show, hide, and reorder. The order and groups are the built-in menu. */
export const BUILTIN_COMMANDS: BuiltinCommand[] = [
  { id: "open", label: "Open", group: "Open", icon: FolderOpen, shortcut: "Enter", modes: ANY_ITEM },
  { id: "run", label: "Run", group: "Open", icon: Play, modes: ["file"] },
  { id: "run-as-administrator", label: "Run as Administrator", group: "Open", icon: Shield, modes: ["file"] },
  { id: "open-shortcut-location", label: "Open Shortcut Location", group: "Open", icon: FolderSearch, modes: ["file"] },
  { id: "quick-look", label: "Quick Look", group: "Open", icon: Eye, shortcut: "Space", modes: ["file", "folder"] },
  { id: "open-tab", label: "Open in new tab", group: "Open", icon: PanelRight, shortcut: "Ctrl+Enter", modes: FOLDERS },
  { id: "open-other", label: "Open in other pane", group: "Open", icon: ArrowRightLeft, modes: FOLDERS },
  { id: "open-with", label: "Open with…", group: "Open", icon: ExternalLink, modes: ["file"] },
  { id: "new-folder", label: "New folder", group: "New", icon: FolderPlus, shortcut: "Ctrl+Shift+N", modes: ["folder"] },
  { id: "new-file", label: "New text file", group: "New", icon: FilePlus, modes: ["folder"] },
  { id: "cut", label: "Cut", group: "Clipboard", icon: Scissors, shortcut: "Ctrl+X", modes: ITEMS },
  { id: "copy", label: "Copy", group: "Clipboard", icon: Copy, shortcut: "Ctrl+C", modes: ITEMS },
  { id: "paste-into", label: "Paste", group: "Clipboard", icon: ClipboardPaste, shortcut: "Ctrl+V", modes: ["folder"] },
  { id: "copy-other", label: "Copy to other pane", group: "Clipboard", icon: Copy, modes: ITEMS },
  { id: "move-other", label: "Move to other pane", group: "Clipboard", icon: ArrowRightLeft, modes: ITEMS },
  { id: "add-to-basket", label: "Add to Drop Basket", group: "Clipboard", icon: Inbox, modes: ITEMS },
  { id: "rename", label: "Rename", group: "Edit", icon: Pencil, shortcut: "F2", modes: ["file", "folder"] },
  { id: "batch-rename", label: "Batch rename…", group: "Edit", icon: PencilRuler, modes: ITEMS },
  { id: "convert", label: "Convert", group: "Image & Archive", icon: ArrowLeftRight, modes: ["file", "multiple"] },
  { id: "image-to-webp", label: "Convert to WebP", group: "Images", icon: ImageIcon, modes: ["convert"] },
  { id: "image-to-png", label: "Convert to PNG", group: "Images", icon: ImageIcon, modes: ["convert"] },
  { id: "image-to-jpg", label: "Convert to JPG", group: "Images", icon: ImageIcon, modes: ["convert"] },
  { id: "image-resize", label: "Convert / Resize image…", group: "Images", icon: ImageIcon, modes: ["convert"] },
  { id: "extract-smart", label: "Extract here (smart)", group: "Image & Archive", icon: Archive, modes: ["file", "multiple"] },
  { id: "extract-to-folder", label: "Extract to folder", group: "Image & Archive", icon: Archive, modes: ["file", "multiple"] },
  { id: "seven-zip", label: "7-Zip", group: "Image & Archive", icon: Archive, modes: ITEMS },
  { id: "compress-zip", label: "Compress to ZIP", group: "Image & Archive", icon: Archive, modes: ITEMS },
  { id: "delete", label: "Delete", group: "Edit", icon: Trash2, shortcut: "Del", danger: true, modes: ITEMS },
  { id: "delete-permanent", label: "Delete permanently", group: "Edit", icon: X, shortcut: "Shift+Del", danger: true, modes: ITEMS },
  { id: "bleach", label: "BleachBit shred…", group: "Edit", icon: Flame, shortcut: "Ctrl+Shift+Del", danger: true, modes: ITEMS },
  { id: "refresh", label: "Refresh", group: "View", icon: RotateCw, shortcut: "F5", modes: ["folder"] },
  { id: "select-all", label: "Select all", group: "View", icon: SquareMousePointer, shortcut: "Ctrl+A", modes: ["folder"] },
  { id: "invert-selection", label: "Invert selection", group: "View", icon: SquareMousePointer, shortcut: "Ctrl+I", modes: ["folder"] },
  { id: "select-pattern", label: "Select by pattern…", group: "View", icon: Filter, shortcut: "Ctrl+Shift+A", modes: ["folder"] },
  { id: "toggle-flat-view", label: "Flat view", group: "View", icon: Folder, shortcut: "Ctrl+B", toggle: true, modes: ["folder"] },
  { id: "view-details", label: "Details view", group: "View", icon: List, toggle: true, modes: ["folder"] },
  { id: "view-grid", label: "Thumbnail view", group: "View", icon: LayoutGrid, toggle: true, modes: ["folder"] },
  { id: "toggle-hidden", label: "Show hidden items", group: "View", icon: Eye, shortcut: "Ctrl+H", toggle: true, modes: ["folder"] },
  { id: "toggle-extensions", label: "Show file extensions", group: "View", icon: Eye, toggle: true, modes: ["folder"] },
  { id: "toggle-sizes", label: "Show folder sizes", group: "View", icon: Eye, toggle: true, modes: ["folder"] },
  { id: "create-shortcut", label: "Create Shortcut", group: "Tools", icon: Link2, modes: ["file", "folder"] },
  { id: "alias", label: "Create alias…", group: "Tools", icon: FolderSymlink, modes: FOLDERS },
  { id: "aliases", label: "Create aliases", group: "Tools", icon: FolderSymlink, modes: ["multiple"] },
  { id: "copy-path", label: "Copy path", group: "Tools", icon: ClipboardCopy, shortcut: "Ctrl+Shift+C", modes: ANY_ITEM },
  { id: "copy-name", label: "Copy name", group: "Tools", icon: ClipboardCopy, modes: SINGLE },
  { id: "copy-names", label: "Copy names", group: "Tools", icon: ClipboardCopy, modes: ["multiple"] },
  { id: "terminal", label: "Open in Terminal", group: "Tools", icon: SquareTerminal, modes: FOLDERS },
  { id: "search-here", label: "Deep Search here", group: "Tools", icon: FolderSearch, modes: FOLDERS },
  { id: "reveal", label: "Show in File Explorer", group: "Tools", icon: ExternalLink, modes: SINGLE },
  { id: "properties", label: "Properties", group: "Properties", icon: Info, shortcut: "Alt+Enter", modes: ANY_ITEM },
  { id: "more", label: "More options", group: "Properties", icon: MoreHorizontal, modes: ANY_ITEM },
];

/** Older Empty space built-in ids folded into the Folder menu. */
const LEGACY_BACKGROUND_BUILTINS: Record<string, string> = {
  paste: "paste-into",
  "alias-folder": "alias",
  "copy-folder-path": "copy-path",
  "terminal-here": "terminal",
  "search-folder": "search-here",
  "reveal-folder": "reveal",
  "folder-properties": "properties",
  "folder-more": "more",
};

export const CONTEXT_MENU_MODE_IDS: ContextMenuMode[] = CONTEXT_MENU_MODES.map((mode) => mode.id);

const KINDS = new Set<ContextMenuEntry["kind"]>(["builtin", "separator", "open", "script"]);
const COMMANDS_BY_ID = new Map(BUILTIN_COMMANDS.map((command) => [command.id, command]));

export function builtinCommand(id: string) {
  return COMMANDS_BY_ID.get(id);
}

export function builtinLabel(id: string) {
  return COMMANDS_BY_ID.get(id)?.label ?? id;
}

export function rowTitle(entry: ContextMenuEntry) {
  if (entry.kind === "separator") {
    return "Separator";
  }
  if (entry.kind === "builtin") {
    return entry.label.trim() || builtinLabel(entry.builtin);
  }
  return entry.label.trim() || (entry.kind === "open" ? "Open in" : "Script");
}

export function kindLabel(kind: ContextMenuEntry["kind"]) {
  if (kind === "builtin") {
    return "Command";
  }
  if (kind === "separator") {
    return "Line";
  }
  if (kind === "open") {
    return "Open in";
  }
  return "Script";
}

export function entryIcon(entry: ContextMenuEntry): LucideIcon {
  if (entry.kind === "builtin") {
    return builtinCommand(entry.builtin)?.icon ?? Info;
  }
  if (entry.kind === "open") {
    return ExternalLink;
  }
  if (entry.kind === "script") {
    return SquareTerminal;
  }
  return SeparatorHorizontal;
}

/** Open in and Script rows need a program or command before the menu shows them. */
export function entryIncomplete(entry: ContextMenuEntry) {
  return (entry.kind === "open" || entry.kind === "script") && !entry.target.trim();
}

export function commandsForMode(mode: ContextMenuMode) {
  return BUILTIN_COMMANDS.filter((command) => command.modes.includes(mode));
}

export function modeInfo(mode: ContextMenuMode) {
  return CONTEXT_MENU_MODES.find((each) => each.id === mode) ?? CONTEXT_MENU_MODES[0];
}

export function emptyContextMenus(): ContextMenus {
  return { file: [], folder: [], multiple: [], sidebar: [], convert: [] };
}

export function builtinEntry(command: BuiltinCommand): ContextMenuEntry {
  return { id: `builtin:${command.id}`, kind: "builtin", builtin: command.id, label: command.label, target: "", enabled: true };
}

/** The menu a mode uses before anyone customizes it. */
export function defaultContextMenu(mode: ContextMenuMode): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];
  const seenSeparators = new Set<string>();
  let group = "";
  for (const command of commandsForMode(mode)) {
    if (group && command.group !== group) {
      let sepId = `sep-${command.group}`;
      if (seenSeparators.has(sepId)) {
        sepId = `${sepId}-${entries.length}`;
      }
      seenSeparators.add(sepId);
      entries.push(blank("separator", sepId));
    }
    group = command.group;
    entries.push(builtinEntry(command));
  }
  return entries;
}

/** An empty list means the built-in menu, so a menu emptied on purpose is saved as this one hidden line. */
export const EMPTY_MENU_ID = "sep-empty";

export function emptyMenuRows(): ContextMenuEntry[] {
  return [{ ...blank("separator", EMPTY_MENU_ID), enabled: false }];
}

/** The rows to edit for a mode: its saved rows, or the built-in rows when it was never customized. */
export function effectiveContextMenu(menus: ContextMenus, mode: ContextMenuMode) {
  return menus[mode].length > 0 ? menus[mode].filter((entry) => entry.id !== EMPTY_MENU_ID) : defaultContextMenu(mode);
}

/** The rows to save for a mode. A list that matches the built-in menu is saved empty so it keeps following it. */
export function savedContextMenu(mode: ContextMenuMode, entries: ContextMenuEntry[]) {
  if (isDefaultContextMenu(mode, entries)) {
    return [];
  }
  return entries.length > 0 ? entries : emptyMenuRows();
}

/** A list that matches the built-in menu exactly, so it can be saved as empty and keep following it. */
export function isDefaultContextMenu(mode: ContextMenuMode, entries: ContextMenuEntry[]) {
  const defaults = defaultContextMenu(mode);
  return (
    entries.length === defaults.length &&
    entries.every((entry, index) => {
      const other = defaults[index];
      return entry.id === other.id && entry.kind === other.kind && entry.builtin === other.builtin &&
        rowTitle(entry) === rowTitle(other) && entry.enabled === other.enabled && entry.target === other.target;
    })
  );
}

export function sameContextMenu(a: ContextMenuEntry[], b: ContextMenuEntry[]) {
  return (
    a.length === b.length &&
    a.every((entry, index) => {
      const other = b[index];
      return entry.id === other.id && entry.kind === other.kind && entry.builtin === other.builtin && entry.label === other.label && entry.target === other.target && (entry.arguments ?? "") === (other.arguments ?? "") && entry.enabled === other.enabled;
    })
  );
}

/** Drops rows an older or hand-edited file cannot use. A valid list is returned unchanged. */
export function normalizeContextMenu(value: ContextMenuEntry[] | undefined): ContextMenuEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const next: ContextMenuEntry[] = [];
  let changed = false;
  for (const entry of value) {
    if (!entry || typeof entry.id !== "string" || !KINDS.has(entry.kind)) {
      changed = true;
      continue;
    }
    const rawId = entry.id.trim();
    const rawBuiltin = typeof entry.builtin === "string" ? entry.builtin.trim() : "";
    const builtin = entry.kind === "builtin" ? (LEGACY_BACKGROUND_BUILTINS[rawBuiltin] ?? rawBuiltin) : rawBuiltin;
    const id = entry.kind === "builtin" && builtin !== rawBuiltin && rawId === `builtin:${rawBuiltin}` ? `builtin:${builtin}` : rawId;
    if (!id || seen.has(id)) {
      changed = true;
      continue;
    }
    seen.add(id);
    const cleaned: ContextMenuEntry = {
      id,
      kind: entry.kind,
      builtin,
      label: typeof entry.label === "string" ? entry.label.trim() : "",
      target: typeof entry.target === "string" ? entry.target : "",
      arguments: typeof entry.arguments === "string" ? entry.arguments : undefined,
      enabled: entry.enabled !== false,
    };
    if (
      cleaned.id !== entry.id ||
      cleaned.builtin !== entry.builtin ||
      cleaned.label !== entry.label ||
      cleaned.target !== entry.target ||
      cleaned.arguments !== entry.arguments ||
      cleaned.enabled !== entry.enabled
    ) {
      changed = true;
    }
    next.push(cleaned);
  }
  // Older menus placed Here and Desktop independently. Keep the first position
  // and show the shared parent if either destination was enabled.
  if (next.some((row) => row.kind === "builtin" && row.builtin === "create-shortcut-desktop")) {
    const shortcuts = next.filter((row) => row.kind === "builtin" && (row.builtin === "create-shortcut" || row.builtin === "create-shortcut-desktop"));
    const parent = builtinEntry(COMMANDS_BY_ID.get("create-shortcut")!);
    parent.enabled = shortcuts.some((row) => row.enabled);
    return trimSeparators(next.flatMap((row) => row === shortcuts[0] ? [parent] : shortcuts.includes(row) ? [] : [row]));
  }
  if (next.length !== value.length) {
    changed = true;
  }
  return changed ? next : value;
}

/** Splits an older single menu: each built-in goes to the modes it applies to; lines and custom rows go to all. */
export function migrateLegacyContextMenu(legacy: ContextMenuEntry[]): ContextMenus {
  const menus = emptyContextMenus();
  for (const mode of CONTEXT_MENU_MODE_IDS) {
    if (mode === "convert") continue;
    const rows = legacy.filter((entry) => entry.kind !== "builtin" || builtinCommand(entry.builtin)?.modes.includes(mode)
      || ((mode === "file" || mode === "multiple") && isConverter(entry)));
    menus[mode] = trimSeparators(rows);
  }
  return normalizeContextMenus(menus, undefined);
}

function isConverter(entry: ContextMenuEntry) {
  return entry.kind === "builtin" && builtinCommand(entry.builtin)?.modes.includes("convert");
}

// Keep the first converter's position and the user's order and visibility inside it.
function groupConverters(menus: ContextMenus) {
  const layouts = { file: menus.file.filter(isConverter), multiple: menus.multiple.filter(isConverter) };
  if (!layouts.file.length && !layouts.multiple.length) return false;
  for (const mode of ["file", "multiple"] as const) {
    const rows = layouts[mode];
    if (!rows.length) continue;
    const parent = builtinEntry(COMMANDS_BY_ID.get("convert")!);
    parent.enabled = rows.some((row) => row.enabled);
    const hasParent = menus[mode].some((row) => row.kind === "builtin" && row.builtin === "convert");
    menus[mode] = trimSeparators(menus[mode].flatMap((row) =>
      !isConverter(row) ? [row] : row === rows[0] && !hasParent ? [parent] : [],
    ));
  }
  if (!menus.convert.length) {
    menus.convert = savedContextMenu("convert", layouts.file.length ? layouts.file : defaultContextMenu("convert"));
    const multiple = layouts.multiple.length ? layouts.multiple : defaultContextMenu("convert");
    if (!sameContextMenu(effectiveContextMenu(menus, "convert"), multiple)) {
      menus.convertMultiple = multiple;
    }
  }
  return true;
}

/** Repairs `contextMenus` and folds in an older `contextMenu` or `background` menu. Returns the same object when nothing changes. */
export function normalizeContextMenus(value: ContextMenus | undefined, legacy: ContextMenuEntry[] | undefined): ContextMenus {
  const source = value && typeof value === "object" ? value : emptyContextMenus();
  const legacyRows = normalizeContextMenu(legacy);
  const rawBackground = (source as { background?: ContextMenuEntry[] }).background;
  const backgroundRows = normalizeContextMenu(rawBackground);
  const allEmpty =
    CONTEXT_MENU_MODE_IDS.every((mode) => !Array.isArray(source[mode]) || source[mode].length === 0) && backgroundRows.length === 0;
  if (allEmpty && legacyRows.length > 0) {
    return migrateLegacyContextMenu(legacyRows);
  }
  let changed = source !== value || rawBackground !== undefined;
  const next = emptyContextMenus();
  for (const mode of CONTEXT_MENU_MODE_IDS) {
    next[mode] = normalizeContextMenu(source[mode]);
    if (next[mode] !== source[mode]) {
      changed = true;
    }
  }
  if (source.convertMultiple?.length) {
    next.convertMultiple = normalizeContextMenu(source.convertMultiple);
    if (next.convertMultiple !== source.convertMultiple) changed = true;
  }
  if (groupConverters(next)) changed = true;
  if (backgroundRows.length > 0) {
    const customKey = (entry: ContextMenuEntry) => JSON.stringify([entry.kind, entry.label, entry.target, entry.arguments ?? ""]);
    const existingKeys = new Set(next.folder.filter((entry) => entry.kind === "open" || entry.kind === "script").map(customKey));
    const existingIds = new Set(next.folder.map((entry) => entry.id));
    const extraCustoms = backgroundRows.filter((entry) => {
      if (entry.kind !== "open" && entry.kind !== "script") {
        return false;
      }
      const key = customKey(entry);
      if (existingKeys.has(key) || existingIds.has(entry.id)) {
        return false;
      }
      existingKeys.add(key);
      existingIds.add(entry.id);
      return true;
    });
    if (extraCustoms.length > 0) {
      next.folder =
        next.folder.length > 0
          ? [...next.folder, ...extraCustoms]
          : [...defaultContextMenu("folder"), blank("separator", "sep-background-custom"), ...extraCustoms];
      changed = true;
    }
  }
  return changed ? next : source;
}

export function trimSeparators(rows: ContextMenuEntry[]) {
  const out: ContextMenuEntry[] = [];
  for (const entry of rows) {
    if (entry.kind === "separator" && (out.length === 0 || out[out.length - 1].kind === "separator")) {
      continue;
    }
    out.push(entry);
  }
  while (out.length > 0 && out[out.length - 1].kind === "separator") {
    out.pop();
  }
  return out;
}

export function newContextId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function blank(kind: ContextMenuEntry["kind"], id: string): ContextMenuEntry {
  return { id, kind, builtin: "", label: "", target: "", enabled: true };
}

/** Fills `{path}`, `{paths}`, `{folder}`, and `{name}` in a script. */
export function expandScript(template: string, paths: string[], folder: string) {
  const first = paths[0] ?? folder;
  const name = first.split(/[\\/]/).filter(Boolean).pop() ?? first;
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  // Substitute once so filenames containing placeholders or $ sequences stay literal.
  return template.replace(/\{(paths|path|folder|name)\}/g, (_, key) => {
    if (key === "paths") return paths.map(quote).join(" ");
    return quote(key === "folder" ? folder : key === "name" ? name : first);
  });
}
