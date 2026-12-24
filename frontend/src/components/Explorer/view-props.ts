import { useEffect, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import type { FsEntry } from "../../../../types/explorer";

/** What the details list and the grid share. The pane owns selection and the handlers. */
export type FileViewProps = {
  idPrefix: string;
  entries: FsEntry[];
  selected: Set<string>;
  focused: string | null;
  renaming: string | null;
  /** Path keys of files cut to the clipboard. */
  cut: Set<string>;
  sizes: Record<string, number>;
  measuring: boolean;
  active: boolean;
  showExtensions: boolean;
  showDownloadActivity: boolean;
  /** The folder this view shows, for drops onto empty space. */
  dropFolder: string | null;
  emptyText: string;
  viewRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onItemPointerDown: (event: PointerEvent<HTMLElement>, entry: FsEntry) => void;
  onItemClick: (event: MouseEvent<HTMLElement>, entry: FsEntry) => void;
  onItemDoubleClick: (entry: FsEntry) => void;
  onItemContextMenu: (event: MouseEvent<HTMLElement>, entry: FsEntry) => void;
  onBackgroundClick: (event: MouseEvent<HTMLElement>) => void;
  onBackgroundContextMenu: (event: MouseEvent<HTMLElement>) => void;
  /**
   * Rubber-band drag. `additive` is Ctrl or Shift held when the drag started.
   * `focusPath` is the item under the pointer. `committed` is the pointer release;
   * until then the focused row stays put so the view does not scroll under the drag.
   */
  onMarqueeStart: (additive: boolean) => void;
  onMarqueeChange: (paths: string[], additive: boolean, focusPath: string | null, committed: boolean) => void;
  onMarqueeCancel: () => void;
  onRenameCommit: (entry: FsEntry, name: string) => void;
  onRenameCancel: () => void;
  /** Rows per page and items per row, for PageUp/PageDown and grid arrows. */
  onLayout: (layout: { perRow: number; perPage: number }) => void;
};

/** Seconds since 1970, refreshed every `everyMs`, so ages tick over. */
export function useNow(everyMs = 60_000) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}
