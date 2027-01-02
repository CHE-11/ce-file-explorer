import { FilePlus, FolderPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { useExplorerActions } from "../../lib/explorer-actions";
import { useExplorer, type ExplorerState } from "../../lib/explorer-store";
import { iconKey } from "../../lib/icons";
import { loadTemplates, templateName } from "../../lib/templates";
import { FileIcon } from "../Explorer/FileIcon";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

type Choice =
  | { id: "folder"; kind: "folder"; label: string }
  | { id: "file"; kind: "file"; label: string }
  | { id: string; kind: "template"; label: string; file: FsEntry };

const FOLDER: Choice = { id: "folder", kind: "folder", label: "Folder" };
const FILE: Choice = { id: "file", kind: "file", label: "File" };

function defaultName(choice: Choice) {
  if (choice.kind === "folder") {
    return "New folder";
  }
  if (choice.kind === "file") {
    return "New Text Document.txt";
  }
  return choice.file.name;
}

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
}

function dialogOpen(state: ExplorerState) {
  return state.settingsOpen || state.deepSearchOpen || state.contextMenuEditor || state.confirm !== null || state.batchRename !== null || state.driveDialog !== null || state.bleach !== null || state.alias !== null || state.pasteUrl !== null || state.newItem !== null || state.shortcut !== null;
}

/** Ctrl+N, Ctrl+Shift+N, and Alt+N for the active pane. */
export function NewItemHotkeys() {
  const { state } = useExplorer();
  const actions = useExplorerActions();
  const ref = useRef({ state, actions });
  ref.current = { state, actions };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { state: current, actions: currentActions } = ref.current;
      if (dialogOpen(current) || event.defaultPrevented || event.repeat || isTyping(event.target)) {
        return;
      }
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const pane = current.session.activePane;
      if (ctrl && !event.altKey && key === "n" && !event.shiftKey) {
        event.preventDefault();
        currentActions.openNewItem(pane);
        return;
      }
      if (ctrl && event.shiftKey && !event.altKey && key === "n") {
        event.preventDefault();
        void currentActions.createNew(pane, "folder");
        return;
      }
      if (!ctrl && event.altKey && !event.shiftKey && key === "n") {
        event.preventDefault();
        void currentActions.createNew(pane, "note");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

/** Picks a folder, a blank file, or a template, then names it. */
export function NewItemDialog() {
  const { state, dispatch } = useExplorer();
  const pane = state.newItem;
  const close = () => dispatch({ type: "newItem", pane: null });
  return pane !== null ? <NewItemBody key={pane} pane={pane} onClose={close} /> : null;
}

function NewItemBody({ pane, onClose }: { pane: number; onClose: () => void }) {
  const actions = useExplorerActions();
  const [files, setFiles] = useState<FsEntry[]>([]);
  const [choiceId, setChoiceId] = useState("file");
  const [name, setName] = useState(defaultName(FILE));
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadTemplates()
      .then(({ files: next }) => {
        if (!cancelled) {
          setFiles(next);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const choices: Choice[] = [FOLDER, FILE, ...files.map((file) => ({ id: file.path, kind: "template" as const, label: file.name, file }))];
  const choice = choices.find((item) => item.id === choiceId) ?? FILE;

  const pick = (next: Choice) => {
    setChoiceId(next.id);
    setError(null);
    if (!edited) {
      setName(defaultName(next));
    }
  };

  const create = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name.");
      return;
    }
    onClose();
    if (choice.kind === "folder") {
      void actions.createFromNamed(pane, "folder", trimmed);
      return;
    }
    if (choice.kind === "file") {
      void actions.createFromNamed(pane, "file", trimmed);
      return;
    }
    void actions.createFromTemplate(pane, choice.file.path, templateName(trimmed, choice.file.name), false);
  };

  return (
    <Dialog id="new-item-dialog" title="New" open onClose={onClose} onEnter={create} panelClassName="max-w-md" bodyClassName="flex flex-col gap-3">
      <label id="new-item-name-label" htmlFor="new-item-name" className="flex flex-col gap-1 text-sm text-zinc-200">
        Name
        <input
          id="new-item-name"
          value={name}
          autoFocus
          spellCheck={false}
          onChange={(event) => {
            setEdited(true);
            setName(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              create();
            }
          }}
          className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
        />
      </label>
      <div id="new-item-choices" role="listbox" aria-label="What to create" className="max-h-64 overflow-y-auto rounded-md border border-zinc-800">
        {choices.map((item, index) => {
          const selected = item.id === choice.id;
          return (
            <button
              id={`new-item-choice-${index}`}
              key={item.id}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => pick(item)}
              onDoubleClick={() => {
                pick(item);
                const nextName = edited ? name : defaultName(item);
                setName(nextName);
                onClose();
                if (item.kind === "folder") {
                  void actions.createFromNamed(pane, "folder", nextName.trim() || defaultName(item));
                } else if (item.kind === "file") {
                  void actions.createFromNamed(pane, "file", nextName.trim() || defaultName(item));
                } else {
                  void actions.createFromTemplate(pane, item.file.path, templateName(nextName, item.file.name), false);
                }
              }}
              className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm ${selected ? "bg-sky-900/50 text-zinc-100" : "text-zinc-200 hover:bg-zinc-800"} ${index === 2 ? "border-t border-zinc-800" : ""}`}
            >
              {item.kind === "folder" ? (
                <FolderPlus id={`new-item-choice-${index}-icon`} className="size-4 text-amber-300" aria-hidden="true" />
              ) : item.kind === "file" ? (
                <FilePlus id={`new-item-choice-${index}-icon`} className="size-4 text-zinc-300" aria-hidden="true" />
              ) : (
                <FileIcon id={`new-item-choice-${index}-icon`} iconKey={iconKey(item.file)} isDir={false} />
              )}
              <span id={`new-item-choice-${index}-label`} className="min-w-0 flex-1 truncate">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
      {error ? (
        <p id="new-item-error" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
      <div id="new-item-actions" className="flex justify-end gap-2">
        <Button id="new-item-cancel" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button id="new-item-create" variant="primary" onClick={create}>
          Create
        </Button>
      </div>
    </Dialog>
  );
}
