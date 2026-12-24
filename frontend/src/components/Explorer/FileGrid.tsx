import { useVirtualizer } from "@tanstack/react-virtual";
import { Cloud } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { displayName, THUMBNAIL_EXTENSIONS } from "../../lib/entries";
import { formatBytes, pathId } from "../../lib/format";
import { iconKey, useThumbnail } from "../../lib/icons";
import { MarqueeBox, useMarqueeSelect, type MarqueeRect } from "../../lib/marquee";
import { pathKey } from "../../lib/paths";
import { FileIcon } from "./FileIcon";
import { DownloadActivity, isPartialDownload, partialDownloadLabel } from "./DownloadActivity";
import { LinkBadge } from "./LinkBadge";
import { InlineRename } from "./InlineRename";
import type { FileViewProps } from "./view-props";

const TILE_WIDTH = 116;
const TILE_HEIGHT = 140;
const THUMB_SIZE = 96;

export function FileGrid(props: FileViewProps) {
  const { idPrefix, entries, selected, focused, renaming, cut, active, showExtensions, dropFolder, emptyText, viewRef, onLayout } = props;
  const [perRow, setPerRow] = useState(1);

  useEffect(() => {
    const element = viewRef.current;
    if (!element) {
      return;
    }
    const measure = () => {
      const next = Math.max(1, Math.floor((element.clientWidth - 8) / TILE_WIDTH));
      setPerRow(next);
      onLayout({ perRow: next, perPage: next * Math.max(1, Math.floor(element.clientHeight / TILE_HEIGHT)) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewRef, onLayout]);

  const rows = Math.ceil(entries.length / perRow);
  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => viewRef.current,
    estimateSize: () => TILE_HEIGHT,
    overscan: 3,
  });

  const seenFolder = useRef({ path: dropFolder, entries });
  useLayoutEffect(() => {
    const previous = seenFolder.current;
    seenFolder.current = { path: dropFolder, entries };
    if (previous.path !== dropFolder && previous.entries !== entries) {
      viewRef.current?.scrollTo({ top: 0 });
    }
  }, [dropFolder, entries, viewRef]);

  const focusIndex = focused ? entries.findIndex((entry) => entry.path === focused) : -1;
  useEffect(() => {
    if (focusIndex >= 0) {
      virtualizer.scrollToIndex(Math.floor(focusIndex / perRow), { align: "auto" });
    }
  }, [focusIndex, perRow, selected, virtualizer]);

  const marquee = useMarqueeSelect(viewRef, {
    hitTest: (rect) => tilesInRect(idPrefix, viewRef.current, entries, perRow, rect),
    onStart: props.onMarqueeStart,
    onChange: props.onMarqueeChange,
    onCancel: props.onMarqueeCancel,
  });

  return (
    <div
      id={`${idPrefix}-grid`}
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
      className="folder-view min-h-0 min-w-0 flex-1 overflow-auto p-1 outline-none select-none"
    >
      {entries.length === 0 ? (
        <p id={`${idPrefix}-empty`} className="px-3 py-5 text-sm text-zinc-500">
          {emptyText}
        </p>
      ) : (
        <div id={`${idPrefix}-grid-rows`} style={{ height: virtualizer.getTotalSize() }} className="relative">
          {virtualizer.getVirtualItems().map((row) => (
            <div
              id={`${idPrefix}-grid-row-${row.index}`}
              key={row.index}
              role="row"
              style={{ transform: `translateY(${row.start}px)`, height: TILE_HEIGHT }}
              className="absolute left-0 top-0 flex w-full"
            >
              {entries.slice(row.index * perRow, row.index * perRow + perRow).map((entry) => (
                <Tile
                  key={entry.path}
                  id={`${idPrefix}-tile-${pathId(entry.path)}`}
                  entry={entry}
                  label={displayName(entry, showExtensions)}
                  selected={selected.has(entry.path)}
                  focused={active && focused === entry.path}
                  active={active}
                  dimmed={cut.has(pathKey(entry.path)) || entry.hidden}
                  renaming={renaming === entry.path}
                  props={props}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      <MarqueeBox id={`${idPrefix}-marquee`} box={marquee.overlay} />
    </div>
  );
}

function Tile({
  id,
  entry,
  label,
  selected,
  focused,
  active,
  dimmed,
  renaming,
  props,
}: {
  id: string;
  entry: FsEntry;
  label: string;
  selected: boolean;
  focused: boolean;
  active: boolean;
  dimmed: boolean;
  renaming: boolean;
  props: FileViewProps;
}) {
  const wantsThumb = !entry.isDir && !entry.cloudOnly && THUMBNAIL_EXTENSIONS.has(entry.extension);
  const thumbnail = useThumbnail(wantsThumb ? entry.path : null, THUMB_SIZE * 2, entry.modified);
  const key = iconKey(entry);
  const partial = props.showDownloadActivity && isPartialDownload(entry);
  return (
    <div
      id={id}
      role="gridcell"
      aria-selected={selected}
      data-select-item=""
      title={entry.isDir ? entry.name : `${entry.name}\n${partial ? partialDownloadLabel : formatBytes(entry.size)}`}
      data-drop-path={entry.isDir ? entry.path : undefined}
      style={{ width: TILE_WIDTH }}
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
        "m-0.5 flex shrink-0 cursor-default flex-col items-center gap-1 rounded-md p-1.5 select-none",
        selected ? (active ? "row-selected" : "row-selected-dim") : "hover:bg-zinc-900",
        focused && "row-focused",
        dimmed && "row-cut",
      )}
    >
      <div id={`${id}-image`} className="relative flex items-center justify-center" style={{ width: THUMB_SIZE, height: THUMB_SIZE }}>
        {thumbnail ? (
          <img id={`${id}-thumb`} src={thumbnail} alt="" draggable={false} className="max-h-full max-w-full object-contain" />
        ) : (
          <FileIcon id={`${id}-glyph`} iconKey={key} extension={entry.extension} isDir={entry.isDir} className="size-12" />
        )}
        <LinkBadge id={`${id}-link`} entry={entry} tile />
        {partial && <DownloadActivity id={`${id}-download`} tile />}
        {entry.cloudOnly ? <Cloud id={`${id}-cloud`} className="absolute bottom-0 right-0 size-4 text-sky-400" aria-label="Online only" /> : null}
      </div>
      {renaming ? (
        <div id={`${id}-rename-wrap`} className="flex h-6 w-full">
          <InlineRename
            id={`${id}-rename`}
            name={entry.name}
            isDir={entry.isDir}
            onCommit={(name) => props.onRenameCommit(entry, name)}
            onCancel={props.onRenameCancel}
            className="text-center text-xs"
          />
        </div>
      ) : (
        <span id={`${id}-name`} className="line-clamp-2 w-full break-words text-center text-xs leading-4 text-zinc-200">
          {label}
        </span>
      )}
    </div>
  );
}

/** Tile boxes follow the grid metrics, so tiles that are not mounted still get selected. */
function tilesInRect(idPrefix: string, scroll: HTMLElement | null, entries: { path: string }[], perRow: number, rect: MarqueeRect) {
  const rows = document.getElementById(`${idPrefix}-grid-rows`);
  if (!scroll || !rows || perRow < 1) {
    return [];
  }
  const scrollBox = scroll.getBoundingClientRect();
  const rowsBox = rows.getBoundingClientRect();
  const originX = rowsBox.left - scrollBox.left + scroll.scrollLeft;
  const originY = rowsBox.top - scrollBox.top + scroll.scrollTop;
  const sample = rows.querySelector<HTMLElement>("[data-select-item]");
  const style = sample ? getComputedStyle(sample) : null;
  const marginLeft = style ? parseFloat(style.marginLeft) || 0 : 0;
  const marginRight = style ? parseFloat(style.marginRight) || 0 : 0;
  const marginTop = style ? parseFloat(style.marginTop) || 0 : 0;
  const tileW = sample?.offsetWidth || TILE_WIDTH;
  const tileH = sample?.offsetHeight || TILE_HEIGHT;
  const strideX = tileW + marginLeft + marginRight;
  const paths: string[] = [];
  for (let index = 0; index < entries.length; index++) {
    const col = index % perRow;
    const row = Math.floor(index / perRow);
    const left = originX + marginLeft + col * strideX;
    const top = originY + marginTop + row * TILE_HEIGHT;
    if (rect.left < left + tileW && rect.right > left && rect.top < top + tileH && rect.bottom > top) {
      paths.push(entries[index].path);
    }
  }
  return paths;
}
