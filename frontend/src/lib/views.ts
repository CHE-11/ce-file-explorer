import { LayoutGrid, LayoutList, List, Sparkles, Table2, Terminal, TextAlignStart, type LucideIcon } from "lucide-react";
import type { ExplorerView } from "../../../types/app";
import type { ColumnId } from "../../../types/explorer";

export type ViewChoice = { view: ExplorerView; label: string; description: string; icon: LucideIcon };

export const VIEW_CHOICES: ViewChoice[] = [
  { view: "name-only", label: "Name only", description: "Names with icons, nothing else", icon: TextAlignStart },
  { view: "details", label: "Default", description: "Your columns from the file view designer", icon: List },
  { view: "detailed", label: "Detailed", description: "Every column, including created and attributes", icon: Table2 },
  { view: "thumbs-details", label: "Thumbs + Details", description: "Tall rows with a thumbnail and your columns", icon: LayoutList },
  { view: "adaptive", label: "Adaptive", description: "Thumbnails for images and video, plain rows for the rest", icon: Sparkles },
  { view: "grid", label: "Thumbnail grid", description: "Large thumbnails in a grid", icon: LayoutGrid },
  { view: "powershell", label: "PowerShell", description: "Mode, LastWriteTime, Length, Name", icon: Terminal },
];

const VIEW_IDS = new Set<string>(VIEW_CHOICES.map((choice) => choice.view));

export function isExplorerView(value: unknown): value is ExplorerView {
  return typeof value === "string" && VIEW_IDS.has(value);
}

export function viewChoice(view: ExplorerView) {
  return VIEW_CHOICES.find((choice) => choice.view === view) ?? VIEW_CHOICES[1];
}

/** How a list view lays out its rows. The thumbnail grid has no list variant. */
export type ListVariant = {
  /** Columns in display order, or null to use the designer's columns. */
  columns: ColumnId[] | null;
  /** Row height for items that show a thumbnail, or 0 for no thumbnails. */
  thumbRow: number;
  /** Whether only thumbnail-capable files get the tall row. */
  thumbsOnlyForMedia: boolean;
  mono: boolean;
};

export const THUMB_ROW_HEIGHT = 56;

export function listVariant(view: ExplorerView): ListVariant {
  switch (view) {
    case "name-only":
      return { columns: ["name"], thumbRow: 0, thumbsOnlyForMedia: false, mono: false };
    case "detailed":
      return { columns: ["name", "extension", "size", "age", "modified", "created", "attributes"], thumbRow: 0, thumbsOnlyForMedia: false, mono: false };
    case "thumbs-details":
      return { columns: null, thumbRow: THUMB_ROW_HEIGHT, thumbsOnlyForMedia: false, mono: false };
    case "adaptive":
      return { columns: null, thumbRow: THUMB_ROW_HEIGHT, thumbsOnlyForMedia: true, mono: false };
    case "powershell":
      return { columns: ["attributes", "modified", "size", "name"], thumbRow: 0, thumbsOnlyForMedia: false, mono: true };
    default:
      return { columns: null, thumbRow: 0, thumbsOnlyForMedia: false, mono: false };
  }
}
