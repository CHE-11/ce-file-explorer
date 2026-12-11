import { Check, ChevronDown, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import type { ExplorerView } from "../../../../types/app";
import type { ColumnId, DetailsLayout, FsEntry } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { displayName, entrySize } from "../../lib/entries";
import { COLUMNS } from "../../lib/explorer-store";
import { formatBytes, formatDateTime } from "../../lib/format";
import { iconKey } from "../../lib/icons";
import { VIEW_CHOICES, viewChoice } from "../../lib/views";
import { Button } from "../Button";
import { Dialog } from "../Dialogs/Dialog";
import { AgeCell } from "./AgeCell";
import { FileIcon } from "./FileIcon";
import { useNow } from "./view-props";

type Draft = {
  layout: DetailsLayout;
  hidden: ColumnId[];
  widths: Partial<Record<ColumnId, number>>;
};

/** The view picker. It switches between the file views and opens the file view designer. */
export function ViewMenu({
  id,
  view,
  onView,
  onDesign,
}: {
  id: string;
  view: ExplorerView;
  onView: (view: ExplorerView) => void;
  onDesign: () => void;
}) {
  const current = viewChoice(view);
  const CurrentIcon = current.icon;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(`#${id}`)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [id, open]);

  return (
    <div id={id} className="relative">
      <button
        id={`${id}-button`}
        type="button"
        title={`View: ${current.label}`}
        aria-label={`View: ${current.label}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex h-7 items-center gap-0.5 rounded-md px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100",
          open && "bg-zinc-800 text-zinc-100",
        )}
      >
        <CurrentIcon id={`${id}-icon`} className="size-4" aria-hidden="true" />
        <ChevronDown id={`${id}-chevron`} className="size-3" aria-hidden="true" />
      </button>
      {open ? (
        <div id={`${id}-menu`} role="menu" className="absolute top-full right-0 z-40 mt-1 w-72 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl">
          {VIEW_CHOICES.map((choice) => {
            const Icon = choice.icon;
            const selected = choice.view === view;
            return (
              <button
                id={`${id}-${choice.view}`}
                key={choice.view}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setOpen(false);
                  onView(choice.view);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800"
              >
                <Icon id={`${id}-${choice.view}-icon`} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
                <span id={`${id}-${choice.view}-text`} className="flex min-w-0 flex-1 flex-col">
                  <span id={`${id}-${choice.view}-label`}>{choice.label}</span>
                  <span id={`${id}-${choice.view}-description`} className="truncate text-xs text-zinc-500">
                    {choice.description}
                  </span>
                </span>
                {selected ? <Check id={`${id}-${choice.view}-check`} className="size-3.5 text-sky-400" aria-hidden="true" /> : null}
              </button>
            );
          })}
          <div id={`${id}-sep`} role="separator" className="my-1 h-px bg-zinc-800" />
          <button
            id={`${id}-designer`}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDesign();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800"
          >
            <SlidersHorizontal id={`${id}-designer-icon`} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
            <span id={`${id}-designer-label`}>File view designer…</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function FileViewDesigner({
  open,
  entries,
  showExtensions,
  sizes,
  layout,
  hiddenColumns,
  widths,
  onClose,
  onApply,
}: {
  open: boolean;
  entries: FsEntry[];
  showExtensions: boolean;
  sizes: Record<string, number>;
  layout: DetailsLayout;
  hiddenColumns: ColumnId[];
  widths: Partial<Record<ColumnId, number>>;
  onClose: () => void;
  onApply: (draft: Draft) => void;
}) {
  if (!open) {
    return null;
  }
  return (
    <DesignerBody
      key={`${hiddenColumns.join(",")}:${layout.rowHeight}:${layout.iconSize}`}
      entries={entries}
      showExtensions={showExtensions}
      sizes={sizes}
      layout={layout}
      hiddenColumns={hiddenColumns}
      widths={widths}
      onClose={onClose}
      onApply={onApply}
    />
  );
}

function DesignerBody({
  entries,
  showExtensions,
  sizes,
  layout,
  hiddenColumns,
  widths,
  onClose,
  onApply,
}: {
  entries: FsEntry[];
  showExtensions: boolean;
  sizes: Record<string, number>;
  layout: DetailsLayout;
  hiddenColumns: ColumnId[];
  widths: Partial<Record<ColumnId, number>>;
  onClose: () => void;
  onApply: (draft: Draft) => void;
}) {
  const [draftLayout, setDraftLayout] = useState(layout);
  const [hidden, setHidden] = useState(hiddenColumns);
  const [draftWidths, setDraftWidths] = useState(() => {
    const next: Partial<Record<ColumnId, number>> = {};
    for (const column of COLUMNS) {
      next[column.id] = widths[column.id] ?? column.initial;
    }
    return next;
  });
  const preview = entries.slice(0, 8);
  const shown = COLUMNS.filter((column) => column.id === "name" || !hidden.includes(column.id));
  const rowHeight = draftLayout.fitText ? 24 : draftLayout.rowHeight;
  const now = useNow();
  const template = shown
    .map((column) => {
      const width = draftWidths[column.id] ?? column.initial;
      return column.id === "name" ? `minmax(${width}px, 1fr)` : `${width}px`;
    })
    .join(" ");
  const minWidth = shown.reduce((sum, column) => sum + (draftWidths[column.id] ?? column.initial), 0);

  const setAlign = (id: ColumnId, align: "left" | "right") => {
    setDraftLayout((current) => ({ ...current, align: { ...current.align, [id]: align } }));
  };

  return (
    <Dialog
      id="file-view-designer"
      title="File view designer"
      open
      onClose={onClose}
      panelClassName="max-h-[calc(100vh-3rem)] max-w-4xl"
      backdropClassName="items-start"
      bodyClassName="flex flex-auto flex-col gap-3"
    >
      <p id="file-view-designer-view" className="text-sm text-zinc-300">
        Edited view: <span id="file-view-designer-view-name" className="font-medium text-zinc-100">Default</span>
      </p>
      <div id="file-view-designer-preview" className="sticky top-0 z-10 min-w-0 shrink-0 overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950">
        {preview.length === 0 ? (
          <p id="file-view-designer-preview-empty" className="px-3 py-4 text-sm text-zinc-500">
            Open a folder to preview its files here.
          </p>
        ) : (
          <div id="file-view-designer-preview-table" style={{ minWidth }}>
            <div
              id="file-view-designer-preview-head"
              style={{ gridTemplateColumns: template }}
              className="sticky top-0 z-10 grid h-6 border-b border-zinc-800 bg-zinc-900 text-xs text-zinc-500"
            >
              {shown.map((column) => {
                const align = draftLayout.align[column.id] ?? column.align;
                return (
                  <span
                    id={`file-view-designer-preview-head-${column.id}`}
                    key={column.id}
                    className={cn("truncate px-2 leading-6", align === "right" ? "text-right" : "text-left")}
                  >
                    {column.label}
                  </span>
                );
              })}
            </div>
            {preview.map((entry, index) => (
              <div
                id={`file-view-designer-preview-${index}`}
                key={entry.path}
                style={{ gridTemplateColumns: template, height: rowHeight }}
                className="grid items-center border-b border-zinc-900 text-xs text-zinc-200"
              >
                {shown.map((column) => (
                  <PreviewCell
                    key={column.id}
                    id={`file-view-designer-preview-${index}-${column.id}`}
                    column={column}
                    entry={entry}
                    align={draftLayout.align[column.id] ?? column.align}
                    showExtensions={showExtensions}
                    sizes={sizes}
                    showIcon={draftLayout.showIcon}
                    iconSize={draftLayout.iconSize}
                    now={now}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div id="file-view-designer-height" className="flex flex-wrap items-center gap-3 text-sm text-zinc-200">
        <span id="file-view-designer-height-label">Item height</span>
        <label id="file-view-designer-fit" className="flex items-center gap-1.5">
          <input
            id="file-view-designer-fit-input"
            type="checkbox"
            checked={draftLayout.fitText}
            onChange={(event) => setDraftLayout((current) => ({ ...current, fitText: event.target.checked }))}
            className="size-3.5 accent-sky-500"
          />
          Fit text
        </label>
        <label id="file-view-designer-custom-height" className="flex items-center gap-1.5 text-zinc-400">
          Custom height
          <input
            id="file-view-designer-custom-height-input"
            type="number"
            min={16}
            max={72}
            disabled={draftLayout.fitText}
            value={draftLayout.rowHeight}
            onChange={(event) => setDraftLayout((current) => ({ ...current, rowHeight: Number(event.target.value) }))}
            className="h-7 w-16 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500 disabled:opacity-40"
          />
        </label>
      </div>

      <div id="file-view-designer-icon" className="flex flex-wrap items-center gap-3 text-sm text-zinc-200">
        <span id="file-view-designer-icon-label">Icon</span>
        <label id="file-view-designer-icon-on" className="flex items-center gap-1.5">
          <input
            id="file-view-designer-icon-on-input"
            type="checkbox"
            checked={draftLayout.showIcon}
            onChange={(event) => setDraftLayout((current) => ({ ...current, showIcon: event.target.checked }))}
            className="size-3.5 accent-sky-500"
          />
          On
        </label>
        <label id="file-view-designer-icon-size" className="flex items-center gap-1.5 text-zinc-400">
          Size
          <input
            id="file-view-designer-icon-size-input"
            type="number"
            min={12}
            max={48}
            value={draftLayout.iconSize}
            onChange={(event) => setDraftLayout((current) => ({ ...current, iconSize: Number(event.target.value) }))}
            className="h-7 w-16 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
          />
        </label>
      </div>

      <div id="file-view-designer-columns" className="min-h-0 overflow-auto rounded-md border border-zinc-800">
        <div id="file-view-designer-columns-head" className="grid grid-cols-[minmax(0,1fr)_3rem_6rem_7rem] gap-2 border-b border-zinc-800 px-2 py-1.5 text-xs text-zinc-500">
          <span id="file-view-designer-columns-head-element">Element</span>
          <span id="file-view-designer-columns-head-on">On</span>
          <span id="file-view-designer-columns-head-width">Min. width</span>
          <span id="file-view-designer-columns-head-align">Text align</span>
        </div>
        {COLUMNS.map((column) => {
          const on = column.id === "name" || !hidden.includes(column.id);
          return (
            <div id={`file-view-designer-column-${column.id}`} key={column.id} className="grid grid-cols-[minmax(0,1fr)_3rem_6rem_7rem] items-center gap-2 border-b border-zinc-900 px-2 py-1 text-sm text-zinc-200">
              <span id={`file-view-designer-column-${column.id}-name`}>{column.label}</span>
              <input
                id={`file-view-designer-column-${column.id}-on`}
                type="checkbox"
                checked={on}
                disabled={column.id === "name"}
                aria-label={`Show ${column.label}`}
                onChange={(event) => {
                  setHidden((current) => (event.target.checked ? current.filter((id) => id !== column.id) : [...current, column.id]));
                }}
                className="size-3.5 accent-sky-500 disabled:opacity-40"
              />
              <input
                id={`file-view-designer-column-${column.id}-width`}
                type="number"
                min={column.min}
                value={draftWidths[column.id] ?? column.initial}
                onChange={(event) => setDraftWidths((current) => ({ ...current, [column.id]: Number(event.target.value) }))}
                className="h-7 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
              />
              <select
                id={`file-view-designer-column-${column.id}-align`}
                value={draftLayout.align[column.id] ?? column.align}
                onChange={(event) => setAlign(column.id, event.target.value === "right" ? "right" : "left")}
                className="h-7 rounded-md border border-zinc-700 bg-zinc-950 px-1 text-sm text-zinc-100"
              >
                <option id={`file-view-designer-column-${column.id}-align-left`} value="left">
                  Left
                </option>
                <option id={`file-view-designer-column-${column.id}-align-right`} value="right">
                  Right
                </option>
              </select>
            </div>
          );
        })}
      </div>

      <div id="file-view-designer-actions" className="flex items-center justify-end gap-2">
        <Button id="file-view-designer-cancel" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          id="file-view-designer-apply"
          variant="primary"
          onClick={() => onApply({ layout: draftLayout, hidden, widths: draftWidths })}
        >
          Apply
        </Button>
      </div>
    </Dialog>
  );
}

type PreviewColumn = (typeof COLUMNS)[number];

/** One cell in the designer example, matching the details list for that column. */
function PreviewCell({
  id,
  column,
  entry,
  align,
  showExtensions,
  sizes,
  showIcon,
  iconSize,
  now,
}: {
  id: string;
  column: PreviewColumn;
  entry: FsEntry;
  align: "left" | "right";
  showExtensions: boolean;
  sizes: Record<string, number>;
  showIcon: boolean;
  iconSize: number;
  now: number;
}) {
  const alignClass = align === "right" ? "justify-end text-right" : "justify-start text-left";
  switch (column.id) {
    case "name":
      return (
        <div id={id} className={cn("flex h-full min-w-0 items-center gap-1.5 px-2", alignClass)}>
          {showIcon ? <FileIcon id={`${id}-icon`} iconKey={iconKey(entry)} extension={entry.extension} isDir={entry.isDir} style={{ width: iconSize, height: iconSize }} /> : null}
          <span id={`${id}-text`} className="min-w-0 truncate" title={entry.name}>
            {displayName(entry, showExtensions)}
          </span>
        </div>
      );
    case "extension":
      return (
        <span id={id} className={cn("truncate px-2 text-zinc-400", alignClass)}>
          {entry.isDir ? "" : entry.extension}
        </span>
      );
    case "size": {
      const size = entrySize(entry, sizes);
      return (
        <span id={id} className={cn("truncate px-2 tabular-nums text-zinc-300", alignClass)}>
          {size >= 0 ? formatBytes(size) : ""}
        </span>
      );
    }
    case "age":
      return (
        <span id={id} className={cn("flex min-w-0 px-2", alignClass)}>
          <AgeCell id={`${id}-value`} modified={entry.modified} now={now} />
        </span>
      );
    case "modified":
      return (
        <span id={id} className={cn("truncate px-2 tabular-nums text-zinc-400", alignClass)}>
          {formatDateTime(entry.modified)}
        </span>
      );
    case "created":
      return (
        <span id={id} className={cn("truncate px-2 tabular-nums text-zinc-400", alignClass)}>
          {formatDateTime(entry.created)}
        </span>
      );
    default:
      return (
        <span id={id} className={cn("truncate px-2 font-mono text-zinc-500", alignClass)} title={entry.attributeText}>
          {entry.attributeText}
        </span>
      );
  }
}
