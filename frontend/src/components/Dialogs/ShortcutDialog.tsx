import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useExplorerActions } from "../../lib/explorer-actions";
import { useExplorer } from "../../lib/explorer-store";
import { pickedFolderPath } from "../../lib/message";
import { nameOf } from "../../lib/paths";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

/** Names a `.lnk` that points at a file or folder. */
export function ShortcutDialog() {
  const { state, dispatch } = useExplorer();
  const pane = state.shortcut;
  const close = () => dispatch({ type: "shortcut", pane: null });
  return pane !== null ? <ShortcutBody key={pane} pane={pane} onClose={close} /> : null;
}

function ShortcutBody({ pane, onClose }: { pane: number; onClose: () => void }) {
  const actions = useExplorerActions();
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const browse = async (directory: boolean) => {
    const picked = await open({ directory, multiple: false, title: directory ? "Choose a folder" : "Choose a file" });
    const path = pickedFolderPath(picked);
    if (!path) {
      return;
    }
    setTarget(path);
    setError(null);
    if (!edited) {
      setName(nameOf(path));
    }
  };

  const create = () => {
    if (!target.trim()) {
      setError("Choose a file or folder.");
      return;
    }
    const linkName = name.trim() || nameOf(target);
    if (!linkName) {
      setError("Enter a name.");
      return;
    }
    void actions.createLink(pane, target, linkName);
  };

  return (
    <Dialog id="shortcut-dialog" title="Create shortcut" open onClose={onClose} onEnter={create} panelClassName="max-w-md" bodyClassName="flex flex-col gap-3">
      <div id="shortcut-target" className="flex flex-col gap-1">
        <span id="shortcut-target-label" className="text-sm text-zinc-200">
          Target
        </span>
        <div id="shortcut-target-row" className="flex items-center gap-2">
          <span id="shortcut-target-path" title={target} className="min-w-0 flex-1 truncate rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-xs text-zinc-400">
            {target || "No target chosen"}
          </span>
          <Button id="shortcut-browse-file" variant="outline" onClick={() => void browse(false)}>
            File…
          </Button>
          <Button id="shortcut-browse-folder" variant="outline" onClick={() => void browse(true)}>
            Folder…
          </Button>
        </div>
      </div>
      <label id="shortcut-name-label" htmlFor="shortcut-name" className="flex flex-col gap-1 text-sm text-zinc-200">
        Name
        <input
          id="shortcut-name"
          value={name}
          spellCheck={false}
          onChange={(event) => {
            setEdited(true);
            setName(event.target.value);
          }}
          className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
        />
      </label>
      {error ? (
        <p id="shortcut-error" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
      <div id="shortcut-actions" className="flex justify-end gap-2">
        <Button id="shortcut-cancel" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button id="shortcut-create" variant="primary" onClick={create}>
          Create
        </Button>
      </div>
    </Dialog>
  );
}
