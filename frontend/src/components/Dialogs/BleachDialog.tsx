import { AlertTriangle, Ban, File, Flame, Folder, Loader2, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ShredPreview, ShredProgress, ShredResult } from "../../../../types/shred";
import { cn } from "../../lib/cn";
import { useExplorer } from "../../lib/explorer-store";
import { formatBytes, plural } from "../../lib/format";
import { messageOf } from "../../lib/message";
import { nameOf, parentPath } from "../../lib/paths";
import { cancelShred, measureShred, onShredProgress, shredPaths } from "../../lib/shred-client";
import { DEFAULT_PASSES, PASS_OPTIONS } from "../../lib/shred-options";
import { useConfirm } from "../../lib/use-confirm";
import { Button } from "../Button";
import { ShredResultPanel } from "../ShredResultPanel";
import { Dialog } from "./Dialog";

const PASSES_KEY = "ce-file-explorer.shredPasses";

function readPasses() {
  const saved = Number(localStorage.getItem(PASSES_KEY));
  return PASS_OPTIONS.some((option) => option.value === saved) ? saved : DEFAULT_PASSES;
}

type Phase = "loading" | "ready" | "running" | "done";

/** BleachBit: overwrite the selected files, then delete them so they cannot be recovered. */
export function BleachDialog() {
  const { state, dispatch } = useExplorer();
  const paths = state.bleach;
  return paths ? <BleachBody key={paths.join("|")} paths={paths} onClose={() => dispatch({ type: "bleach", paths: null })} /> : null;
}

