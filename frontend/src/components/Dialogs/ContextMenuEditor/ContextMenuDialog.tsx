import { ClipboardPaste, Copy, PanelRightClose, PanelRightOpen, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appearanceFields, defaultAppearance } from "../../../lib/context-menu-appearance";
import { AppearancePanel } from "./AppearancePanel";
import type { ContextMenuAppearance, ContextMenuEntry, ContextMenuMode, ContextMenus } from "../../../../../types/app";
import {
  CONTEXT_MENU_MODE_IDS,
  CONTEXT_MENU_MODES,
  builtinCommand,
  defaultContextMenu,
  effectiveContextMenu,
  entryIcon,
  isDefaultContextMenu,
  modeInfo,
  newContextId,
  rowTitle,
  sameContextMenu,
  savedContextMenu,
  trimSeparators,
} from "../../../lib/context-menu";
import { cn } from "../../../lib/cn";
import { useExplorer } from "../../../lib/explorer-store";
import { useMenuDrag, type MenuDragPayload } from "../../../lib/menu-editor-drag";
import { Button } from "../../Button";
import { ProgramIcon } from "./ProgramPicker";
import { ContextMenuAvailable } from "./ContextMenuAvailable";
import { ContextMenuModeTabs, type EditorTab } from "./ContextMenuModeTabs";
import { ContextMenuPreview } from "./ContextMenuPreview";
import { ContextMenuSelected } from "./ContextMenuSelected";
import { Dialog } from "../Dialog";

/** Edits the right-click menus: one per kind of target, with built-in commands, Open in apps, and scripts. */
export function ContextMenuDialog() {
  const { state, dispatch } = useExplorer();
  const menus = state.settings.contextMenus;
  const close = () => dispatch({ type: "contextMenuEditor", open: false });
  if (!state.contextMenuEditor) {
    return null;
  }
  return (
    <ContextMenuEditor
      key={CONTEXT_MENU_MODE_IDS.map((mode) => menus[mode].map((entry) => entry.id).join("|")).join("/")}
      saved={menus}
      savedAppearance={state.settings.contextMenuAppearance}
      onClose={close}
      onSave={(contextMenus, contextMenuAppearance) => {
        dispatch({ type: "settings", settings: { ...state.settings, contextMenus, contextMenuAppearance } });
        close();
      }}
    />
  );
}

function draftsFrom(saved: ContextMenus): ContextMenus {
  const out = {} as ContextMenus;
  for (const mode of CONTEXT_MENU_MODE_IDS) {
    out[mode] = effectiveContextMenu(saved, mode);
  }
  return out;
}

type EditorProps = {
  saved: ContextMenus;
  savedAppearance: ContextMenuAppearance;
  onClose: () => void;
  onSave: (menus: ContextMenus, appearance: ContextMenuAppearance) => void;
};

