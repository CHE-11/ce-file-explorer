import { ProgramIcon, ProgramPicker } from "./ProgramPicker";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, MousePointerClick, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import type { ContextMenuEntry } from "../../../../../types/app";
import { builtinCommand, entryIcon, entryIncomplete, expandScript, kindLabel, rowTitle } from "../../../lib/context-menu";
import { cn } from "../../../lib/cn";
import type { MenuDragPayload, MenuDragState } from "../../../lib/menu-editor-drag";

type ContextMenuSelectedProps = {
  entries: ContextMenuEntry[];
  clipboardActions: ReactNode;
  selectedId: string;
  listRef: RefObject<HTMLDivElement | null>;
  drag: MenuDragState | null;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<ContextMenuEntry>) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, delta: number) => void;
  onDragStart: (event: PointerEvent<HTMLElement>, payload: MenuDragPayload, label: string) => void;
  consumeClick: () => boolean;
};

const PLACEHOLDERS = [
  { token: "{path}", hint: "The item" },
  { token: "{paths}", hint: "Every selected item" },
  { token: "{folder}", hint: "The open folder" },
  { token: "{name}", hint: "The item name" },
];

/** Right column: the menu in order. Rows reorder by dragging the handle or with Alt+Up and Alt+Down. */
export function ContextMenuSelected({ entries, clipboardActions, selectedId, listRef, drag, onSelect, onChange, onRemove, onMove, onDragStart, consumeClick }: ContextMenuSelectedProps) {
  const visible = entries.filter((entry) => entry.enabled && entry.kind !== "separator").length;
  const hidden = entries.filter((entry) => !entry.enabled).length;
  const dropIndex = drag?.index ?? null;
  const draggingId = drag?.payload.kind === "row" ? drag.payload.id : null;

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    listRef.current?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId, listRef]);

  const focusEntry = (id: string) => {
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: false }));
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, entry: ContextMenuEntry, index: number) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && event.altKey) {
      event.preventDefault();
      onMove(entry.id, event.key === "ArrowUp" ? -1 : 1);
      focusEntry(entry.id);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next =
        event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1 : Math.max(0, Math.min(entries.length - 1, index + (event.key === "ArrowUp" ? -1 : 1)));
      const target = entries[next];
      if (target) {
        onSelect(target.id);
        focusEntry(target.id);
      }
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const neighbor = entries[index + 1] ?? entries[index - 1];
      onRemove(entry.id);
      if (neighbor) {
        onSelect(neighbor.id);
        focusEntry(neighbor.id);
      }
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      onChange(entry.id, { enabled: !entry.enabled });
    }
  };

  return (
    <section id="context-menu-editor-selected" aria-label="In this menu" className="flex min-h-0 flex-col">
      <div id="context-menu-editor-selected-header" className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <div id="context-menu-editor-selected-heading" className="flex min-w-0 flex-1 flex-col">
          <h3 id="context-menu-editor-selected-title" className="text-sm font-semibold text-zinc-100">
            In this menu
          </h3>
          <p id="context-menu-editor-selected-count" className="text-[11px] text-zinc-500">
            {visible} shown{hidden > 0 ? ` · ${hidden} hidden` : ""} · drag the handle or use Alt+↑/↓ to reorder
          </p>
        </div>
        {clipboardActions}
      </div>
      <div
        id="context-menu-editor-list"
        ref={listRef}
        role="list"
        aria-label="Menu items"
        className={cn(
          "relative mx-4 mb-3 min-h-0 flex-1 overflow-y-auto rounded-lg border bg-zinc-950/50 p-1 transition-colors",
          drag && dropIndex !== null ? "border-sky-500/60 bg-sky-500/5" : drag ? "border-dashed border-zinc-600" : "border-zinc-800",
        )}
      >
        {entries.map((entry, index) => {
          const active = entry.id === selectedId;
          const title = rowTitle(entry);
          const Icon = entryIcon(entry);
          const command = entry.kind === "builtin" ? builtinCommand(entry.builtin) : undefined;
          const incomplete = entryIncomplete(entry);
          const custom = entry.kind === "open" || entry.kind === "script";
          return (
            <div
              id={`context-menu-editor-row-${index}`}
              key={entry.id}
              data-menu-row=""
              data-entry-id={entry.id}
              role="listitem"
              tabIndex={active || (!selectedId && index === 0) ? 0 : -1}
              aria-current={active ? "true" : undefined}
              aria-label={`${title}, ${kindLabel(entry.kind)}${entry.enabled ? "" : ", hidden"}`}
              onKeyDown={(event) => onRowKeyDown(event, entry, index)}
              onClick={() => {
                if (!consumeClick()) {
                  onSelect(entry.id);
                }
              }}
              className={cn(
                "group relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60",
                active ? "bg-zinc-800/90 ring-1 ring-sky-500/40" : "hover:bg-zinc-800/50",
                draggingId === entry.id && "opacity-40",
              )}
            >
              {dropIndex === index ? <DropLine id={`context-menu-editor-row-${index}-drop`} /> : null}
              {entry.kind === "separator" ? (
                <div id={`context-menu-editor-row-${index}-line`} className={cn("flex items-center gap-2 px-1 py-1", !entry.enabled && "opacity-40")}>
                  <Grip index={index} entry={entry} title={title} onDragStart={onDragStart} />
                  <span id={`context-menu-editor-row-${index}-rule-left`} className="h-px flex-1 bg-zinc-700" />
                  <span id={`context-menu-editor-row-${index}-label`} className="text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
                    Separator
                  </span>
                  <span id={`context-menu-editor-row-${index}-rule-right`} className="h-px flex-1 bg-zinc-700" />
                  <RowActions index={index} entry={entry} count={entries.length} title={title} onChange={onChange} onRemove={onRemove} onMove={onMove} active={active} />
                </div>
              ) : (
                <div id={`context-menu-editor-row-${index}-main`} className="flex items-center gap-2 px-1 py-1.5">
                  <Grip index={index} entry={entry} title={title} onDragStart={onDragStart} />
                  <span
                    id={`context-menu-editor-row-${index}-icon-wrap`}
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-md",
                      !entry.enabled ? "bg-zinc-900 text-zinc-600" : custom ? "bg-violet-500/15 text-violet-300" : command?.danger ? "bg-red-500/10 text-red-400" : "bg-zinc-800 text-zinc-300",
                    )}
                  >
                    <>{entry.kind === "open" && entry.target ? <ProgramIcon id={`context-menu-editor-row-${index}-icon`} path={entry.target} className="size-4" /> : <Icon id={`context-menu-editor-row-${index}-icon`} className="size-4" aria-hidden="true" />}</>
                  </span>
                  <span id={`context-menu-editor-row-${index}-text`} className={cn("flex min-w-0 flex-1 flex-col leading-tight", !entry.enabled && "opacity-50")}>
                    <span id={`context-menu-editor-row-${index}-title-line`} className="flex min-w-0 items-center gap-2">
                      <span id={`context-menu-editor-row-${index}-label`} className={cn("truncate text-sm", entry.enabled ? "text-zinc-100" : "text-zinc-400 line-through decoration-zinc-600")}>
                        {title}
                      </span>
                      <span
                        id={`context-menu-editor-row-${index}-kind`}
                        className={cn(
                          "shrink-0 rounded px-1.5 py-px text-[10px] font-medium",
                          custom ? "bg-violet-500/15 text-violet-300" : "bg-zinc-800 text-zinc-500 group-hover:bg-zinc-700/60",
                        )}
                      >
                        {kindLabel(entry.kind)}
                      </span>
                      {incomplete ? (
                        <span id={`context-menu-editor-row-${index}-warning`} title={entry.kind === "open" ? "Choose a program" : "Enter a command"} className="flex shrink-0 items-center gap-1 text-[10px] text-amber-300">
                          <TriangleAlert id={`context-menu-editor-row-${index}-warning-icon`} className="size-3" aria-hidden="true" />
                          {entry.kind === "open" ? "No program" : "No command"}
                        </span>
                      ) : null}
                    </span>
                    {custom && entry.target.trim() ? (
                      <span id={`context-menu-editor-row-${index}-target`} className="truncate font-mono text-[11px] text-zinc-500">
                        {entry.target}
                      </span>
                    ) : null}
                  </span>
                  {command?.shortcut ? (
                    <kbd id={`context-menu-editor-row-${index}-shortcut`} className="hidden shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1 font-sans text-[10px] text-zinc-400 sm:inline">
                      {command.shortcut}
                    </kbd>
                  ) : null}
                  <RowActions index={index} entry={entry} count={entries.length} title={title} onChange={onChange} onRemove={onRemove} onMove={onMove} active={active} />
                </div>
              )}
              {active && entry.kind !== "separator" ? <EntryFields index={index} entry={entry} onChange={(patch) => onChange(entry.id, patch)} /> : null}
              {active && entry.kind === "builtin" ? (
                <p id={`context-menu-editor-row-${index}-note`} className="px-11 pb-2 text-xs leading-5 text-zinc-500">
                  Clear the label to restore “{command?.label ?? entry.builtin}”. This command appears only when applicable.
                </p>
              ) : null}
            </div>
          );
        })}
        {dropIndex !== null && dropIndex >= entries.length ? (
          <div id="context-menu-editor-list-end-drop" className="relative h-3">
            <DropLine id="context-menu-editor-list-end-drop-line" />
          </div>
        ) : null}
        {entries.length === 0 ? (
          <div id="context-menu-editor-list-empty" className="flex h-full min-h-40 flex-col items-center justify-center gap-2 px-6 text-center">
            <MousePointerClick id="context-menu-editor-list-empty-icon" className="size-8 text-zinc-600" aria-hidden="true" />
            <p id="context-menu-editor-list-empty-title" className="text-sm font-medium text-zinc-300">
              This menu is empty
            </p>
            <p id="context-menu-editor-list-empty-hint" className="text-xs leading-5 text-zinc-500">
              Click or drag commands from Available to add them. Saved empty, right-clicking here shows nothing.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function DropLine({ id }: { id: string }) {
  return (
    <div id={id} className="pointer-events-none absolute inset-x-1 -top-px z-10 flex h-0.5 items-center rounded-full bg-sky-500">
      <span id={`${id}-dot`} className="-ml-1 size-2 rounded-full bg-sky-500" />
    </div>
  );
}

function Grip({
  index,
  entry,
  title,
  onDragStart,
}: {
  index: number;
  entry: ContextMenuEntry;
  title: string;
  onDragStart: (event: PointerEvent<HTMLElement>, payload: MenuDragPayload, label: string) => void;
}) {
  return (
    <span
      id={`context-menu-editor-row-${index}-grip`}
      title="Drag to reorder"
      aria-hidden="true"
      onPointerDown={(event) => {
        event.stopPropagation();
        onDragStart(event, { kind: "row", id: entry.id }, title);
      }}
      className="flex h-6 w-4 shrink-0 cursor-grab touch-none items-center justify-center rounded text-zinc-600 hover:bg-zinc-700/60 hover:text-zinc-300 active:cursor-grabbing"
    >
      <GripVertical id={`context-menu-editor-row-${index}-grip-icon`} className="size-3.5" />
    </span>
  );
}

function RowActions({
  index,
  entry,
  count,
  title,
  active,
  onChange,
  onRemove,
  onMove,
}: {
  index: number;
  entry: ContextMenuEntry;
  count: number;
  title: string;
  active: boolean;
  onChange: (id: string, patch: Partial<ContextMenuEntry>) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, delta: number) => void;
}) {
  const base = "rounded p-1 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-30";
  return (
    <span id={`context-menu-editor-row-${index}-actions`} className="flex shrink-0 items-center gap-0.5" onClick={(event) => event.stopPropagation()}>
      <span id={`context-menu-editor-row-${index}-order`} className={cn("flex items-center gap-0.5", active ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}>
        <button id={`context-menu-editor-row-${index}-up`} type="button" title="Move up (Alt+↑)" aria-label={`Move ${title} up`} disabled={index === 0} onClick={() => onMove(entry.id, -1)} className={base}>
          <ArrowUp id={`context-menu-editor-row-${index}-up-icon`} className="size-3.5" aria-hidden="true" />
        </button>
        <button
          id={`context-menu-editor-row-${index}-down`}
          type="button"
          title="Move down (Alt+↓)"
          aria-label={`Move ${title} down`}
          disabled={index === count - 1}
          onClick={() => onMove(entry.id, 1)}
          className={base}
        >
          <ArrowDown id={`context-menu-editor-row-${index}-down-icon`} className="size-3.5" aria-hidden="true" />
        </button>
      </span>
      <button
        id={`context-menu-editor-row-${index}-enabled`}
        type="button"
        role="switch"
        aria-checked={entry.enabled}
        title={entry.enabled ? "Hide (Space)" : "Show (Space)"}
        aria-label={`Show ${title}`}
        onClick={() => onChange(entry.id, { enabled: !entry.enabled })}
        className={cn(base, !entry.enabled && "text-amber-300")}
      >
        {entry.enabled ? (
          <Eye id={`context-menu-editor-row-${index}-enabled-icon`} className="size-3.5" aria-hidden="true" />
        ) : (
          <EyeOff id={`context-menu-editor-row-${index}-disabled-icon`} className="size-3.5" aria-hidden="true" />
        )}
      </button>
      <button
        id={`context-menu-editor-row-${index}-remove`}
        type="button"
        title="Remove (Del)"
        aria-label={`Remove ${title}`}
        onClick={() => onRemove(entry.id)}
        className={cn(base, "hover:bg-red-500/15 hover:text-red-300")}
      >
        <Trash2 id={`context-menu-editor-row-${index}-remove-icon`} className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

type FieldProps = { index: number; entry: ContextMenuEntry; onChange: (patch: Partial<ContextMenuEntry>) => void };

function EntryFields({ index, entry, onChange }: FieldProps) {
  const prefix = `context-menu-editor-row-${index}`;
  const builtin = entry.kind === "builtin";
  return (
    <div id={`${prefix}-fields`} className="flex flex-col gap-2 px-11 pt-1 pb-3" onClick={(event) => event.stopPropagation()}>
      <div id={`${prefix}-fields-grid`} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2">
        <label id={`${prefix}-name-label`} htmlFor={`${prefix}-name`} className="pt-1.5 text-xs font-medium text-zinc-400">
          Label
        </label>
        <input
          id={`${prefix}-name`}
          value={entry.label}
          placeholder={builtin ? builtinCommand(entry.builtin)?.label : entry.kind === "open" ? "Open in VS Code" : "Script"}
          onChange={(event) => onChange({ label: event.target.value })}
          className="h-8 min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-sky-500"
        />
        {!builtin && <CustomFields index={index} entry={entry} onChange={onChange} />}
      </div>
    </div>
  );
}

function CustomFields({ index, entry, onChange }: FieldProps) {
  const openIn = entry.kind === "open";
  const target = useRef<HTMLTextAreaElement>(null);
  const prefix = `context-menu-editor-row-${index}`;
  const sample = expandScript(entry.target, ["C:\\Users\\You\\Documents\\report.txt"], "C:\\Users\\You\\Documents");

  const insert = (token: string) => {
    const element = target.current;
    const value = entry.target;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const spaced = (start > 0 && !/\s$/.test(value.slice(0, start)) ? " " : "") + token;
    onChange({ target: value.slice(0, start) + spaced + value.slice(end) });
    requestAnimationFrame(() => {
      element?.focus();
      const at = start + spaced.length;
      element?.setSelectionRange(at, at);
    });
  };

  return (
    <>
        <label id={`${prefix}-target-label`} htmlFor={`${prefix}-target`} className="pt-1.5 text-xs font-medium text-zinc-400">
          {openIn ? "Program" : "Command"}
        </label>
        <div id={`${prefix}-target-wrap`} className="flex min-w-0 flex-col gap-1.5">
          <div id={`${prefix}-target-row`} className="flex min-w-0 items-start gap-2">
            {openIn ? (
              <ProgramPicker id={`${prefix}-target`} value={entry.target} onChange={(program) => onChange({
                target: program.path,
                label: entry.label.trim() && entry.label !== "Open in" ? entry.label : `Open in ${program.name}`,
              })} />
            ) : (
              <textarea
                id={`${prefix}-target`}
                ref={target}
                value={entry.target}
                rows={3}
                spellCheck={false}
                placeholder="notepad {path}"
                onChange={(event) => onChange({ target: event.target.value })}
                className={cn(
                  "min-w-0 flex-1 resize-y rounded-md border bg-zinc-950 px-2 py-1.5 font-mono text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-sky-500",
                  entry.target.trim() ? "border-zinc-700" : "border-amber-300/50",
                )}
              />
            )}
          </div>
          {openIn ? (
            <p id={`${prefix}-open-hint`} className="text-[11px] leading-4 text-zinc-500">
              Arguments come before the selected paths. Use double quotes around values with spaces.
            </p>
          ) : (
            <>
              <div id={`${prefix}-placeholders`} className="flex flex-wrap gap-1">
                {PLACEHOLDERS.map((each) => (
                  <button
                    id={`${prefix}-placeholder-${each.token.slice(1, -1)}`}
                    key={each.token}
                    type="button"
                    title={`Insert ${each.token}: ${each.hint}`}
                    onClick={() => insert(each.token)}
                    className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 hover:border-sky-500/60 hover:bg-sky-500/10"
                  >
                    {each.token}
                  </button>
                ))}
              </div>
              {entry.target.trim() ? (
                <p id={`${prefix}-sample`} className="truncate font-mono text-[11px] text-zinc-500" title={sample}>
                  <span id={`${prefix}-sample-label`} className="font-sans text-zinc-600">
                    Runs:{" "}
                  </span>
                  {sample}
                </p>
              ) : null}
            </>
          )}
        </div>
        {openIn ? (
          <>
            <label id={`${prefix}-arguments-label`} htmlFor={`${prefix}-arguments`} className="pt-1.5 text-xs font-medium text-zinc-400">
              Arguments
            </label>
            <input
              id={`${prefix}-arguments`}
              value={entry.arguments ?? ""}
              placeholder="--safe-mode"
              spellCheck={false}
              aria-describedby={`${prefix}-open-hint`}
              onChange={(event) => onChange({ arguments: event.target.value })}
              className="h-8 min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-2 font-mono text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-sky-500"
            />
          </>
        ) : null}
    </>
  );
}
