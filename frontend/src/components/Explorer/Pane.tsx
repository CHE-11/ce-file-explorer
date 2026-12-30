import { Archive, ArrowLeft, ArrowRight, ArrowUp, FolderTree, Loader2, RotateCw, Search, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { listArchive } from "../../lib/archive-client";
import { cn } from "../../lib/cn";
import { deferred } from "../../lib/deferred";
import { beginPointerDrag, type DropRequest, type DragOutEffect } from "../../lib/drag";
import { clickSelection, marqueeSelection, moveSelection, typeAhead, visibleEntries, type FocusMove, type SelectionState } from "../../lib/entries";
import { useExplorerActions } from "../../lib/explorer-actions";
import { PREVIEW_HEIGHT, activeTab, emptyTabData, previewBelow, tabLabel, useExplorer } from "../../lib/explorer-store";
import { formatBytes, plural } from "../../lib/format";
import { listDir, listDirFlat } from "../../lib/fs-client";
import { iconKey, prepareListingIcons } from "../../lib/icons";
import { messageOf } from "../../lib/message";
import { isArchiveVirtualPath, parentPath, pathKey, splitArchivePath } from "../../lib/paths";
import { recursiveFind } from "../../lib/recursive-find";
import { storageMeasure } from "../../lib/storage-client";
import { RecycleBin } from "../Modules/RecycleBin/RecycleBin";
import { Breadcrumb } from "./Breadcrumb";
import { FileViewDesigner, ViewMenu } from "./FileViewDesigner";
import { NewMenu } from "./NewMenu";
import { SortMenu } from "./SortMenu";
import { listVariant } from "../../lib/views";
import { FileGrid } from "./FileGrid";
import { FileList } from "./FileList";
import { PaneTabs } from "./PaneTabs";
import { PreviewPanel } from "./PreviewPanel";
import { Splitter } from "./Splitter";
import { ThisPcView } from "./ThisPcView";
import type { FileViewProps } from "./view-props";

const DeepSearch = deferred(() => import("../Modules/DeepSearch/DeepSearch").then((module) => module.DeepSearch));

const MEASURE_BATCH = 6;
const TYPE_AHEAD_MS = 900;
const PANE_FIND_EVENT = "ce-file-explorer-find";

/** Asks the pane to show its search bar. Ctrl+F sends this. */
export function requestPaneFind(pane: number) {
  window.dispatchEvent(new CustomEvent(PANE_FIND_EVENT, { detail: pane }));
}

const PANE_DESIGNER_EVENT = "ce-file-explorer-view-designer";

/** Asks the pane to open the file view designer. The toolbar sends this for the active pane. */
export function requestFileViewDesigner(pane: number) {
  window.dispatchEvent(new CustomEvent(PANE_DESIGNER_EVENT, { detail: pane }));
}

function ToolButton({
  id,
  title,
  disabled,
  pressed,
  onClick,
  children,
}: {
  id: string;
  title: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      id={id}
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-35",
        pressed && "bg-zinc-800 text-zinc-100",
      )}
    >
      {children}
    </button>
  );
}

/** Focuses the file view of a pane, for Tab and after clicks elsewhere. */
export function focusPane(index: number) {
  document.querySelector<HTMLElement>(`#pane-${index}-content [tabindex="0"]`)?.focus({ preventScroll: true });
}

