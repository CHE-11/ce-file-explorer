import { ArrowRight, CheckCircle2, Copy, FileWarning, RefreshCw, SkipForward, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ConflictResolution, TransferConflict } from "../../../../types/explorer";
import { IMAGE_EXTENSIONS } from "../../lib/entries";
import { useExplorer } from "../../lib/explorer-store";
import { formatBytes, formatDateTime } from "../../lib/format";
import { onTransferConflict, resolveTransferConflict } from "../../lib/fs-client";
import { iconKey, useIcon, useThumbnail } from "../../lib/icons";
import { nameOf } from "../../lib/paths";
import { Button } from "../Button";
import { Dialog } from "./Dialog";
import { FileIcon } from "../Explorer/FileIcon";

function ConflictCard({
  idPrefix,
  heading,
  path,
  size,
  modified,
  newer,
}: {
  idPrefix: string;
  heading: string;
  path: string;
  size: number;
  modified: number;
  newer: boolean;
}) {
  const name = nameOf(path);
  const ext = name.includes(".") ? name.split(".").pop()?.toLowerCase() ?? "" : "";
  const key = iconKey({ isDir: false, extension: ext, path });
  const thumb = useThumbnail(IMAGE_EXTENSIONS.has(ext) ? path : null, 128, modified);
  const icon = useIcon(key);

  return (
    <div id={`${idPrefix}-card`} className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
      <div id={`${idPrefix}-head`} className="flex items-center justify-between gap-2">
        <span id={`${idPrefix}-heading`} className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          {heading}
        </span>
        {newer ? (
          <span id={`${idPrefix}-newer`} className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            Newer
          </span>
        ) : null}
      </div>
      <div id={`${idPrefix}-preview`} className="flex h-24 items-center justify-center overflow-hidden rounded-md border border-zinc-800/80 bg-zinc-900/50">
        {thumb ? (
          <img id={`${idPrefix}-thumb`} src={thumb} alt={name} className="max-h-full max-w-full object-contain" />
        ) : icon ? (
          <img id={`${idPrefix}-icon`} src={icon} alt="" className="size-10 object-contain" />
        ) : (
          <FileIcon id={`${idPrefix}-glyph`} iconKey={key} isDir={false} className="size-10" />
        )}
      </div>
      <p id={`${idPrefix}-name`} title={path} className="truncate text-xs font-medium text-zinc-100">
        {name}
      </p>
      <div id={`${idPrefix}-meta`} className="flex flex-col gap-0.5 text-[11px] text-zinc-400 tabular-nums">
        <span id={`${idPrefix}-size`}>{formatBytes(size)} ({size.toLocaleString()} B)</span>
        <span id={`${idPrefix}-date`}>{modified > 0 ? formatDateTime(modified) : "—"}</span>
      </div>
    </div>
  );
}

export function ConflictDialog() {
  const { state, dispatch } = useExplorer();
  const [queue, setQueue] = useState<TransferConflict[]>([]);
  const [applyAll, setApplyAll] = useState(false);

  const current = queue[0] ?? null;

  useEffect(() => {
    const stop = onTransferConflict((conflict) => {
      setQueue((prev) => [...prev, conflict]);
    });
    return () => {
      void stop.then((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    dispatch({ type: "conflictOpen", open: current !== null });
  }, [current, dispatch]);

  useEffect(() => {
    setApplyAll(false);
  }, [current?.jobId, current?.destPath]);

  const choose = (resolution: ConflictResolution) => {
    if (!current) {
      return;
    }
    const targetJob = current.jobId;
    setQueue((prev) => prev.slice(1));
    void resolveTransferConflict(targetJob, resolution, applyAll);
  };

  return (
    <Dialog
      id="conflict-dialog"
      title="File already exists"
      open={current !== null}
      onClose={() => choose("cancel")}
      panelClassName="max-w-xl"
      headerActions={
        <Button id="conflict-close" variant="ghost" size="sm" aria-label="Cancel transfer" onClick={() => choose("cancel")}>
          <X id="conflict-close-icon" className="size-4" aria-hidden="true" />
        </Button>
      }
    >
      {current ? (
        <div id="conflict-body" className="flex flex-col gap-4">
          <div id="conflict-summary" className="flex items-center gap-2 text-xs text-zinc-300">
            <FileWarning id="conflict-summary-icon" className="size-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span id="conflict-summary-text" className="min-w-0 flex-1 truncate">
              {current.destPath}
            </span>
            {current.remaining > 0 ? (
              <span id="conflict-remaining" className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-400">
                {current.remaining} more item{current.remaining === 1 ? "" : "s"}
              </span>
            ) : null}
          </div>

          <div id="conflict-compare" className="grid grid-cols-2 gap-3">
            <ConflictCard
              idPrefix="conflict-source"
              heading="Incoming file"
              path={current.sourcePath}
              size={current.sourceSize}
              modified={current.sourceModified}
              newer={current.sourceModified > current.destModified}
            />
            <ConflictCard
              idPrefix="conflict-dest"
              heading="Existing file"
              path={current.destPath}
              size={current.destSize}
              modified={current.destModified}
              newer={current.destModified > current.sourceModified}
            />
          </div>

          <label id="conflict-apply-all-label" className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
            <input
              id="conflict-apply-all"
              type="checkbox"
              checked={applyAll}
              onChange={(event) => setApplyAll(event.target.checked)}
              className="accent-sky-500"
            />
            Apply this choice to all remaining conflicts in this transfer
          </label>

          <div id="conflict-actions" className="grid grid-cols-2 gap-2 border-t border-zinc-800 pt-3 sm:grid-cols-4">
            <Button id="conflict-replace" variant="primary" size="sm" onClick={() => choose("replace")}>
              <RefreshCw id="conflict-replace-icon" className="size-3.5" aria-hidden="true" />
              Replace
            </Button>
            <Button id="conflict-keep-newer" variant="outline" size="sm" onClick={() => choose("keep-newer")}>
              <CheckCircle2 id="conflict-keep-newer-icon" className="size-3.5 text-emerald-400" aria-hidden="true" />
              Keep newer
            </Button>
            <Button id="conflict-rename" variant="outline" size="sm" onClick={() => choose("rename")}>
              <Copy id="conflict-rename-icon" className="size-3.5" aria-hidden="true" />
              Keep both
            </Button>
            <Button id="conflict-skip" variant="ghost" size="sm" onClick={() => choose("skip")}>
              <SkipForward id="conflict-skip-icon" className="size-3.5" aria-hidden="true" />
              Skip
            </Button>
          </div>
          {state.settings.inAppTransfers === false ? (
            <p id="conflict-note" className="flex items-center gap-1 text-[11px] text-zinc-500">
              <ArrowRight id="conflict-note-icon" className="size-3" />
              You can switch back to Windows shell dialogs in Settings → Explorer.
            </p>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
