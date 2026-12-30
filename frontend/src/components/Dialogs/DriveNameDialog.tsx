import { useState } from "react";
import type { DriveInfo } from "../../../../types/storage";
import { storageSetDriveLabel } from "../../lib/storage-client";
import { refreshDrives } from "../../lib/use-places";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

export function DriveNameDialog({ drive, onClose }: { drive: DriveInfo; onClose: () => void }) {
  const [name, setName] = useState(drive.label);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const label = name.trim();
  const unchanged = label === drive.label || name === drive.label;

  const save = async () => {
    if (saving || unchanged || drive.volumeSerial == null) return;
    setSaving(true);
    setError("");
    try {
      await storageSetDriveLabel(drive.letter, drive.volumeSerial, label);
      void refreshDrives();
      onClose();
    } catch (reason) {
      setError(String(reason));
      setSaving(false);
    }
  };

  return (
    <Dialog id="drive-name-dialog" title={`Change drive name (${drive.letter})`} open onClose={() => !saving && onClose()} panelClassName="max-w-md">
      <form
        id="drive-name-form"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label id="drive-name-label" htmlFor="drive-name" className="flex flex-col gap-1 text-sm text-zinc-200">
          Drive name
          <input
            id="drive-name"
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            value={name}
            disabled={saving}
            spellCheck={false}
            aria-describedby="drive-name-help"
            onChange={(event) => {
              setName(event.target.value);
              setError("");
            }}
            className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500"
          />
        </label>
        <p id="drive-name-help" className="text-xs text-zinc-400">
          This changes the volume label in Windows and other apps. Leave it blank to remove the label.
        </p>
        {error && <p id="drive-name-error" role="alert" className="text-sm text-red-300">{error}</p>}
        <div id="drive-name-actions" className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
          <Button id="drive-name-cancel" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button id="drive-name-save" type="submit" variant="primary" disabled={saving || unchanged}>
            {saving ? "Saving…" : !label && drive.label ? "Remove label" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
