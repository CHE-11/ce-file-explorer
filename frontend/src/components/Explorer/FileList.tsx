import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Cloud } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { ColumnId, DetailsLayout, FsEntry, GroupBy, SortKey, SortState } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { useExplorerRowHeight } from "../../lib/density";
import { displayName, entrySize, groupEntries, THUMBNAIL_EXTENSIONS } from "../../lib/entries";
import { COLUMNS, DEFAULT_DETAILS_LAYOUT } from "../../lib/explorer-store";
import { formatBytes, formatDateTime, pathId } from "../../lib/format";
import { iconKey, useThumbnail } from "../../lib/icons";
import { MarqueeBox, useMarqueeSelect, type MarqueeRect } from "../../lib/marquee";
import { pathKey } from "../../lib/paths";
import { listVariant, type ListVariant } from "../../lib/views";
import { AgeCell } from "./AgeCell";
import { DownloadActivity, isPartialDownload } from "./DownloadActivity";
import { FileIcon } from "./FileIcon";
import { LinkBadge } from "./LinkBadge";
import { InlineRename } from "./InlineRename";
import { useNow, type FileViewProps } from "./view-props";

type FileListProps = FileViewProps & {
  sort: SortState;
  groupBy?: GroupBy;
  onSort: (sort: SortState) => void;
  onSelectGroup?: (paths: string[]) => void;
  widths: Partial<Record<ColumnId, number>>;
  hiddenColumns: ColumnId[];
  layout: DetailsLayout;
  variant?: ListVariant;
  onColumnWidth: (column: ColumnId, width: number) => void;
  onToggleColumn: (column: ColumnId) => void;
};

const SORT_FOR: Partial<Record<ColumnId, SortKey>> = {
  name: "name",
  extension: "extension",
  size: "size",
  age: "modified",
  modified: "modified",
  created: "created",
  attributes: "attributes",
};

const GROUP_ROW_HEIGHT = 28;
const DEFAULT_VARIANT = listVariant("details");

const POWERSHELL_LABELS: Partial<Record<ColumnId, string>> = {
  attributes: "Mode",
  modified: "LastWriteTime",
  size: "Length",
  name: "Name",
};

function canThumb(entry: FsEntry) {
  return !entry.isDir && !entry.cloudOnly && THUMBNAIL_EXTENSIONS.has(entry.extension);
}

