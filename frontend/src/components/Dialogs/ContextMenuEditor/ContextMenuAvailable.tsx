import { AppWindow, Check, Plus, Search, SeparatorHorizontal, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { useMemo, useState, type PointerEvent } from "react";
import type { ContextMenuEntry, ContextMenuMode } from "../../../../../types/app";
import { builtinEntry, commandsForMode, newContextId, type BuiltinCommand } from "../../../lib/context-menu";
import { cn } from "../../../lib/cn";
import type { MenuDragPayload } from "../../../lib/menu-editor-drag";

type ContextMenuAvailableProps = {
  mode: ContextMenuMode;
  entries: ContextMenuEntry[];
  onAdd: (entries: ContextMenuEntry[]) => void;
  /** Selects a row that is already in the menu. */
  onReveal: (id: string) => void;
  onDragStart: (event: PointerEvent<HTMLElement>, payload: MenuDragPayload, label: string) => void;
  consumeClick: () => boolean;
};

type CustomKind = {
  id: "separator" | "open" | "script";
  label: string;
  hint: string;
  icon: LucideIcon;
};

const CUSTOM_KINDS: CustomKind[] = [
  { id: "open", label: "Open in app", hint: "Open the item with a program you choose.", icon: AppWindow },
  { id: "script", label: "Script", hint: "Run a command line with {path}, {paths}, {folder}, {name}.", icon: SquareTerminal },
  { id: "separator", label: "Separator", hint: "A line between groups of commands.", icon: SeparatorHorizontal },
];

function customEntry(kind: CustomKind["id"]): ContextMenuEntry {
  if (kind === "separator") {
    return { id: newContextId("sep"), kind: "separator", builtin: "", label: "", target: "", enabled: true };
  }
  if (kind === "open") {
    return { id: newContextId("open"), kind: "open", builtin: "", label: "Open in", target: "", enabled: true };
  }
  return { id: newContextId("script"), kind: "script", builtin: "", label: "Script", target: "", enabled: true };
}

/** Left column: every command this mode can show, plus custom rows. */
export function ContextMenuAvailable({ mode, entries, onAdd, onReveal, onDragStart, consumeClick }: ContextMenuAvailableProps) {
  const [query, setQuery] = useState("");
  const commands = useMemo(() => commandsForMode(mode), [mode]);
  const present = useMemo(() => new Set(entries.filter((entry) => entry.kind === "builtin").map((entry) => entry.builtin)), [entries]);
  const needle = query.trim().toLowerCase();
  const shown = needle ? commands.filter((command) => `${command.label} ${command.group} ${command.shortcut ?? ""}`.toLowerCase().includes(needle)) : commands;
  const groups = useMemo(() => {
    const out: { name: string; commands: BuiltinCommand[] }[] = [];
    for (const command of shown) {
      const last = out[out.length - 1];
      if (last && last.name === command.group) {
        last.commands.push(command);
      } else {
        out.push({ name: command.group, commands: [command] });
      }
    }
    return out;
  }, [shown]);
  const missing = commands.filter((command) => !present.has(command.id));
  const customs = needle ? CUSTOM_KINDS.filter((kind) => `${kind.label} ${kind.hint}`.toLowerCase().includes(needle)) : CUSTOM_KINDS;

  return (
    <section id="context-menu-editor-available" aria-label="Available commands" className="flex min-h-0 flex-col border-r border-zinc-800 bg-zinc-950/30">
      <div id="context-menu-editor-available-header" className="flex items-center gap-2 px-4 pt-3 pb-2">
        <div id="context-menu-editor-available-heading" className="flex min-w-0 flex-1 flex-col">
          <h3 id="context-menu-editor-available-title" className="text-sm font-semibold text-zinc-100">
            Available
          </h3>
          <p id="context-menu-editor-available-count" className="text-[11px] text-zinc-500">
            {commands.length - missing.length} of {commands.length} commands in this menu
          </p>
        </div>
        {missing.length > 0 ? (
          <button
            id="context-menu-editor-available-add-all"
            type="button"
            onClick={() => onAdd(missing.map(builtinEntry))}
            className="rounded-md px-2 py-1 text-xs font-medium text-sky-400 hover:bg-sky-500/10"
          >
            Add all ({missing.length})
          </button>
        ) : null}
      </div>
      <div id="context-menu-editor-available-search-wrap" className="relative px-4 pb-2">
        <Search id="context-menu-editor-available-search-icon" className="pointer-events-none absolute top-1/2 left-6.5 size-3.5 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
        <input
          id="context-menu-editor-available-search"
          type="search"
          value={query}
          placeholder="Search commands"
          aria-label="Search commands"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.stopPropagation();
              event.nativeEvent.stopImmediatePropagation();
              setQuery("");
            }
          }}
          className="h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 pr-7 pl-7 text-sm text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-sky-500 [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            id="context-menu-editor-available-search-clear"
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery("")}
            className="absolute top-1/2 right-5.5 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-200"
          >
            <X id="context-menu-editor-available-search-clear-icon" className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div id="context-menu-editor-available-scroll" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.map((group) => (
          <div id={`context-menu-editor-available-group-${slug(group.name)}`} key={group.name} role="group" aria-label={group.name} className="mb-2">
            <div id={`context-menu-editor-available-group-${slug(group.name)}-title`} className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
              {group.name}
            </div>
            {group.commands.map((command) => {
              const added = present.has(command.id);
              const Icon = command.icon;
              return (
                <button
                  id={`context-menu-editor-available-${command.id}`}
                  key={command.id}
                  type="button"
                  title={added ? "Already in this menu. Click to find it." : "Click or drag to add"}
                  onPointerDown={(event) => {
                    if (!added) {
                      onDragStart(event, { kind: "new", make: () => builtinEntry(command) }, command.label);
                    }
                  }}
                  onClick={() => {
                    if (consumeClick()) {
                      return;
                    }
                    if (added) {
                      onReveal(`builtin:${command.id}`);
                    } else {
                      onAdd([builtinEntry(command)]);
                    }
                  }}
                  className={cn(
                    "group flex w-full touch-none items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm outline-none select-none focus-visible:bg-zinc-800",
                    added ? "text-zinc-500 hover:bg-zinc-800/40" : "cursor-grab text-zinc-200 hover:bg-zinc-800",
                  )}
                >
                  <span
                    id={`context-menu-editor-available-${command.id}-icon-wrap`}
                    className={cn("flex size-6 shrink-0 items-center justify-center rounded", added ? "bg-zinc-900 text-zinc-600" : command.danger ? "bg-red-500/10 text-red-400" : "bg-zinc-800 text-zinc-300")}
                  >
                    <Icon id={`context-menu-editor-available-${command.id}-icon`} className="size-3.5" aria-hidden="true" />
                  </span>
                  <span id={`context-menu-editor-available-${command.id}-label`} className="min-w-0 flex-1 truncate">
                    {command.label}
                  </span>
                  {command.shortcut ? (
                    <kbd id={`context-menu-editor-available-${command.id}-shortcut`} className="hidden shrink-0 font-sans text-[10px] text-zinc-500 group-hover:inline">
                      {command.shortcut}
                    </kbd>
                  ) : null}
                  {added ? (
                    <Check id={`context-menu-editor-available-${command.id}-added`} className="size-3.5 shrink-0 text-emerald-400" aria-label="In menu" />
                  ) : (
                    <Plus id={`context-menu-editor-available-${command.id}-add`} className="size-3.5 shrink-0 text-zinc-600 group-hover:text-sky-400" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        ))}
        {groups.length === 0 && customs.length === 0 ? (
          <p id="context-menu-editor-available-empty" className="px-2 py-6 text-center text-sm text-zinc-500">
            No commands match “{query.trim()}”.
          </p>
        ) : null}
        {customs.length > 0 ? (
          <div id="context-menu-editor-available-custom" role="group" aria-label="Custom" className="mt-1">
            <div id="context-menu-editor-available-custom-title" className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
              Custom
            </div>
            <div id="context-menu-editor-available-custom-list" className="flex flex-col gap-1.5 px-1">
              {customs.map((kind) => {
                const Icon = kind.icon;
                return (
                  <button
                    id={`context-menu-editor-add-${kind.id}`}
                    key={kind.id}
                    type="button"
                    title="Click or drag to add"
                    onPointerDown={(event) => onDragStart(event, { kind: "new", make: () => customEntry(kind.id) }, kind.label)}
                    onClick={() => {
                      if (!consumeClick()) {
                        onAdd([customEntry(kind.id)]);
                      }
                    }}
                    className="group flex w-full cursor-grab touch-none items-start gap-2.5 rounded-lg border border-dashed border-zinc-700 px-2.5 py-2 text-left outline-none select-none hover:border-sky-500/60 hover:bg-sky-500/5 focus-visible:border-sky-500"
                  >
                    <span id={`context-menu-editor-add-${kind.id}-icon-wrap`} className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded bg-violet-500/15 text-violet-300">
                      <Icon id={`context-menu-editor-add-${kind.id}-icon`} className="size-3.5" aria-hidden="true" />
                    </span>
                    <span id={`context-menu-editor-add-${kind.id}-text`} className="flex min-w-0 flex-1 flex-col">
                      <span id={`context-menu-editor-add-${kind.id}-label`} className="text-sm text-zinc-100">
                        {kind.label}
                      </span>
                      <span id={`context-menu-editor-add-${kind.id}-hint`} className="text-[11px] leading-4 text-zinc-500">
                        {kind.hint}
                      </span>
                    </span>
                    <Plus id={`context-menu-editor-add-${kind.id}-plus`} className="mt-1 size-3.5 shrink-0 text-zinc-600 group-hover:text-sky-400" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