export function Pane({ index }: { index: number }) {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const pane = state.session.panes[index];
  const tab = activeTab(pane);
  const data = state.tabs[tab.id] ?? emptyTabData();
  const settings = state.settings;
  const active = state.session.activePane === index;
  const idPrefix = `pane-${index}`;
  const viewRef = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLElement>(null);
  const previewDrag = useRef(PREVIEW_HEIGHT.initial);
  const layout = useRef({ perRow: 1, perPage: 20 });
  const typed = useRef({ text: "", at: 0 });
  const marqueeBase = useRef<string[]>([]);
  const marqueeApplied = useRef<SelectionState | null>(null);
  const marqueeBefore = useRef<SelectionState>({ selected: [], focused: null, anchor: null });
  const [editingPath, setEditingPath] = useState(false);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [findFor, setFindFor] = useState<string | null>(null);
  const [findFocus, setFindFocus] = useState(0);
  const findRef = useRef<HTMLInputElement>(null);
  const findOpen = tab.kind === "folder" && (findFor === tab.id || !!data.filter);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const measuring = progress !== null;

  useEffect(() => {
    const onFind = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail !== index || tab.kind !== "folder") {
        return;
      }
      setFindFor(tab.id);
      setFindFocus((tick) => tick + 1);
    };
    window.addEventListener(PANE_FIND_EVENT, onFind);
    return () => window.removeEventListener(PANE_FIND_EVENT, onFind);
  }, [index, tab.id, tab.kind]);

  useEffect(() => {
    const onDesigner = (event: Event) => {
      if ((event as CustomEvent<number>).detail !== index) {
        return;
      }
      dispatch({ type: "setView", pane: index, view: "details" });
      setDesignerOpen(true);
    };
    window.addEventListener(PANE_DESIGNER_EVENT, onDesigner);
    return () => window.removeEventListener(PANE_DESIGNER_EVENT, onDesigner);
  }, [index, dispatch]);

  useLayoutEffect(() => {
    if (!findOpen || findFocus === 0) {
      return;
    }
    findRef.current?.focus();
    findRef.current?.select();
  }, [findOpen, findFocus]);

  const closeFind = () => {
    setFindFor(null);
    if (data.filter || data.recursiveFind) {
      dispatch({ type: "filter", tabId: tab.id, filter: "", recursiveFind: false });
    }
    focusPane(index);
  };

  const loadKey = tab.kind === "folder" ? pathKey(tab.path) : "";
  const isFlat = tab.flatView === true && !isArchiveVirtualPath(tab.path);
  const canRecurse = !isFlat && !isArchiveVirtualPath(tab.path);
  const recursiveQuery = canRecurse && data.recursiveFind ? data.filter.trim() : "";
  const searchHidden = !!recursiveQuery && settings.showHidden;
  const searchSystem = !!recursiveQuery && settings.showSystem;
  useEffect(() => {
    if (tab.kind !== "folder" || !tab.path) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const path = tab.path;
    const virtual = splitArchivePath(path);
    dispatch({ type: "loading", tabId: tab.id });
    async function load() {
      try {
        const listing = recursiveQuery
          ? await recursiveFind(path, recursiveQuery, searchHidden, searchSystem, signal)
          : virtual ? await listArchive(virtual.archive, virtual.inner) : isFlat ? await listDirFlat(path) : await listDir(path);
        if (signal.aborted) return;
        await prepareListingIcons(listing.entries);
        if (!signal.aborted) {
          dispatch({ type: "loaded", tabId: tab.id, listing });
        }
      } catch (error) {
        if (!signal.aborted) {
          dispatch({ type: "failed", tabId: tab.id, path, error: messageOf(error) });
        }
      }
    }
    const timer = recursiveQuery ? window.setTimeout(load, 250) : undefined;
    if (!recursiveQuery) void load();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // Keyed on loadKey rather than tab.path: the listing may fix the path's case, and that must not reload.
  }, [tab.id, tab.kind, loadKey, isFlat, recursiveQuery, searchHidden, searchSystem, data.version, dispatch]);

  const listing = data.listing;
  const [request, setRequest] = useState<{ listing: typeof listing; paths: string[] } | null>(null);
  useEffect(() => setRequest(null), [listing, tab.id]);

  useEffect(() => {
    if (!listing || isArchiveVirtualPath(tab.path)) {
      return;
    }
    // Manual scans refresh even cached sizes. Snapshot the rows so sorting by size
    // as results arrive cannot change the queue.
    const paths = request?.listing === listing ? request.paths : settings.folderSizes
      ? listing.entries.filter((entry) => entry.isDir && data.sizes[pathKey(entry.path)] === undefined).map((entry) => entry.path)
      : [];
    if (paths.length === 0) {
      return;
    }
    let live = true;
    setProgress({ done: 0, total: paths.length });
    void (async () => {
      for (let start = 0; start < paths.length && live; start += MEASURE_BATCH) {
        const batch = paths.slice(start, start + MEASURE_BATCH);
        try {
          const measured = await storageMeasure(batch);
          if (!live) {
            return;
          }
          const sizes: Record<string, number> = {};
          for (const item of measured) {
            sizes[pathKey(item.path)] = item.size;
          }
          dispatch({ type: "sizes", tabId: tab.id, sizes });
        } catch {
          // Keep previous values for failed batches.
        }
        if (live) setProgress({ done: start + batch.length, total: paths.length });
      }
      if (live) {
        setProgress(null);
        setRequest(null);
      }
    })();
    return () => {
      live = false;
      setProgress(null);
    };
  }, [settings.folderSizes, listing, tab.id, dispatch, request]);

  const entries = useMemo(
    () =>
      visibleEntries(listing?.entries ?? [], {
        showHidden: settings.showHidden,
        showSystem: settings.showSystem,
        filter: data.filter,
        sort: tab.sort,
        sizes: data.sizes,
        foldersOnTop: settings.foldersOnTop,
      }),
    [listing, settings.showHidden, settings.showSystem, data.filter, tab.sort, data.sizes, settings.foldersOnTop],
  );
  const variant = useMemo(() => listVariant(tab.view), [tab.view]);
  const showsSize = tab.view !== "grid" && (variant.columns?.includes("size") ?? !state.session.hiddenColumns.includes("size"));
  const byPath = useMemo(() => new Map((listing?.entries ?? []).map((entry) => [entry.path, entry])), [listing]);
  const selectedSet = useMemo(() => new Set(data.selected), [data.selected]);
  const cutSet = useMemo(() => new Set(state.cut), [state.cut]);

  const selection: SelectionState = { selected: data.selected, focused: data.focused, anchor: data.anchor };
  const setSelection = (next: SelectionState) =>
    dispatch({ type: "select", tabId: tab.id, selected: next.selected, focused: next.focused, anchor: next.anchor });

  const selectedEntries = () => data.selected.map((path) => byPath.get(path)).filter((entry): entry is FsEntry => !!entry);

  const onDrop = (request: DropRequest) => {
    if (request.target.kind === "basket") {
      dispatch({ type: "basketAdd", paths: request.paths });
      return;
    }
    if (request.target.kind === "favorites") {
      actions.addFavorites(request.paths, request.target.groupId, request.target.index);
      return;
    }
    if (request.target.kind === "recycle") {
      actions.remove(request.paths, false);
      return;
    }
    if (request.target.kind !== "folder") {
      return;
    }
    void actions.transfer(request.paths, request.target.path, request.copy);
  };

  const onDraggedOut = (effect: DragOutEffect) => {
    if (effect === "move") {
      actions.refresh(index);
    }
  };

  const onItemPointerDown = (event: PointerEvent<HTMLElement>, entry: FsEntry) => {
    actions.activatePane(index);
    if (event.button !== 0 || data.renaming === entry.path) {
      return;
    }
    if (!event.ctrlKey && !event.shiftKey && !selectedSet.has(entry.path)) {
      setSelection({ selected: [entry.path], focused: entry.path, anchor: entry.path });
    }
    const paths = selectedSet.has(entry.path) ? data.selected : [entry.path];
    beginPointerDrag(event, {
      paths,
      source: tab.kind === "folder" ? tab.path : null,
      folders: paths.every((path) => byPath.get(path)?.isDir),
      iconKey: iconKey(entry),
      onDrop,
      onDraggedOut,
    });
  };

  const onItemClick = (event: MouseEvent<HTMLElement>, entry: FsEntry) => {
    if (event.button === 0 && event.ctrlKey && event.shiftKey && !event.altKey && !isArchiveVirtualPath(entry.path)) {
      setSelection({ selected: [entry.path], focused: entry.path, anchor: entry.path });
      dispatch({ type: "rename", tabId: tab.id, path: entry.path });
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl || event.shiftKey) {
      setSelection(clickSelection(entries, selection, entry.path, ctrl, event.shiftKey));
      return;
    }
    if (data.selected.length !== 1 || data.selected[0] !== entry.path || data.focused !== entry.path) {
      setSelection({ selected: [entry.path], focused: entry.path, anchor: entry.path });
    }
  };

  const openMenu = (event: MouseEvent<HTMLElement>, paths: string[]) => {
    event.preventDefault();
    actions.activatePane(index);
    dispatch({
      type: "contextMenu",
      menu: { x: event.clientX, y: event.clientY, pane: index, folder: tab.kind === "folder" ? tab.path : null, paths, source: "pane" },
    });
  };

  const onItemContextMenu = (event: MouseEvent<HTMLElement>, entry: FsEntry) => {
    let paths = data.selected;
    if (!selectedSet.has(entry.path)) {
      paths = [entry.path];
      setSelection({ selected: paths, focused: entry.path, anchor: entry.path });
    }
    openMenu(event, paths);
  };

  const onBackgroundClick = (event: MouseEvent<HTMLElement>) => {
    actions.activatePane(index);
    if (!event.ctrlKey && !event.shiftKey && data.selected.length > 0) {
      setSelection({ selected: [], focused: data.focused, anchor: null });
    }
  };

  const onBackgroundContextMenu = (event: MouseEvent<HTMLElement>) => {
    if (data.selected.length > 0) {
      setSelection({ selected: [], focused: data.focused, anchor: null });
    }
    openMenu(event, []);
  };

  const move = (step: FocusMove, event: KeyboardEvent) => {
    event.preventDefault();
    setSelection(moveSelection(entries, selection, step, event.shiftKey, event.ctrlKey));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) {
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key;
    const { perRow, perPage } = layout.current;
    const grid = tab.view === "grid";
    const selectedPaths = data.selected;

    if (key === "Tab" && !ctrl && !event.altKey) {
      event.preventDefault();
      const count = state.session.panes.length;
      if (count > 1) {
        const next = (index + (event.shiftKey ? -1 : 1) + count) % count;
        actions.activatePane(next);
        focusPane(next);
      }
      return;
    }
    if (event.altKey && !ctrl) {
      if (key === "ArrowLeft") {
        event.preventDefault();
        actions.back(index);
      } else if (key === "ArrowRight") {
        event.preventDefault();
        actions.forward(index);
      } else if (key === "ArrowUp") {
        event.preventDefault();
        actions.goUp(index);
      } else if (key === "Enter") {
        event.preventDefault();
        void actions.properties(selectedPaths.length > 0 ? selectedPaths : tab.kind === "folder" ? [tab.path] : []);
      } else if (key.toLowerCase() === "d") {
        event.preventDefault();
        setEditingPath(true);
      }
      return;
    }
    switch (key) {
      case "ArrowDown":
        move(grid ? perRow : 1, event);
        return;
      case "ArrowUp":
        move(grid ? -perRow : -1, event);
        return;
      case "ArrowRight":
        if (grid) {
          move(1, event);
        }
        return;
      case "ArrowLeft":
        if (grid) {
          move(-1, event);
        }
        return;
      case "PageDown":
        move(perPage, event);
        return;
      case "PageUp":
        move(-perPage, event);
        return;
      case "Home":
        move("home", event);
        return;
      case "End":
        move("end", event);
        return;
      case "Enter": {
        event.preventDefault();
        const chosen = selectedEntries();
        if (chosen.length > 0) {
          void actions.openPaths(index, chosen);
        }
        return;
      }
      case "Backspace":
        event.preventDefault();
        actions.goUp(index);
        return;
      case "F2":
        event.preventDefault();
        actions.startRename(index);
        return;
      case "F5":
        event.preventDefault();
        actions.refresh(index);
        return;
      case "Delete":
        event.preventDefault();
        if (event.ctrlKey && event.shiftKey) {
          actions.bleach(selectedPaths);
          return;
        }
        actions.remove(selectedPaths, event.shiftKey);
        return;
      case "Escape":
        if (findOpen || data.filter) {
          closeFind();
        } else if (selectedPaths.length > 0) {
          setSelection({ selected: [], focused: data.focused, anchor: null });
        }
        return;
      case " ":
        if (!ctrl && !event.altKey && !event.shiftKey && Date.now() - typed.current.at > TYPE_AHEAD_MS) {
          event.preventDefault();
          dispatch({ type: "quickLook", pane: index });
          return;
        }
        break;
      case "*":
        if (!ctrl && !event.altKey) {
          event.preventDefault();
          dispatch({ type: "patternSelect", pane: index });
          return;
        }
        break;
      default:
        break;
    }
    if (ctrl) {
      const lower = key.toLowerCase();
      if (lower === "a" && event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "patternSelect", pane: index });
      } else if (lower === "a" && !event.shiftKey) {
        event.preventDefault();
        setSelection({ selected: entries.map((entry) => entry.path), focused: data.focused, anchor: data.anchor });
      } else if (lower === "i" && !event.shiftKey) {
        event.preventDefault();
        const selectedNow = new Set(data.selected);
        const inverted = entries.filter((entry) => !selectedNow.has(entry.path)).map((entry) => entry.path);
        setSelection({ selected: inverted, focused: inverted[0] ?? data.focused, anchor: inverted[0] ?? null });
      } else if (lower === "b" && !event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "toggleFlatView", pane: index });
      } else if (lower === "c" && event.shiftKey) {
        event.preventDefault();
        const paths = selectedPaths.length > 0 ? selectedPaths : tab.kind === "folder" ? [tab.path] : [];
        void actions.copyText(paths.join("\r\n"), paths.length === 1 ? "path" : "paths");
      } else if (lower === "c") {
        event.preventDefault();
        void actions.copyToClipboard(selectedPaths, false);
      } else if (lower === "x") {
        event.preventDefault();
        void actions.copyToClipboard(selectedPaths, true);
      } else if (lower === "v") {
        const target = event.target;
        if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
          return;
        }
        event.preventDefault();
        void actions.paste(index);
      } else if (lower === "n" && event.shiftKey) {
        const target = event.target;
        if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
          return;
        }
        event.preventDefault();
        void actions.createNew(index, "folder");
      } else if (lower === "l") {
        event.preventDefault();
        setEditingPath(true);
      } else if (key === " ") {
        event.preventDefault();
        if (data.focused) {
          setSelection(clickSelection(entries, selection, data.focused, true, false));
        }
      } else if (key === "Enter") {
        event.preventDefault();
        for (const entry of selectedEntries().filter((each) => each.isDir)) {
          actions.openInNewTab(index, entry.path, false);
        }
      }
      return;
    }
    if (event.shiftKey && key === "Insert") {
      event.preventDefault();
      void actions.paste(index);
      return;
    }
    if (key.length === 1 && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      typed.current.text = now - typed.current.at > TYPE_AHEAD_MS ? key : typed.current.text + key;
      typed.current.at = now;
      const found = typeAhead(entries, data.focused, typed.current.text);
      if (found) {
        setSelection({ selected: [found.path], focused: found.path, anchor: found.path });
      }
    }
  };

  const onLayout = useCallback((next: { perRow: number; perPage: number }) => {
    layout.current = next;
  }, []);

  const onMarqueeStart = (additive: boolean) => {
    const current = { selected: data.selected.slice(), focused: data.focused, anchor: data.anchor };
    marqueeBefore.current = current;
    marqueeApplied.current = current;
    marqueeBase.current = additive ? current.selected : [];
  };

  const onMarqueeChange = (paths: string[], additive: boolean, focusPath: string | null, committed: boolean) => {
    const next = marqueeSelection(entries, marqueeBase.current, paths, additive, marqueeBefore.current);
    const applied: SelectionState = committed
      ? { ...next, focused: focusPath ?? next.focused, anchor: focusPath ?? next.anchor }
      : { selected: next.selected, focused: marqueeBefore.current.focused, anchor: marqueeBefore.current.anchor };
    const previous = marqueeApplied.current;
    if (
      previous &&
      previous.focused === applied.focused &&
      previous.anchor === applied.anchor &&
      previous.selected.length === applied.selected.length &&
      previous.selected.every((path, pathIndex) => path === applied.selected[pathIndex])
    ) {
      return;
    }
    marqueeApplied.current = applied;
    setSelection(applied);
  };

  const onMarqueeCancel = () => {
    const previous = marqueeBefore.current;
    marqueeApplied.current = previous;
    setSelection({ selected: previous.selected.slice(), focused: previous.focused, anchor: previous.anchor });
  };

  const emptyText = data.loading
    ? "Loading…"
    : data.filter
      ? "Nothing matches the filter."
      : (listing?.entries.length ?? 0) > 0
        ? "Everything here is hidden. Press Ctrl+H to show hidden items."
        : "This folder is empty.";

  const viewProps: FileViewProps = {
    idPrefix,
    entries,
    selected: selectedSet,
    focused: data.focused,
    renaming: data.renaming,
    cut: cutSet,
    sizes: data.sizes,
    measuring,
    active,
    showExtensions: settings.showExtensions,
    showDownloadActivity: settings.showDownloadActivity,
    dropFolder: tab.kind === "folder" && !isArchiveVirtualPath(tab.path) ? tab.path : null,
    emptyText,
    viewRef,
    onKeyDown,
    onItemPointerDown,
    onItemClick,
    onItemDoubleClick: (entry) => actions.doubleClickEntry(index, entry),
    onItemContextMenu,
    onBackgroundClick,
    onBackgroundContextMenu,
    onMarqueeStart,
    onMarqueeChange,
    onMarqueeCancel,
    onRenameCommit: (entry, name) => {
      void actions.commitRename(tab.id, entry.path, name);
      focusPane(index);
    },
    onRenameCancel: () => {
      actions.cancelRename(tab.id);
      focusPane(index);
    },
    onLayout,
  };

  const canBack = tab.historyIndex > 0;
  const canForward = tab.historyIndex < tab.history.length - 1;
  const selectedSize = data.selected.reduce((sum, path) => {
    const entry = byPath.get(path);
    return sum + (entry ? (entry.isDir ? (data.sizes[pathKey(entry.path)] ?? 0) : entry.size) : 0);
  }, 0);
  const searchTabs = pane.tabs.filter((each) => each.kind === "search");
  const showPreview = settings.previewVisible && previewBelow(state.session.panes.length, settings.previewPlacement);
  const previewHeight = state.session.previewHeights?.[index] ?? PREVIEW_HEIGHT.initial;
  const previewCollapsed = state.session.previewCollapsed?.[index] === true;

  const togglePreviewCollapsed = () => {
    const flags = state.session.panes.map((_, paneIndex) => state.session.previewCollapsed?.[paneIndex] === true);
    flags[index] = !previewCollapsed;
    dispatch({ type: "layout", patch: { previewCollapsed: flags } });
  };

  const resizePreview = (delta: number) => {
    const frameHeight = frame.current?.clientHeight ?? 0;
    const limit = frameHeight > 0 ? Math.min(PREVIEW_HEIGHT.max, Math.max(PREVIEW_HEIGHT.min, frameHeight - 120)) : PREVIEW_HEIGHT.max;
    const next = Math.min(limit, Math.max(PREVIEW_HEIGHT.min, previewDrag.current - delta));
    const heights = state.session.panes.map((_, paneIndex) => state.session.previewHeights?.[paneIndex] ?? PREVIEW_HEIGHT.initial);
    heights[index] = next;
    dispatch({ type: "layout", patch: { previewHeights: heights } });
  };

  return (
    <section
      id={idPrefix}
      ref={frame}
      aria-label={`Pane ${index + 1}`}
      onPointerDownCapture={() => actions.activatePane(index)}
      className={cn("flex h-full min-h-0 min-w-0 flex-col", active ? "pane-active" : "pane-inactive")}
    >
      <PaneTabs
        idPrefix={idPrefix}
        paneIndex={index}
        pane={pane}
        active={active}
        onActivate={(tabId) => dispatch({ type: "activateTab", pane: index, tabId })}
        onCloseTabs={(tabIds, replace) => dispatch({ type: "closeTabs", pane: index, tabIds, replace })}
        onCloseAll={() => dispatch({ type: "closeAllTabs" })}
        closeOnDoubleClick={settings.closeTabOnDoubleClick}
        onNew={() => dispatch({ type: "openTab", pane: index, location: { kind: tab.kind === "folder" ? "folder" : "this-pc", path: tab.kind === "folder" ? tab.path : "" } })}
        onMove={(from, to) => dispatch({ type: "moveTab", pane: index, from, to })}
        onTransfer={(fromPane, from, toPane, to) => dispatch({ type: "transferTab", fromPane, from, toPane, to })}
      />
      <div id={`${idPrefix}-toolbar`} className="flex h-9 shrink-0 items-center gap-1 border-b border-zinc-800 px-1">
        <ToolButton id={`${idPrefix}-back`} title="Back (Alt+Left)" disabled={!canBack} onClick={() => actions.back(index)}>
          <ArrowLeft id={`${idPrefix}-back-icon`} className="size-4" aria-hidden="true" />
        </ToolButton>
        <ToolButton id={`${idPrefix}-forward`} title="Forward (Alt+Right)" disabled={!canForward} onClick={() => actions.forward(index)}>
          <ArrowRight id={`${idPrefix}-forward-icon`} className="size-4" aria-hidden="true" />
        </ToolButton>
        <ToolButton id={`${idPrefix}-up`} title="Up (Backspace)" disabled={tab.kind !== "folder"} onClick={() => actions.goUp(index)}>
          <ArrowUp id={`${idPrefix}-up-icon`} className="size-4" aria-hidden="true" />
        </ToolButton>
        <ToolButton id={`${idPrefix}-refresh`} title="Refresh (F5)" disabled={tab.kind !== "folder"} onClick={() => actions.refresh(index)}>
          <RotateCw id={`${idPrefix}-refresh-icon`} className={cn("size-3.5", data.loading && "animate-spin")} aria-hidden="true" />
        </ToolButton>
        <Breadcrumb
          id={`${idPrefix}-breadcrumb`}
          kind={tab.kind}
          path={tab.path}
          label={tabLabel(tab)}
          editing={editingPath}
          onEditingChange={(next) => {
            setEditingPath(next);
            if (!next) {
              focusPane(index);
            }
          }}
          onNavigate={(path) => actions.openFolder(index, path)}
          onSegmentMenu={(event, path) => {
            actions.activatePane(index);
            dispatch({
              type: "contextMenu",
              menu: { x: event.clientX, y: event.clientY, pane: index, folder: parentPath(path) ?? path, paths: [path], source: "pane", folders: true },
            });
          }}
          onThisPc={() => actions.navigate(index, { kind: "this-pc", path: "" })}
          onDrop={onDrop}
          onDraggedOut={onDraggedOut}
        />
        {tab.kind === "folder" ? (
          <>
            {!isArchiveVirtualPath(tab.path) ? <NewMenu id={`${idPrefix}-new`} pane={index} /> : null}
            {!isArchiveVirtualPath(tab.path) ? (
              <ToolButton
                id={`${idPrefix}-flat`}
                title="Flat view (Ctrl+B)"
                pressed={tab.flatView === true}
                onClick={() => dispatch({ type: "toggleFlatView", pane: index })}
              >
                <FolderTree id={`${idPrefix}-flat-icon`} className="size-4" aria-hidden="true" />
              </ToolButton>
            ) : null}
            <SortMenu
              id={`${idPrefix}-sort`}
              sort={tab.sort}
              groupBy={tab.groupBy ?? "none"}
              onSort={(sort) => dispatch({ type: "setSort", pane: index, sort })}
              onGroupBy={(groupBy) => dispatch({ type: "setGroupBy", pane: index, groupBy })}
            />
            <ViewMenu
              id={`${idPrefix}-view`}
              view={tab.view}
              onView={(view) => dispatch({ type: "setView", pane: index, view })}
              onDesign={() => {
                dispatch({ type: "setView", pane: index, view: "details" });
                setDesignerOpen(true);
              }}
            />
          </>
        ) : null}
      </div>
      {findOpen ? (
        <div id={`${idPrefix}-find`} className="flex h-8 shrink-0 items-center gap-1.5 border-b border-zinc-800 px-2">
          <Search id={`${idPrefix}-find-icon`} className="size-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
          <input
            id={`${idPrefix}-find-input`}
            ref={findRef}
            value={data.filter}
            placeholder={canRecurse && data.recursiveFind ? "Search folder and subfolders" : "Search this folder"}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(event) => dispatch({ type: "filter", tabId: tab.id, filter: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeFind();
              }
            }}
            className="h-6 min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
          />
          {canRecurse ? (
            <button
              id={`${idPrefix}-find-recursive`}
              type="button"
              title="Include subfolders"
              aria-pressed={data.recursiveFind}
              onClick={() => {
                dispatch({ type: "filter", tabId: tab.id, filter: data.filter, recursiveFind: !data.recursiveFind });
                findRef.current?.focus();
              }}
              className={cn("flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs",
                data.recursiveFind ? "bg-sky-900/60 text-sky-200" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200")}
            >
              <FolderTree id={`${idPrefix}-find-recursive-icon`} className="size-3.5" aria-hidden="true" />
              Subfolders
            </button>
          ) : null}
          <span id={`${idPrefix}-find-count`} className="shrink-0 text-xs text-zinc-500 tabular-nums">
            {recursiveQuery && data.loading ? "Searching…" : data.filter ? `${entries.length.toLocaleString()} found` : ""}
          </span>
          <button
            id={`${idPrefix}-find-close`}
            type="button"
            title="Close search (Escape)"
            aria-label="Close search"
            onClick={closeFind}
            className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X id={`${idPrefix}-find-close-icon`} className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {tab.kind === "folder" && tab.flatView && !isArchiveVirtualPath(tab.path) ? (
        <div id={`${idPrefix}-flat-bar`} className="flex h-7 shrink-0 items-center gap-2 border-b border-zinc-800 bg-sky-950/30 px-2.5 text-xs text-sky-200">
          <FolderTree id={`${idPrefix}-flat-bar-icon`} className="size-3.5 text-sky-400" aria-hidden="true" />
          <span id={`${idPrefix}-flat-bar-text`} className="flex-1 truncate">
            Flat view — showing nested files from subfolders
          </span>
          <button
            id={`${idPrefix}-flat-bar-exit`}
            type="button"
            onClick={() => dispatch({ type: "toggleFlatView", pane: index })}
            className="rounded px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-zinc-800"
          >
            Exit
          </button>
        </div>
      ) : null}
      {tab.kind === "folder" && isArchiveVirtualPath(tab.path) ? (
        <div id={`${idPrefix}-archive-bar`} className="flex h-7 shrink-0 items-center gap-2 border-b border-zinc-800 bg-amber-950/25 px-2.5 text-xs text-amber-200">
          <Archive id={`${idPrefix}-archive-bar-icon`} className="size-3.5 text-amber-300" aria-hidden="true" />
          <span id={`${idPrefix}-archive-bar-text`} className="flex-1 truncate">
            Browsing archive — drag files out to extract, or double-click to preview/open
          </span>
          <button
            id={`${idPrefix}-archive-bar-extract`}
            type="button"
            onClick={() => {
              const split = splitArchivePath(tab.path);
              if (split) {
                void actions.extractSmart(index, split.archive, false);
              }
            }}
            className="rounded border border-amber-500/40 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/20"
          >
            Extract here (smart)
          </button>
        </div>
      ) : null}
      <div id={`${idPrefix}-content`} className="relative flex min-h-0 flex-1 flex-col">
        {data.loading ? <div id={`${idPrefix}-loading`} className="absolute inset-x-0 top-0 z-20 h-0.5 animate-pulse bg-sky-500" /> : null}
        {tab.kind === "folder" ? (
          data.error ? (
            <div id={`${idPrefix}-error`} ref={viewRef} tabIndex={0} onKeyDown={onKeyDown} className="flex flex-col items-start gap-2 p-4 outline-none">
              <p id={`${idPrefix}-error-text`} className="text-sm text-red-300">
                {data.error}
              </p>
              <div id={`${idPrefix}-error-actions`} className="flex gap-2">
                <button
                  id={`${idPrefix}-error-retry`}
                  type="button"
                  onClick={() => actions.refresh(index)}
                  className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  Try again
                </button>
                <button
                  id={`${idPrefix}-error-up`}
                  type="button"
                  onClick={() => actions.goUp(index)}
                  className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  Go up
                </button>
              </div>
            </div>
          ) : tab.view === "grid" ? (
            <FileGrid {...viewProps} />
          ) : (
            <FileList
              {...viewProps}
              sort={tab.sort}
              groupBy={tab.groupBy ?? "none"}
              onSort={(sort) => dispatch({ type: "setSort", pane: index, sort })}
              onSelectGroup={(paths) => setSelection({ selected: paths, focused: paths[0] ?? null, anchor: paths[0] ?? null })}
              widths={state.session.columnWidths}
              hiddenColumns={state.session.hiddenColumns}
              layout={state.session.detailsLayout}
              variant={variant}
              onColumnWidth={(column, width) => dispatch({ type: "columnWidth", column, width })}
              onToggleColumn={(column) => dispatch({ type: "toggleColumn", column })}
            />
          )
        ) : null}
        {tab.kind === "this-pc" ? (
          <ThisPcView
            idPrefix={idPrefix}
            viewRef={viewRef}
            onOpen={(path) => actions.openFolder(index, path)}
            onContextMenu={(event, path, drive) => {
              event.preventDefault();
              dispatch({ type: "contextMenu", menu: { x: event.clientX, y: event.clientY, pane: index, folder: null, paths: [path], source: "pane", drive } });
            }}
          />
        ) : null}
        {tab.kind === "recycle-bin" ? (
          <div id={`${idPrefix}-recycle-bin`} ref={viewRef} tabIndex={0} className="flex min-h-0 flex-1 flex-col outline-none">
            <RecycleBin />
          </div>
        ) : null}
        {searchTabs.map((searchTab) => (
          <div
            id={`${idPrefix}-search-${searchTab.id}`}
            key={searchTab.id}
            ref={searchTab.id === tab.id ? viewRef : undefined}
            tabIndex={searchTab.id === tab.id ? 0 : -1}
            className={cn("min-h-0 flex-1 flex-col outline-none", searchTab.id === tab.id ? "flex" : "hidden")}
          >
            <Suspense fallback={null}>
              <DeepSearch
                scope={searchTab.path || undefined}
                initialQuery={searchTab.query ?? ""}
                onQueryChange={(query) => dispatch({ type: "setQuery", tabId: searchTab.id, query })}
                onNavigate={(folder, select) =>
                  dispatch({ type: "openTab", pane: index, location: { kind: "folder", path: folder }, select })
                }
              />
            </Suspense>
          </div>
        ))}
      </div>
      {tab.kind === "folder" ? (
        <footer id={`${idPrefix}-footer`} className="flex h-6 shrink-0 items-center gap-2 border-t border-zinc-800 px-2 text-xs text-zinc-500 select-none">
          <span id={`${idPrefix}-count`} className="tabular-nums">
            {plural(entries.length, "item")}
            {entries.length !== (listing?.entries.length ?? 0) ? ` of ${(listing?.entries.length ?? 0).toLocaleString()}` : ""}
          </span>
          {data.selected.length > 0 ? (
            <span id={`${idPrefix}-selected`} className="tabular-nums text-zinc-300">
              {data.selected.length.toLocaleString()} selected{selectedSize > 0 ? ` · ${formatBytes(selectedSize)}` : ""}
            </span>
          ) : null}
          {progress ? (
            <span id={`${idPrefix}-measuring`} role="status" className="flex shrink-0 items-center gap-1 tabular-nums">
              <Loader2 id={`${idPrefix}-measuring-icon`} className="size-3 animate-spin" aria-hidden="true" />
              Measuring {progress.done}/{progress.total}
            </span>
          ) : showsSize && !data.loading && !isArchiveVirtualPath(tab.path) && entries.some((entry) => entry.isDir) ? (
            <button
              id={`${idPrefix}-get-all-sizes`}
              type="button"
              title="Calculate sizes for all listed folders, including their contents. Large folders can take a while."
              className="shrink-0 rounded px-1 text-sky-400 hover:bg-zinc-800 hover:text-sky-300"
              onClick={() => setRequest({ listing, paths: entries.filter((entry) => entry.isDir).map((entry) => entry.path) })}
            >
              Get All Sizes
            </button>
          ) : null}
          {listing?.free != null && listing.total ? (
            <span id={`${idPrefix}-free`} className="ml-auto truncate tabular-nums">
              {formatBytes(listing.free)} free of {formatBytes(listing.total)}
            </span>
          ) : null}
        </footer>
      ) : null}
      {showPreview ? (
        <>
          {previewCollapsed ? null : (
            <Splitter
              id={`${idPrefix}-preview-splitter`}
              label="Resize preview"
              orientation="horizontal"
              onDragStart={() => {
                previewDrag.current = state.session.previewHeights?.[index] ?? PREVIEW_HEIGHT.initial;
              }}
              onDrag={resizePreview}
              onReset={() => {
                const heights = state.session.panes.map((_, paneIndex) =>
                  paneIndex === index ? PREVIEW_HEIGHT.initial : (state.session.previewHeights?.[paneIndex] ?? PREVIEW_HEIGHT.initial),
                );
                dispatch({ type: "layout", patch: { previewHeights: heights } });
              }}
            />
          )}
          <PreviewPanel pane={index} placement="bottom" height={previewHeight} collapsed={previewCollapsed} onToggleCollapsed={togglePreviewCollapsed} />
        </>
      ) : null}
      <FileViewDesigner
        open={designerOpen}
        entries={entries}
        showExtensions={settings.showExtensions}
        sizes={data.sizes}
        layout={state.session.detailsLayout}
        hiddenColumns={state.session.hiddenColumns}
        widths={state.session.columnWidths}
        onClose={() => setDesignerOpen(false)}
        onApply={(draft) => {
          dispatch({ type: "detailsLayout", layout: draft.layout, hiddenColumns: draft.hidden, columnWidths: draft.widths });
          setDesignerOpen(false);
        }}
      />
    </section>
  );
}
