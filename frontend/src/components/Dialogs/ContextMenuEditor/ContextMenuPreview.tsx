import { menuAppearanceStyle, menuIconClass, menuRowClass } from "../../../lib/context-menu-appearance";
import type { ContextMenuAppearance, ContextMenuEntry, ContextMenuMode } from "../../../../../types/app";
import { builtinCommand, entryIcon, entryIncomplete, modeInfo, rowTitle } from "../../../lib/context-menu";
import { useIcon } from "../../../lib/icons";
import { cn } from "../../../lib/cn";

type PreviewRow = { kind: "separator"; id: string } | { kind: "item"; id: string; entry: ContextMenuEntry };

/** Drops hidden and unfinished rows and collapses separators, the way the real menu does. */
function previewRows(entries: ContextMenuEntry[]) {
  const rows: PreviewRow[] = [];
  for (const entry of entries) {
    if (!entry.enabled || entryIncomplete(entry)) {
      continue;
    }
    if (entry.kind === "separator") {
      if (rows.length > 0 && rows[rows.length - 1].kind !== "separator") {
        rows.push({ kind: "separator", id: entry.id });
      }
      continue;
    }
    rows.push({ kind: "item", id: entry.id, entry });
  }
  while (rows.length > 0 && rows[rows.length - 1].kind === "separator") {
    rows.pop();
  }
  return rows;
}

/** A copy of the right-click menu for the current mode, updated as you edit. */
export function ContextMenuPreview({ appearance, mode, entries, selectedId, onSelect }: { appearance: ContextMenuAppearance; mode: ContextMenuMode; entries: ContextMenuEntry[]; selectedId: string; onSelect: (id: string) => void }) {
  const rows = previewRows(entries);
  const info = modeInfo(mode);
  const skipped = entries.filter((entry) => entry.enabled && entryIncomplete(entry)).length;
  const ModeIcon = info.icon;

  return (
    <aside id="context-menu-editor-preview" aria-label="Preview" className="flex min-h-0 flex-col border-l border-zinc-800 bg-zinc-950/40">
      <div id="context-menu-editor-preview-header" className="px-4 pt-1 pb-1">
        <h3 id="context-menu-editor-preview-title" className="text-sm font-semibold text-zinc-100">
          Preview
        </h3>
        <p id="context-menu-editor-preview-mode" className="flex items-center gap-1 text-[11px] text-zinc-500">
          <ModeIcon id="context-menu-editor-preview-mode-icon" className="size-3" aria-hidden="true" />
          {info.description}
        </p>
      </div>
      <div
        id="context-menu-editor-preview-stage"
        className="relative min-h-0 flex-1 overflow-y-auto bg-[radial-gradient(circle_at_1px_1px,var(--color-zinc-800)_1px,transparent_0)] [background-size:14px_14px] px-4 pt-2 pb-4"
      >
        {rows.length === 0 ? (
          <div id="context-menu-editor-preview-empty" className="mt-6 rounded-md border border-dashed border-zinc-700 px-3 py-6 text-center text-[0.857em] text-zinc-500">
            Nothing to show
          </div>
        ) : (
          <div id="context-menu-editor-preview-menu" role="presentation" style={menuAppearanceStyle(appearance)} className="w-full border border-zinc-700 bg-zinc-900 py-1 shadow-2xl shadow-black/50 select-none">
            {rows.map((row) => {
              if (row.kind === "separator") {
                return <div id={`context-menu-editor-preview-${row.id}`} key={row.id} className="my-(--menu-separator) h-px bg-zinc-800" />;
              }
              const entry = row.entry;
              const command = entry.kind === "builtin" ? builtinCommand(entry.builtin) : undefined;
              const active = entry.id === selectedId;
              return (
                <button
                  id={`context-menu-editor-preview-${row.id}`}
                  key={row.id}
                  type="button"
                  tabIndex={-1}
                  onClick={() => onSelect(entry.id)}
                  className={cn(
                    menuRowClass,
                    active ? "bg-sky-500/15" : "hover:bg-zinc-800",
                    command?.danger ? "text-red-300" : "text-zinc-200",
                  )}
                >
                  <span id={`context-menu-editor-preview-${row.id}-icon-wrap`} className={menuIconClass}>
                    <PreviewIcon id={`context-menu-editor-preview-${row.id}-icon`} entry={entry} />
                  </span>
                  <span id={`context-menu-editor-preview-${row.id}-label`} className="flex-1 truncate">
                    {rowTitle(entry)}
                  </span>
                  {command?.shortcut ? (
                    <span id={`context-menu-editor-preview-${row.id}-shortcut`} className="pl-4 text-[0.857em] text-zinc-500">
                      {command.shortcut}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div id="context-menu-editor-preview-footer" className="flex flex-col gap-1 border-t border-zinc-800 px-4 py-2 text-[11px] leading-4 text-zinc-500">
        <p id="context-menu-editor-preview-note">Some commands appear only when they apply, such as Move to other pane when two panes are open.</p>
        {skipped > 0 ? (
          <p id="context-menu-editor-preview-skipped" className="text-amber-300">
            {skipped} custom {skipped === 1 ? "row needs" : "rows need"} a program or command before {skipped === 1 ? "it shows" : "they show"}.
          </p>
        ) : null}
      </div>
    </aside>
  );
}

function PreviewIcon({ id, entry }: { id: string; entry: ContextMenuEntry }) {
  const program = entry.kind === "open" ? entry.target.trim() : "";
  const shell = useIcon(program || null);
  if (shell) {
    return <img id={id} src={shell} alt="" className="size-(--menu-icon) object-contain" />;
  }
  const command = entry.kind === "builtin" ? builtinCommand(entry.builtin) : undefined;
  if (command?.toggle) {
    return null;
  }
  const Icon = entryIcon(entry);
  return <Icon id={id} className="size-(--menu-icon)" aria-hidden="true" />;
}