export function FileList(props: FileListProps) {
  const {
    idPrefix,
    entries,
    selected,
    focused,
    renaming,
    cut,
    sizes,
    measuring,
    active,
    showExtensions,
    dropFolder,
    emptyText,
    viewRef,
    sort,
    groupBy = "none",
    widths,
    hiddenColumns,
    layout = DEFAULT_DETAILS_LAYOUT,
    variant = DEFAULT_VARIANT,
  } = props;
  const now = useNow();
  const rowHeight = useExplorerRowHeight();
  const tallRow = (entry: FsEntry) => variant.thumbRow > 0 && (!variant.thumbsOnlyForMedia || canThumb(entry));
  const heightOf = (entry: FsEntry | undefined) => (entry && tallRow(entry) ? Math.max(variant.thumbRow, rowHeight) : rowHeight);
  const [headerMenu, setHeaderMenu] = useState<{ x: number; y: number } | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const columns = variant.columns
    ? variant.columns.map((id) => COLUMNS.find((column) => column.id === id)).filter((column) => column !== undefined)
    : COLUMNS.filter((column) => !hiddenColumns.includes(column.id));
  const columnLabel = (column: (typeof COLUMNS)[number]) => (variant.mono ? (POWERSHELL_LABELS[column.id] ?? column.label) : column.label);
  const template = columns
    .map((column) => {
      const width = widths[column.id] ?? column.initial;
      return column.id === "name" ? `minmax(${width}px, 1fr)` : `${width}px`;
    })
    .join(" ");
  const minWidth = columns.reduce((sum, column) => sum + (widths[column.id] ?? column.initial), 0);

  type DisplayRow =
    | { kind: "group"; id: string; label: string; count: number; paths: string[] }
    | { kind: "entry"; entry: FsEntry };

  const displayRows = useMemo<DisplayRow[]>(() => {
    if (groupBy === "none") {
      return entries.map((entry) => ({ kind: "entry", entry }));
    }
    const groups = groupEntries(entries, groupBy, sizes, now);
    const rows: DisplayRow[] = [];
    for (const group of groups) {
      rows.push({
        kind: "group",
        id: group.id,
        label: group.label,
        count: group.entries.length,
        paths: group.entries.map((e) => e.path),
      });
      if (!collapsedGroups.has(group.id)) {
        for (const entry of group.entries) {
          rows.push({ kind: "entry", entry });
        }
      }
    }
    return rows;
  }, [entries, groupBy, sizes, now, collapsedGroups]);

  const virtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => viewRef.current,
    estimateSize: (index) => {
      const row = displayRows[index];
      if (!row || row.kind === "group") {
        return GROUP_ROW_HEIGHT;
      }
      return heightOf(row.entry);
    },
    overscan: 12,
    scrollPaddingStart: rowHeight + 4,
  });

  useLayoutEffect(() => {
    virtualizer.measure();
  }, [virtualizer, variant, rowHeight, groupBy, collapsedGroups]);

  const seenFolder = useRef({ path: dropFolder, entries });
  useLayoutEffect(() => {
    const previous = seenFolder.current;
    seenFolder.current = { path: dropFolder, entries };
    if (previous.path !== dropFolder && previous.entries !== entries) {
      viewRef.current?.scrollTo({ top: 0 });
    }
  }, [dropFolder, entries, viewRef]);

  const focusIndex = focused ? displayRows.findIndex((row) => row.kind === "entry" && row.entry.path === focused) : -1;
  useEffect(() => {
    if (focusIndex >= 0) {
      virtualizer.scrollToIndex(focusIndex, { align: "auto" });
    }
  }, [focusIndex, selected, virtualizer]);

  const { onLayout } = props;
  useEffect(() => {
    const element = viewRef.current;
    if (!element) {
      return;
    }
    const report = () => onLayout({ perRow: 1, perPage: Math.max(1, Math.floor(element.clientHeight / rowHeight) - 2) });
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewRef, onLayout, rowHeight]);

  const rowStyle: CSSProperties = { gridTemplateColumns: template, minWidth };

  const marquee = useMarqueeSelect(viewRef, {
    hitTest: (rect) => {
      virtualizer.getTotalSize();
      return rowsInRect(
        idPrefix,
        viewRef.current,
        displayRows.map((row) => (row.kind === "entry" ? row.entry.path : null)),
        virtualizer.measurementsCache,
        rect,
      );
    },
    onStart: props.onMarqueeStart,
    onChange: props.onMarqueeChange,
    onCancel: props.onMarqueeCancel,
  });

  return (
    <div id={`${idPrefix}-list`} className="folder-view relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        id={`${idPrefix}-list-scroll`}
        ref={viewRef}
        tabIndex={0}
        role="grid"
        aria-label="Files"
        aria-multiselectable="true"
        data-drop-path={dropFolder ?? undefined}
        onKeyDown={props.onKeyDown}
        onPointerDown={marquee.onPointerDown}
        onClick={props.onBackgroundClick}
        onContextMenu={props.onBackgroundContextMenu}
        className="mx-[1px] min-h-0 flex-1 overflow-auto outline-none select-none"
      >
        <div
          id={`${idPrefix}-list-header`}
          role="row"
          data-marquee-ignore=""
          style={rowStyle}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!variant.columns) {
              setHeaderMenu({ x: event.clientX, y: event.clientY });
            }
          }}
          className="sticky top-0 z-10 grid h-7 border-b border-zinc-800 bg-zinc-900 text-xs text-zinc-400 select-none"
        >
          {columns.map((column) => (
            <HeaderCell
              key={column.id}
              id={`${idPrefix}-col-${column.id}`}
              label={columnLabel(column)}
              align={layout.align[column.id] ?? column.align}
              sorted={SORT_FOR[column.id] === sort.key}
              descending={sort.descending}
              width={widths[column.id] ?? column.initial}
              onSort={() => {
                const key = SORT_FOR[column.id] ?? "name";
                const descending = sort.key === key ? !sort.descending : key === "size" || key === "modified" || key === "created";
                props.onSort({ key, descending });
              }}
              onResize={(width) => props.onColumnWidth(column.id, width)}
            />
          ))}
        </div>
        {entries.length === 0 ? (
          <p id={`${idPrefix}-empty`} className="px-4 py-6 text-sm text-zinc-500">
            {emptyText}
          </p>
        ) : (
          <div id={`${idPrefix}-rows`} role="rowgroup" style={{ height: virtualizer.getTotalSize(), minWidth }} className="relative">
            {virtualizer.getVirtualItems().map((item) => {
              const row = displayRows[item.index];
              if (!row) {
                return null;
              }
              if (row.kind === "group") {
                const isCollapsed = collapsedGroups.has(row.id);
                const groupId = `${idPrefix}-group-${row.id}`;
                return (
                  <div
                    id={groupId}
                    key={`group:${row.id}`}
                    data-marquee-ignore=""
                    ref={virtualizer.measureElement}
                    data-index={item.index}
                    style={{ minWidth, height: GROUP_ROW_HEIGHT, transform: `translateY(${item.start}px)` }}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCollapsedGroups((prev) => {
                        const next = new Set(prev);
                        if (next.has(row.id)) {
                          next.delete(row.id);
                        } else {
                          next.add(row.id);
                        }
                        return next;
                      });
                    }}
                    className="group absolute left-0 top-0 flex w-full cursor-pointer items-center gap-1.5 border-b border-zinc-800/80 bg-zinc-900/80 px-2 text-xs font-semibold text-sky-300 select-none hover:bg-zinc-800/70"
                  >
                    {isCollapsed ? (
                      <ChevronRight id={`${groupId}-chevron`} className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                    ) : (
                      <ChevronDown id={`${groupId}-chevron`} className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                    )}
                    <span id={`${groupId}-label`} className="truncate">
                      {row.label}
                    </span>
                    <span id={`${groupId}-count`} className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-normal text-zinc-400 tabular-nums">
                      {row.count}
                    </span>
                    {props.onSelectGroup ? (
                      <button
                        id={`${groupId}-select`}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          props.onSelectGroup?.(row.paths);
                        }}
                        className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-normal text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-zinc-700 hover:text-zinc-100"
                      >
                        Select group
                      </button>
                    ) : null}
                  </div>
                );
              }
              const entry = row.entry;
              const rowId = `${idPrefix}-row-${pathId(entry.path)}`;
              const isSelected = selected.has(entry.path);
              const size = entrySize(entry, sizes);
              const tall = tallRow(entry);
              const partial = props.showDownloadActivity && isPartialDownload(entry);
              return (
                <div
                  id={rowId}
                  key={entry.path}
                  role="row"
                  aria-selected={isSelected}
                  data-select-item=""
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  data-drop-path={entry.isDir ? entry.path : undefined}
                  style={{ ...rowStyle, height: heightOf(entry), transform: `translateY(${item.start}px)` }}
                  onPointerDown={(event) => props.onItemPointerDown(event, entry)}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onItemClick(event, entry);
                  }}
                  onDoubleClick={() => props.onItemDoubleClick(entry)}
                  onContextMenu={(event) => {
                    event.stopPropagation();
                    props.onItemContextMenu(event, entry);
                  }}
                  className={cn(
                    "absolute left-0 top-0 grid w-full cursor-default items-center overflow-hidden select-none",
                    variant.mono ? "font-mono text-xs" : "text-sm",
                    isSelected ? (active ? "row-selected" : "row-selected-dim") : "hover:bg-zinc-900",
                    active && focused === entry.path && "row-focused",
                    (cut.has(pathKey(entry.path)) || entry.hidden) && "row-cut",
                  )}
                >
                  {columns.map((column) => {
                    const cellId = `${rowId}-${column.id}`;
                    const align = layout.align[column.id] ?? column.align;
                    const alignClass = align === "right" ? "justify-end text-right" : "justify-start text-left";
                    switch (column.id) {
                      case "name":
                        return (
                          <div id={cellId} key={column.id} role="gridcell" className={cn("flex h-full min-w-0 items-center gap-1.5 px-2", alignClass)}>
                            {tall ? (
                              <RowThumb id={`${cellId}-thumb`} entry={entry} size={Math.max(variant.thumbRow, rowHeight) - 8} />
                            ) : layout.showIcon ? (
                              <FileIcon id={`${cellId}-icon`} iconKey={iconKey(entry)} extension={entry.extension} isDir={entry.isDir} style={{ width: layout.iconSize, height: layout.iconSize }} />
                            ) : null}
                            <LinkBadge id={`${cellId}-link`} entry={entry} />
                            {partial && <DownloadActivity id={`${cellId}-download`} />}
                            {renaming === entry.path ? (
                              <InlineRename
                                id={`${cellId}-rename`}
                                name={entry.name}
                                isDir={entry.isDir}
                                onCommit={(name) => props.onRenameCommit(entry, name)}
                                onCancel={props.onRenameCancel}
                              />
                            ) : (
                              <span id={`${cellId}-text`} className={cn("truncate", entry.isDir ? "text-zinc-100" : "text-zinc-200")} title={entry.name}>
                                {displayName(entry, showExtensions)}
                              </span>
                            )}
                            {entry.cloudOnly ? (
                              <Cloud id={`${cellId}-cloud`} className="size-3 shrink-0 text-sky-400" aria-label="Online only" />
                            ) : null}
                            {entry.relativeDir ? (
                              <span id={`${cellId}-reldir`} title={entry.relativeDir} className="ml-1 max-w-40 shrink-0 truncate rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                {entry.relativeDir}
                              </span>
                            ) : null}
                          </div>
                        );
                      case "extension":
                        return (
                          <span id={cellId} key={column.id} role="gridcell" className={cn("truncate px-2 text-xs text-zinc-400", alignClass)}>
                            {entry.isDir ? "" : entry.extension}
                          </span>
                        );
                      case "size":
                        return (
                          <span id={cellId} key={column.id} role="gridcell" className={cn("truncate px-2 text-xs tabular-nums text-zinc-300", alignClass)}>
                            {partial ? "Partial" : size >= 0 ? formatBytes(size) : entry.isDir && measuring ? "…" : ""}
                          </span>
                        );
                      case "age":
                        return (
                          <span id={cellId} key={column.id} role="gridcell" className={cn("flex px-2 text-xs", alignClass)}>
                            <AgeCell id={`${cellId}-value`} modified={entry.modified} now={now} />
                          </span>
                        );
                      case "modified":
                        return (
                          <span id={cellId} key={column.id} role="gridcell" className={cn("truncate px-2 text-xs tabular-nums text-zinc-400", alignClass)}>
                            {formatDateTime(entry.modified)}
                          </span>
                        );
                      case "created":
                        return (
                          <span id={cellId} key={column.id} role="gridcell" className={cn("truncate px-2 text-xs tabular-nums text-zinc-400", alignClass)}>
                            {formatDateTime(entry.created)}
                          </span>
                        );
                      default:
                        return (
                          <span id={cellId} key={column.id} role="gridcell" className={cn("truncate px-2 font-mono text-xs text-zinc-500", alignClass)}>
                            {entry.attributeText}
                          </span>
                        );
                    }
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <MarqueeBox id={`${idPrefix}-marquee`} box={marquee.overlay} />
      {headerMenu ? (
        <ColumnMenu
          id={`${idPrefix}-columns-menu`}
          x={headerMenu.x}
          y={headerMenu.y}
          hidden={hiddenColumns}
          onToggle={props.onToggleColumn}
          onClose={() => setHeaderMenu(null)}
        />
      ) : null}
    </div>
  );
}

/** A thumbnail for media files, or the shell icon at the same size for everything else. */
function RowThumb({ id, entry, size }: { id: string; entry: FsEntry; size: number }) {
  const thumbnail = useThumbnail(canThumb(entry) ? entry.path : null, size * 2, entry.modified);
  return (
    <span id={id} className="flex shrink-0 items-center justify-center" style={{ width: size * 1.4, height: size }}>
      {thumbnail ? (
        <img id={`${id}-image`} src={thumbnail} alt="" draggable={false} className="max-h-full max-w-full rounded-sm object-contain" />
      ) : (
        <FileIcon id={`${id}-icon`} iconKey={iconKey(entry)} extension={entry.extension} isDir={entry.isDir} style={{ width: size * 0.75, height: size * 0.75 }} />
      )}
    </span>
  );
}

function HeaderCell({
  id,
  label,
  align,
  sorted,
  descending,
  width,
  onSort,
  onResize,
}: {
  id: string;
  label: string;
  align: "left" | "right";
  sorted: boolean;
  descending: boolean;
  width: number;
  onSort: () => void;
  onResize: (width: number) => void;
}) {
  const drag = useRef<{ pointer: number; x: number; width: number } | null>(null);
  const onPointerDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, width };
  };
  return (
    <div id={id} role="columnheader" aria-sort={sorted ? (descending ? "descending" : "ascending") : "none"} className="relative flex min-w-0 items-center">
      <button
        id={`${id}-button`}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onSort();
        }}
        className={cn(
          "flex h-full min-w-0 flex-1 items-center gap-1 px-2 hover:bg-zinc-800 hover:text-zinc-200",
          align === "right" && "justify-end",
          sorted && "text-zinc-100",
        )}
      >
        <span id={`${id}-label`} className="truncate">
          {label}
        </span>
        {sorted ? (
          descending ? (
            <ArrowDown id={`${id}-sort`} className="size-3 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowUp id={`${id}-sort`} className="size-3 shrink-0" aria-hidden="true" />
          )
        ) : null}
      </button>
      <span
        id={`${id}-resize`}
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${label}`}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (drag.current?.pointer === event.pointerId) {
            onResize(drag.current.width + event.clientX - drag.current.x);
          }
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointer === event.pointerId) {
            drag.current = null;
          }
        }}
        onClick={(event) => event.stopPropagation()}
        className="absolute inset-y-1 right-0 w-1.5 cursor-col-resize touch-none border-r border-zinc-700 hover:border-sky-500"
      />
    </div>
  );
}

function ColumnMenu({
  id,
  x,
  y,
  hidden,
  onToggle,
  onClose,
}: {
  id: string;
  x: number;
  y: number;
  hidden: ColumnId[];
  onToggle: (column: ColumnId) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
    };
  }, [onClose]);
  return (
    <div
      id={id}
      role="menu"
      style={{ left: Math.min(x, window.innerWidth - 180), top: Math.min(y, window.innerHeight - 260) }}
      onPointerDown={(event) => event.stopPropagation()}
      className="fixed z-50 w-44 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-xl"
    >
      {COLUMNS.filter((column) => column.id !== "name").map((column) => {
        const shown = !hidden.includes(column.id);
        return (
          <button
            id={`${id}-${column.id}`}
            key={column.id}
            type="button"
            role="menuitemcheckbox"
            aria-checked={shown}
            onClick={() => onToggle(column.id)}
            className="flex w-full items-center gap-2 px-3 py-1 text-left text-zinc-200 hover:bg-zinc-800"
          >
            <span id={`${id}-${column.id}-check`} className="flex size-4 items-center justify-center">
              {shown ? <Check id={`${id}-${column.id}-check-icon`} className="size-3.5 text-sky-400" aria-hidden="true" /> : null}
            </span>
            <span id={`${id}-${column.id}-label`}>{column.label === "Ext" ? "Extension" : column.label === "Attr" ? "Attributes" : column.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Row boxes follow the virtualizer, so items that are not mounted still get selected. */
function rowsInRect(
  idPrefix: string,
  scroll: HTMLElement | null,
  pathsByRow: (string | null)[],
  cache: Array<{ start: number; size: number } | undefined>,
  rect: MarqueeRect,
) {
  const rows = document.getElementById(`${idPrefix}-rows`);
  if (!scroll || !rows || rect.right <= 0 || rect.left >= Math.max(scroll.scrollWidth, 1)) {
    return [];
  }
  const rowsTop = rows.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
  const paths: string[] = [];
  for (let index = 0; index < pathsByRow.length; index++) {
    const path = pathsByRow[index];
    const item = cache[index];
    if (!path || !item) {
      continue;
    }
    const top = rowsTop + item.start;
    if (rect.top < top + item.size && rect.bottom > top) {
      paths.push(path);
    }
  }
  return paths;
}
