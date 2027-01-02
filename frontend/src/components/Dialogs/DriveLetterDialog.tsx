import { Shield } from "lucide-react";
import { useEffect, useState } from "react";
import type { DriveInfo, DriveLetterOptions } from "../../../../types/storage";
import { useExplorer } from "../../lib/explorer-store";
import { storageDriveLetterOptions, storageSetDriveLetter } from "../../lib/storage-client";
import { refreshDrives } from "../../lib/use-places";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

export function DriveLetterDialog({ drive }: { drive: DriveInfo }) {
  const { dispatch } = useExplorer();
  const [options, setOptions] = useState<DriveLetterOptions | null>(null);
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { letter, volumeSerial } = drive;
  const close = () => dispatch({ type: "driveDialog", request: null });

  useEffect(() => {
    if (volumeSerial == null) {
      setError("Windows could not identify this volume.");
      return;
    }
    let live = true;
    storageDriveLetterOptions(letter, volumeSerial)
      .then((result) => {
        if (!live) return;
        if (result.letters.length) setOptions(result);
        else setError("All drive letters are in use.");
      })
      .catch((reason) => {
        if (live) setError(String(reason));
      });
    return () => {
      live = false;
    };
  }, [letter, volumeSerial]);

  const save = async () => {
    if (saving || volumeSerial == null || !options?.letters.includes(target)) return;
    setSaving(true);
    setError("");
    try {
      await storageSetDriveLetter(letter, volumeSerial, options.volumeId, target);
      dispatch({ type: "driveLetterChanged", from: letter, to: target });
    } catch (reason) {
      setError(String(reason));
      setSaving(false);
    } finally {
      void refreshDrives();
    }
  };

  return (
    <Dialog id="drive-letter-dialog" title={`Change drive letter (${letter})`} open onClose={() => !saving && close()} panelClassName="max-w-md">
      <form
        id="drive-letter-form"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {options ? (
          <>
            <label id="drive-letter-label" htmlFor="drive-letter" className="flex flex-col gap-1 text-sm text-zinc-200">
              New Windows drive letter for {drive.label ? `${drive.label} (${letter})` : letter}
              <select
                id="drive-letter"
                autoFocus
                required
                value={target}
                disabled={saving}
                aria-describedby="drive-letter-help"
                onChange={(event) => {
                  setTarget(event.target.value);
                  setError("");
                }}
                className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
              >
                <option value="" disabled>Choose an available letter</option>
                {options.letters.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <p id="drive-letter-help" className="text-xs text-zinc-300">
              This changes the drive letter in Windows and requires administrator approval.
              Apps, shortcuts and aliases that use {letter} may stop working. Close any files on this drive first.
            </p>
          </>
        ) : !error && (
          <p id="drive-letter-loading" role="status" className="text-sm text-zinc-300">Checking available letters…</p>
        )}
        {error && <p id="drive-letter-error" role="alert" className="text-sm text-red-300">{error}</p>}
        <div id="drive-letter-actions" className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
          <Button id="drive-letter-cancel" variant="ghost" disabled={saving} onClick={close}>{!options && error ? "Close" : "Cancel"}</Button>
          {options && (
            <Button id="drive-letter-save" type="submit" variant="primary" disabled={saving || !target}>
              <Shield className="size-4" aria-hidden="true" />
              {saving ? "Changing…" : target ? `Change ${letter} to ${target}` : "Change letter"}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
