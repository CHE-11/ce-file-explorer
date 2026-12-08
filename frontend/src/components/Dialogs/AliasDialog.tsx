import { open } from "@tauri-apps/plugin-dialog";
import { Monitor, Trash2 } from "lucide-react";
import { useState } from "react";
import { useExplorer } from "../../lib/explorer-store";
import { SELECT } from "../../lib/format";
import { pickedFolderPath } from "../../lib/message";
import { isRecycleBinPath, isThisPcPath, placeLabel, RECYCLE_BIN_PATH, THIS_PC_PATH } from "../../lib/paths";
import { useExplorerActions } from "../../lib/explorer-actions";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

/** Names a sidebar alias for a folder and chooses which group it belongs to. */
export function AliasDialog() {
  const { state, dispatch } = useExplorer();
  const request = state.alias;
  const close = () => dispatch({ type: "alias", request: null });
  return request ? <AliasBody key={`${request.groupId ?? ""}|${request.path}`} path={request.path} groupId={request.groupId} onClose={close} /> : null;
}

function AliasBody({ path: initialPath, groupId: initialGroup, onClose }: { path: string; groupId: string | null; onClose: () => void }) {
  const { state } = useExplorer();
  const actions = useExplorerActions();
  const groups = state.settings.favoriteGroups;
  const [path, setPath] = useState(initialPath);
  const [name, setName] = useState(initialPath ? placeLabel(initialPath) : "");
  const [groupId, setGroupId] = useState(initialGroup ?? groups[0]?.id ?? "");

  const choose = (folder: string) => {
    setName((current) => (current.trim() === "" || current === placeLabel(path) ? placeLabel(folder) : current));
    setPath(folder);
  };

  const browse = async () => {
    const picked = await open({ directory: true, multiple: false, title: "Choose a folder" });
    const folder = pickedFolderPath(picked);
    if (!folder) {
      return;
    }
    choose(folder);
  };

  const save = () => {
    if (!path.trim() || !name.trim()) {
      return;
    }
    actions.commitAlias(path, name, groupId || null);
  };

  return (
    <Dialog id="alias-dialog" title="Create alias" open onClose={onClose} panelClassName="max-w-md">
      <form
        id="alias-form"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <p id="alias-hint" className="text-sm text-zinc-400">
          The alias is the name shown in the sidebar. It opens a folder, This PC, or the Recycle Bin.
        </p>
        <label id="alias-name-label" htmlFor="alias-name" className="flex flex-col gap-1 text-sm text-zinc-200">
          Name
          <input
            id="alias-name"
            value={name}
            autoFocus
            spellCheck={false}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
          />
        </label>
        <div id="alias-folder" className="flex flex-col gap-1">
          <span id="alias-folder-label" className="text-sm text-zinc-200">
            Folder
          </span>
          <div id="alias-folder-row" className="flex items-center gap-2">
            <span id="alias-path" title={path} className="min-w-0 flex-1 truncate rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-xs text-zinc-400">
              {path || "No folder chosen"}
            </span>
            <Button id="alias-browse" variant="outline" onClick={() => void browse()}>
              Browse…
            </Button>
          </div>
          <div id="alias-places" className="flex gap-2">
            <Button id="alias-this-pc" variant={isThisPcPath(path) ? "primary" : "outline"} className="flex-1" onClick={() => choose(THIS_PC_PATH)}>
              <Monitor id="alias-this-pc-icon" className="size-3.5" aria-hidden="true" />
              This PC
            </Button>
            <Button id="alias-recycle-bin" variant={isRecycleBinPath(path) ? "primary" : "outline"} className="flex-1" onClick={() => choose(RECYCLE_BIN_PATH)}>
              <Trash2 id="alias-recycle-bin-icon" className="size-3.5" aria-hidden="true" />
              Recycle Bin
            </Button>
          </div>
        </div>
        {groups.length > 0 ? (
          <label id="alias-group-label" htmlFor="alias-group" className="flex flex-col gap-1 text-sm text-zinc-200">
            Group
            <select id="alias-group" value={groupId} onChange={(event) => setGroupId(event.target.value)} className={`${SELECT} w-full`}>
              {groups.map((group) => (
                <option id={`alias-group-${group.id}`} key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p id="alias-new-group" className="text-xs text-zinc-500">
            This creates a group named Aliases.
          </p>
        )}
        <div id="alias-actions" className="flex justify-end gap-2">
          <Button id="alias-cancel" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button id="alias-save" type="submit" variant="primary" disabled={!path.trim() || !name.trim()}>
            Save alias
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