function BleachBody({ paths, onClose }: { paths: string[]; onClose: () => void }) {
  const { dispatch } = useExplorer();
  const [phase, setPhase] = useState<Phase>("loading");
  const [preview, setPreview] = useState<ShredPreview | null>(null);
  const [passes, setPasses] = useState(readPasses);
  const [progress, setProgress] = useState<ShredProgress | null>(null);
  const [result, setResult] = useState<ShredResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const { armed, confirm } = useConfirm();
  const touched = useRef(false);

  useEffect(() => {
    let live = true;
    void measureShred(paths)
      .then((next) => {
        if (live) {
          setPreview(next);
          setPhase("ready");
        }
      })
      .catch((caught) => {
        if (live) {
          setError(messageOf(caught));
          setPhase("ready");
        }
      });
    return () => {
      live = false;
    };
  }, [paths]);

  useEffect(() => {
    const stop = onShredProgress(setProgress);
    return () => {
      void stop.then((unlisten) => unlisten());
    };
  }, []);

  const allowed = preview?.items.filter((item) => item.exists && item.refusal === null) ?? [];
  const refused = preview?.items.filter((item) => !item.exists || item.refusal !== null) ?? [];
  const allowedSize = allowed.reduce((sum, item) => sum + item.size, 0);
  const allowedFiles = allowed.reduce((sum, item) => sum + item.files, 0);

  const choosePasses = (value: number) => {
    setPasses(value);
    localStorage.setItem(PASSES_KEY, String(value));
  };

  const run = async () => {
    setPhase("running");
    setError(null);
    setProgress(null);
    touched.current = true;
    try {
      const done = await shredPaths({ paths: allowed.map((item) => item.path), passes });
      setResult(done);
      const shredded = done.shredded;
      dispatch({
        type: "notice",
        text: done.failedCount > 0 ? `Shredded ${plural(shredded, "item")}. ${plural(done.failedCount, "item")} failed.` : `Shredded ${plural(shredded, "item")}`,
        tone: done.failedCount > 0 ? "error" : "info",
      });
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setStopping(false);
      setPhase("done");
    }
  };

  const close = () => {
    if (phase === "running") {
      return;
    }
    if (touched.current) {
      const folders = Array.from(new Set(paths.map((path) => parentPath(path)).filter((folder): folder is string => !!folder)));
      dispatch({ type: "refresh", folders });
    }
    onClose();
  };

  const stop = async () => {
    setStopping(true);
    await cancelShred().catch(() => undefined);
  };

  const percent = progress && progress.bytesTotal > 0 ? Math.min(100, Math.round((progress.bytesDone / progress.bytesTotal) * 100)) : 0;
  const label = allowed.length === 1 ? `"${nameOf(allowed[0].path)}"` : plural(allowed.length, "item");

  return (
    <Dialog
      id="bleach-dialog"
      open
      onClose={close}
      panelClassName="max-w-xl"
      header={
        <div id="bleach-header" className="flex items-center gap-2 py-3">
          <Flame id="bleach-header-icon" className="size-4 text-red-400" aria-hidden="true" />
          <h2 id="bleach-title" className="text-base font-semibold text-zinc-100">
            BleachBit: shred permanently
          </h2>
        </div>
      }
      ariaLabel="BleachBit: shred permanently"
    >
      <div id="bleach-content" className="flex flex-col gap-4">
        {phase === "loading" ? (
          <p id="bleach-loading" className="flex items-center gap-2 text-sm text-zinc-400">
            <Loader2 id="bleach-loading-icon" className="size-4 animate-spin" aria-hidden="true" />
            Measuring {plural(paths.length, "item")}…
          </p>
        ) : null}

        {phase === "ready" || phase === "loading" ? (
          <div id="bleach-warning" className="flex gap-2 rounded-md border border-red-900/70 bg-red-950/30 px-3 py-2 text-sm text-red-200">
            <AlertTriangle id="bleach-warning-icon" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p id="bleach-warning-text">
              The contents are overwritten, then deleted. Nothing goes to the Recycle Bin, and the files cannot be recovered.
            </p>
          </div>
        ) : null}

        {preview && phase !== "done" ? (
          <section id="bleach-items" aria-label="Items to shred">
            <p id="bleach-summary" className="mb-1.5 text-sm text-zinc-200">
              {allowed.length > 0 ? (
                <>
                  {plural(allowed.length, "item")} · {plural(allowedFiles, "file")} · {formatBytes(allowedSize)}
                </>
              ) : (
                "Nothing here can be shredded."
              )}
            </p>
            <ul id="bleach-list" className="max-h-44 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950 py-1 text-sm">
              {preview.items.map((item, index) => {
                const blocked = !item.exists || item.refusal !== null;
                const Icon = blocked ? Ban : item.folder ? Folder : File;
                return (
                  <li id={`bleach-item-${index}`} key={item.path} title={item.path} className="flex items-center gap-2 px-3 py-0.5">
                    <Icon
                      id={`bleach-item-${index}-icon`}
                      className={cn("size-3.5 shrink-0", blocked ? "text-amber-400" : item.folder ? "text-amber-300" : "text-zinc-400")}
                      aria-hidden="true"
                    />
                    <span id={`bleach-item-${index}-name`} className={cn("min-w-0 flex-1 truncate", blocked ? "text-zinc-500 line-through" : "text-zinc-200")}>
                      {nameOf(item.path)}
                    </span>
                    <span id={`bleach-item-${index}-info`} className={cn("shrink-0 text-xs tabular-nums", blocked ? "text-amber-300" : "text-zinc-500")}>
                      {blocked ? (item.refusal ?? "Not found") : item.folder ? `${plural(item.files, "file")} · ${formatBytes(item.size)}` : formatBytes(item.size)}
                    </span>
                  </li>
                );
              })}
            </ul>
            {refused.length > 0 && allowed.length > 0 ? (
              <p id="bleach-refused-note" className="mt-1 text-xs text-amber-300">
                {plural(refused.length, "item")} will be skipped.
              </p>
            ) : null}
          </section>
        ) : null}

        {phase === "ready" && allowed.length > 0 ? (
          <section id="bleach-passes" aria-label="Overwrite passes">
            <p id="bleach-passes-label" className="mb-1.5 text-sm text-zinc-200">
              How many wipes?
            </p>
            <div id="bleach-passes-options" role="radiogroup" className="grid grid-cols-3 gap-2">
              {PASS_OPTIONS.map((option) => {
                const selected = passes === option.value;
                return (
                  <button
                    id={`bleach-passes-${option.value}`}
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => choosePasses(option.value)}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left",
                      selected ? "border-sky-500 bg-sky-950/60 text-zinc-100" : "border-zinc-700 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-800/60",
                    )}
                  >
                    <span id={`bleach-passes-${option.value}-label`} className="text-sm font-medium">
                      {option.label}
                      {option.value === DEFAULT_PASSES ? <span className="ml-1 text-xs font-normal text-zinc-500">recommended</span> : null}
                    </span>
                    <span id={`bleach-passes-${option.value}-hint`} className="text-xs text-zinc-500">
                      {option.hint}
                    </span>
                  </button>
                );
              })}
            </div>
            <p id="bleach-passes-note" className="mt-1.5 text-xs text-zinc-500">
              On an SSD, extra passes take longer but add little safety. One pass is usually enough there.
            </p>
          </section>
        ) : null}

        {phase === "running" ? (
          <section id="bleach-progress" aria-live="polite" className="flex flex-col gap-2">
            <div id="bleach-progress-bar" className="h-2 overflow-hidden rounded-full bg-zinc-800">
              <div id="bleach-progress-fill" style={{ width: `${percent}%` }} className="h-full rounded-full bg-red-500 transition-[width]" />
            </div>
            <p id="bleach-progress-text" className="text-sm text-zinc-300 tabular-nums">
              {progress
                ? `${percent}% · pass ${progress.pass} of ${progress.passes} · file ${Math.min(progress.filesDone + 1, progress.filesTotal)} of ${progress.filesTotal}`
                : "Starting…"}
            </p>
            {progress?.path ? (
              <p id="bleach-progress-file" className="truncate font-mono text-xs text-zinc-500" title={progress.path}>
                {progress.path}
              </p>
            ) : null}
          </section>
        ) : null}

        {phase === "done" && result ? <ShredResultPanel idPrefix="bleach-result" result={result} cancelledNote="Stopped. Files not reached yet were left alone." /> : null}

        {error ? (
          <p id="bleach-error" className="text-sm text-red-300">
            {error}
          </p>
        ) : null}

        <div id="bleach-actions" className="flex justify-end gap-2">
          {phase === "running" ? (
            <Button id="bleach-stop" variant="outline" disabled={stopping} onClick={() => void stop()}>
              <Square id="bleach-stop-icon" className="size-3" aria-hidden="true" />
              {stopping ? "Stopping…" : "Stop"}
            </Button>
          ) : phase === "done" ? (
            <Button id="bleach-done" variant="primary" autoFocus onClick={close}>
              Done
            </Button>
          ) : (
            <>
              <Button id="bleach-cancel" variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button
                id="bleach-shred"
                variant="destructive"
                disabled={phase !== "ready" || allowed.length === 0}
                onClick={() => confirm("shred", () => void run())}
                className={cn("min-w-40", armed === "shred" && "animate-pulse ring-2 ring-red-400")}
              >
                <Flame id="bleach-shred-icon" className="size-3.5" aria-hidden="true" />
                {armed === "shred" ? "Click again to shred" : `Shred ${label}`}
              </Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
