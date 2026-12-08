import { CirclePlus, FilePlus, FolderPlus, Link2, StickyNote } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { useExplorerActions } from "../../lib/explorer-actions";
import { useExplorer } from "../../lib/explorer-store";
import { iconKey } from "../../lib/icons";
import { loadTemplates } from "../../lib/templates";
import { FileIcon } from "./FileIcon";

/** Plus button in the path bar: new folder, file, note, shortcut, and the file templates. */
export function NewMenu({ id, pane }: { id: string; pane: number }) {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FsEntry[]>([]);

  useEffect(() => {
    if (state.newItem !== null || state.shortcut !== null) {
      setOpen(false);
    }
  }, [state.newItem, state.shortcut]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    void loadTemplates()
      .then(({ dir, files: next }) => {
        if (cancelled) {
          return;
        }
        dispatch({ type: "templatesDir", path: dir });
        setFiles(next);
      })
      .catch(() => {
        if (!cancelled) {
          setFiles([]);
        }
      });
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
      cancelled = true;
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [dispatch, id, open]);

  const close = () => setOpen(false);

  return (
    <div id={id} className="relative">
      <button
        id={`${id}-button`}
        type="button"
        title="New"
        aria-label="New"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        className={cn("flex size-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100", open && "bg-zinc-800 text-zinc-100")}
      >
        <CirclePlus id={`${id}-icon`} className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div id={`${id}-menu`} role="menu" className="absolute top-full left-0 z-40 mt-1 w-72 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl">
          <MenuRow id={`${id}-folder`} label="Folder" shortcut="Ctrl+Shift+N" onPick={() => { close(); void actions.createNew(pane, "folder"); }}>
            <FolderPlus id={`${id}-folder-icon`} className="size-4 text-amber-300" aria-hidden="true" />
          </MenuRow>
          <MenuRow id={`${id}-file`} label="File" shortcut="Ctrl+N" onPick={() => { close(); actions.openNewItem(pane); }}>
            <FilePlus id={`${id}-file-icon`} className="size-4 text-zinc-300" aria-hidden="true" />
          </MenuRow>
          <MenuRow id={`${id}-note`} label="Note" shortcut="Alt+N" onPick={() => { close(); void actions.createNew(pane, "note"); }}>
            <StickyNote id={`${id}-note-icon`} className="size-4 text-yellow-300" aria-hidden="true" />
          </MenuRow>
          <MenuRow id={`${id}-shortcut`} label="Create shortcut or link" onPick={() => { close(); actions.openShortcut(pane); }}>
            <Link2 id={`${id}-shortcut-icon`} className="size-4 text-sky-300" aria-hidden="true" />
          </MenuRow>
          <div id={`${id}-templates`} className="mt-1 border-t border-zinc-800 pt-1">
            <div id={`${id}-templates-head`} className="flex items-center gap-2 px-3 py-1">
              <span id={`${id}-templates-label`} className="min-w-0 flex-1 text-xs text-zinc-500">
                File templates
              </span>
              <button
                id={`${id}-templates-edit`}
                type="button"
                className="text-xs text-sky-400 hover:text-sky-300"
                onClick={() => {
                  close();
                  void actions.openTemplates(pane);
                }}
              >
                Edit templates
              </button>
            </div>
            {files.length === 0 ? (
              <p id={`${id}-templates-empty`} className="px-3 py-1.5 text-xs text-zinc-500">
                No templates yet
              </p>
            ) : (
              files.map((file, index) => (
                <button
                  id={`${id}-template-${index}`}
                  key={file.path}
                  type="button"
                  role="menuitem"
                  title={file.name}
                  onClick={() => {
                    close();
                    void actions.createFromTemplate(pane, file.path, file.name, true);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800"
                >
                  <FileIcon id={`${id}-template-${index}-icon`} iconKey={iconKey(file)} isDir={false} />
                  <span id={`${id}-template-${index}-label`} className="min-w-0 flex-1 truncate">
                    {file.name}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MenuRow({ id, label, shortcut, onPick, children }: { id: string; label: string; shortcut?: string; onPick: () => void; children: ReactNode }) {
  return (
    <button id={id} type="button" role="menuitem" onClick={onPick} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800">
      {children}
      <span id={`${id}-label`} className="min-w-0 flex-1 truncate">
        {label}
      </span>
      {shortcut ? (
        <span id={`${id}-shortcut`} className="shrink-0 text-xs text-zinc-500">
          {shortcut}
        </span>
      ) : null}
    </button>
  );
}