function ContextMenuEditor({ saved, savedAppearance = defaultAppearance, onClose, onSave }: EditorProps) {
  const [appearance, setAppearance] = useState(savedAppearance);
  const [editingAppearance, setEditingAppearance] = useState(false);
  const appearanceDefault = appearanceFields.every(([key]) => appearance[key] === defaultAppearance[key]);
  const initial = useMemo(() => draftsFrom(saved), [saved]);
  const [drafts, setDrafts] = useState<ContextMenus>(initial);
  const [mode, setMode] = useState<ContextMenuMode>("file");
  const [selectedId, setSelectedId] = useState("");
  const [copied, setCopied] = useState<ContextMenuEntry | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = drafts[mode];
  const selected = rows.find((entry) => entry.id === selectedId);
  const existing = copied?.kind === "builtin"
    ? rows.find((entry) => entry.kind === "builtin" && entry.builtin === copied.builtin)
    : undefined;
  const unsupported = copied?.kind === "builtin" && !builtinCommand(copied.builtin)?.modes.includes(mode);
  const sameLabel = existing && copied && rowTitle(existing) === rowTitle(copied);
  const canPaste = !!copied && !unsupported && !sameLabel;

  const tab = editingAppearance ? "appearance" : mode;
  const changed = new Set<EditorTab>(CONTEXT_MENU_MODE_IDS.filter((each) => !sameContextMenu(drafts[each], initial[each])));
  if (appearanceFields.some(([key]) => appearance[key] !== savedAppearance[key])) changed.add("appearance");
  const allDefault = CONTEXT_MENU_MODE_IDS.every((each) => isDefaultContextMenu(each, drafts[each]));
  const modeDefault = isDefaultContextMenu(mode, rows);

  const setRows = useCallback(
    (update: (rows: ContextMenuEntry[]) => ContextMenuEntry[]) => {
      setDrafts((current) => ({ ...current, [mode]: update(current[mode]) }));
    },
    [mode],
  );

  const insertAt = useCallback(
    (added: ContextMenuEntry[], at: number | null) => {
      setRows((current) => {
        const present = new Set(current.filter((entry) => entry.kind === "builtin").map((entry) => entry.builtin));
        const fresh = added.filter((entry) => entry.kind !== "builtin" || !present.has(entry.builtin));
        if (fresh.length === 0) {
          return current;
        }
        const index = at ?? current.length;
        return [...current.slice(0, index), ...fresh, ...current.slice(index)];
      });
      const last = added[added.length - 1];
      if (last) {
        setSelectedId(last.id);
      }
    },
    [setRows],
  );

  const add = (added: ContextMenuEntry[]) => {
    const selectedIndex = rows.findIndex((entry) => entry.id === selectedId);
    insertAt(added, selectedIndex >= 0 ? selectedIndex + 1 : null);
  };

  const onDrop = useCallback(
    (payload: MenuDragPayload, index: number) => {
      if (payload.kind === "new") {
        insertAt([payload.make()], index);
        return;
      }
      setRows((current) => {
        const from = current.findIndex((entry) => entry.id === payload.id);
        if (from < 0) {
          return current;
        }
        const to = from < index ? index - 1 : index;
        if (to === from) {
          return current;
        }
        const copy = current.slice();
        const [row] = copy.splice(from, 1);
        copy.splice(to, 0, row);
        return copy;
      });
      setSelectedId(payload.id);
    },
    [insertAt, setRows],
  );

  const { drag, begin, consumeClick } = useMenuDrag(listRef, onDrop);

  const update = (id: string, patch: Partial<ContextMenuEntry>) => {
    setRows((current) => current.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  };
  const paste = () => {
    if (!copied || !canPaste) return;
    if (existing) {
      update(existing.id, { label: copied.label });
      setSelectedId(existing.id);
    } else {
      add([{ ...copied, id: copied.kind === "builtin" ? copied.id : newContextId(copied.kind) }]);
    }
  };
  const move = (id: string, delta: number) => {
    setRows((current) => {
      const index = current.findIndex((entry) => entry.id === id);
      const next = index + delta;
      if (index < 0 || next < 0 || next >= current.length) {
        return current;
      }
      const copy = current.slice();
      const [row] = copy.splice(index, 1);
      copy.splice(next, 0, row);
      return copy;
    });
  };
  const remove = (id: string) => {
    setRows((current) => current.filter((entry) => entry.id !== id));
    setSelectedId((current) => (current === id ? "" : current));
  };
  const switchMode = (next: EditorTab) => {
    setEditingAppearance(next === "appearance");
    if (next === "appearance") return;
    setMode(next);
    setSelectedId("");
  };
  const copyFrom = (source: ContextMenuMode) => {
    setRows(() =>
      trimSeparators(drafts[source].filter((entry) => entry.kind !== "builtin" || (builtinCommand(entry.builtin)?.modes.includes(mode) ?? false)).map((entry) => ({ ...entry }))),
    );
    setSelectedId("");
  };
  const resetMode = () => {
    setRows(() => defaultContextMenu(mode));
    setSelectedId("");
  };
  const resetAll = () => {
    const next = {} as ContextMenus;
    for (const each of CONTEXT_MENU_MODE_IDS) {
      next[each] = defaultContextMenu(each);
    }
    setDrafts(next);
    setSelectedId("");
  };
  const save = useCallback(() => {
    const next = {} as ContextMenus;
    for (const each of CONTEXT_MENU_MODE_IDS) {
      next[each] = savedContextMenu(each, drafts[each]);
    }
    if (saved.convertMultiple && drafts.convert === initial.convert) {
      next.convertMultiple = saved.convertMultiple;
    }
    onSave(next, appearance);
  }, [appearance, drafts, initial, saved, onSave]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        save();
        return;
      }
      if (editingAppearance || event.altKey || event.shiftKey ||
          (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select")))) return;
      if (key === "c" && selected) {
        event.preventDefault();
        setCopied(selected);
      } else if (key === "v" && copied) {
        event.preventDefault();
        if (!event.repeat) paste();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const info = modeInfo(mode);
  const draggedId = drag?.payload.kind === "row" ? drag.payload.id : null;
  const dragged = draggedId ? rows.find((entry) => entry.id === draggedId) : null;
  const GhostIcon = dragged ? entryIcon(dragged) : null;

  return (
    <Dialog
      id="context-menu-editor"
      title="Right-click menu"
      open
      onClose={onClose}
      panelClassName="h-[min(58rem,92vh)] max-h-[92vh] w-[min(76rem,94vw)] max-w-none"
      bodyClassName="flex min-h-0 flex-col p-0"
      headerActions={
        <>
          {changed.size > 0 ? (
            <span id="context-menu-editor-unsaved" className="flex items-center gap-1.5 rounded-full bg-amber-300/10 px-2 py-0.5 text-xs text-amber-300">
              <span id="context-menu-editor-unsaved-dot" className="size-1.5 rounded-full bg-amber-300" />
              Unsaved changes in {changed.size} {changed.size === 1 ? "tab" : "tabs"}
            </span>
          ) : null}
          <Button
            id="context-menu-editor-preview-toggle"
            variant="ghost"
            size="sm"
            aria-pressed={showPreview}
            title={showPreview ? "Hide preview" : "Show preview"}
            onClick={() => setShowPreview((value) => !value)}
          >
            {showPreview ? (
              <PanelRightClose id="context-menu-editor-preview-toggle-icon" className="size-4" aria-hidden="true" />
            ) : (
              <PanelRightOpen id="context-menu-editor-preview-toggle-icon" className="size-4" aria-hidden="true" />
            )}
            Preview
          </Button>
        </>
      }
    >
      <div id="context-menu-editor-top" className="flex flex-col gap-2 border-b border-zinc-800 px-4 pt-3 pb-3">
        <ContextMenuModeTabs mode={tab} drafts={drafts} changed={changed} onMode={switchMode} />
        {editingAppearance ? (
          <p id="menu-appearance-description" className="text-xs text-zinc-400">
            Applies to all right-click menus and submenus. Sizes are shown at 100% zoom.
          </p>
        ) : (
          <p id="context-menu-editor-mode-description" className="text-xs text-zinc-500">
            <span id="context-menu-editor-mode-description-label" className="font-medium text-zinc-300">
              {info.label}:
            </span>{" "}
            {info.description} {mode === "convert" && saved.convertMultiple && "Editing this menu replaces the previous multiple-file layout. "}
            {modeDefault ? "This menu follows the built-in layout." : "This menu is customized."}
          </p>
        )}
      </div>
      <div
        id="context-menu-editor-columns"
        role="tabpanel"
        aria-labelledby={`context-menu-editor-mode-${tab}`}
        className={cn("grid min-h-0 flex-1", editingAppearance
          ? (showPreview ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-1")
          : showPreview ? "grid-cols-[19rem_minmax(0,1fr)_17rem]" : "grid-cols-[19rem_minmax(0,1fr)]")}
      >
        {editingAppearance ? (
          <AppearancePanel value={appearance} onChange={setAppearance} />
        ) : (
          <>
            <ContextMenuAvailable mode={mode} entries={rows} onAdd={add} onReveal={setSelectedId} onDragStart={begin} consumeClick={consumeClick} />
            <ContextMenuSelected
              entries={rows}
              clipboardActions={
                <>
                  <Button id="context-menu-editor-copy-item" size="sm" variant="outline" disabled={!selected}
                    title="Copy selected item (Ctrl+C)" onClick={() => selected && setCopied(selected)}>
                    <Copy id="context-menu-editor-copy-item-icon" className="size-3.5" aria-hidden="true" />
                    Copy item
                  </Button>
                  <Button id="context-menu-editor-paste-item" size="sm" variant="outline" disabled={!canPaste}
                    title={existing ? "Apply the copied label to the existing command (Ctrl+V)" : "Paste after the selection or at the end (Ctrl+V)"} onClick={paste}>
                    <ClipboardPaste id="context-menu-editor-paste-item-icon" className="size-3.5" aria-hidden="true" />
                    {existing && !unsupported && !sameLabel ? "Paste label" : "Paste item"}
                  </Button>
                  {copied && (
                    <p id="context-menu-editor-clipboard" role="status" className="w-full truncate text-xs text-zinc-400">
                      Copied “{rowTitle(copied)}”{unsupported ? ` · Unavailable in ${info.label}` : sameLabel ? " · Already in this menu" : existing ? " · Command exists here. Paste changes only its label." : ""}
                    </p>
                  )}
                </>
              }
              selectedId={selectedId}
              listRef={listRef}
              drag={drag}
              onSelect={setSelectedId}
              onChange={update}
              onRemove={remove}
              onMove={move}
              onDragStart={begin}
              consumeClick={consumeClick}
            />
          </>
        )}
        {showPreview ? <ContextMenuPreview appearance={appearance} mode={mode} entries={rows} selectedId={selectedId} onSelect={setSelectedId} /> : null}
      </div>
      <div id="context-menu-editor-actions" className="flex flex-wrap items-center gap-2 border-t border-zinc-800 bg-zinc-950/40 px-4 py-3">
        {editingAppearance ? (
          <Button id="menu-appearance-reset" variant="ghost" disabled={appearanceDefault} onClick={() => setAppearance(defaultAppearance)}>
            <RotateCcw id="menu-appearance-reset-icon" className="size-3.5" aria-hidden="true" />
            Reset appearance
          </Button>
        ) : (
          <>
            <label id="context-menu-editor-copy-from-label" htmlFor="context-menu-editor-copy-from" className="sr-only">
              Copy another menu into this one
            </label>
            <div id="context-menu-editor-copy-from-wrap" className="relative">
              <Copy id="context-menu-editor-copy-from-icon" className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
              <select
                id="context-menu-editor-copy-from"
                value=""
                onChange={(event) => {
                  const source = event.target.value as ContextMenuMode;
                  if (source) {
                    copyFrom(source);
                  }
                }}
                className="h-8 rounded-md border border-zinc-700 bg-zinc-900 pr-2 pl-7 text-sm text-zinc-200 outline-none hover:bg-zinc-800 focus:border-sky-500"
              >
                <option id="context-menu-editor-copy-from-placeholder" value="">
                  Copy from…
                </option>
                {CONTEXT_MENU_MODES.filter((each) => each.id !== mode).map((each) => (
                  <option id={`context-menu-editor-copy-from-${each.id}`} key={each.id} value={each.id}>
                    {each.label}
                  </option>
                ))}
              </select>
            </div>
            <Button id="context-menu-editor-reset-mode" variant="ghost" disabled={modeDefault} onClick={resetMode} title={`Put the ${info.label} menu back to the built-in layout`}>
              <RotateCcw id="context-menu-editor-reset-mode-icon" className="size-3.5" aria-hidden="true" />
              Reset this menu
            </Button>
            <Button id="context-menu-editor-reset-all" variant="ghost" disabled={allDefault} onClick={resetAll} title="Put every menu back to the built-in layout">
              Reset all menus
            </Button>
          </>
        )}
        <span id="context-menu-editor-actions-spacer" className="flex-1" />
        <span id="context-menu-editor-save-hint" className="hidden text-xs text-zinc-500 md:inline">
          Ctrl+S to save
        </span>
        <Button id="context-menu-editor-cancel" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button id="context-menu-editor-save" variant="primary" onClick={save}>
          Save
        </Button>
      </div>
      {drag ? (
        <div
          id="context-menu-editor-drag-ghost"
          aria-hidden="true"
          style={{ left: drag.x + 14, top: drag.y + 10 }}
          className={cn(
            "pointer-events-none fixed z-50 flex max-w-64 items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm shadow-2xl",
            drag.index === null ? "border-zinc-700 bg-zinc-900 text-zinc-400" : "border-sky-500/60 bg-zinc-900 text-zinc-100",
          )}
        >
          {dragged?.kind === "open" && dragged.target.trim() ? (
            <ProgramIcon id="context-menu-editor-drag-ghost-icon" path={dragged.target} className="size-3.5 text-zinc-400" />
          ) : GhostIcon ? (
            <GhostIcon id="context-menu-editor-drag-ghost-icon" className="size-3.5 shrink-0 text-zinc-400" />
          ) : null}
          <span id="context-menu-editor-drag-ghost-label" className="truncate">
            {drag.label}
          </span>
        </div>
      ) : null}
    </Dialog>
  );
}
