import { Archive, Check, ChevronDown, ChevronUp, Copy, FolderInput, Layers, Loader2, Pause, Play, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TransferProgress } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { formatBytes, formatCount, plural } from "../../lib/format";
import { cancelTransferJob, onTransferProgress, pauseTransfer, resumeTransfer, setTransferParallel } from "../../lib/fs-client";
import { nameOf } from "../../lib/paths";
import { Button } from "../Button";

const SAMPLES = 64;
const SAMPLE_MS = 250;
const REVEAL_MS = 250;
const WIDTH = 320;
const HEIGHT = 72;
const PAD_X = 2;
const PAD_Y = 8;

type JobRecord = {
  progress: TransferProgress;
  samples: number[];
  started: number;
  visible: boolean;
  cancelling: boolean;
};

function emptySamples() {
  return Array.from({ length: SAMPLES }, () => 0);
}

function formatSpeed(bytesPerSecond: number) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond < 1) {
    return "—";
  }
  return `${formatBytes(bytesPerSecond)}/s`;
}

function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}:${String(minutes % 60).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function isRemoval(progress: TransferProgress) {
  return progress.kind === "delete" || progress.kind === "recycle";
}

function indeterminate(progress: TransferProgress) {
  return progress.phase === "measuring" || (progress.kind === "recycle" && progress.phase !== "done" && !progress.fraction);
}

function etaText(progress: TransferProgress, averageSpeed: number) {
  if (progress.phase === "queued") {
    return "Waiting in queue";
  }
  if (progress.phase === "paused") {
    return "Paused";
  }
  if (progress.phase === "conflict") {
    return "Waiting for conflict choice";
  }
  if (progress.phase === "measuring") {
    return "Counting files";
  }
  if (progress.phase === "done") {
    if (progress.failed) {
      return progress.error || "Stopped before it finished";
    }
    if (progress.aborted) {
      return "Cancelled";
    }
    return "Finished";
  }
  if (isRemoval(progress)) return "";
  if (averageSpeed < 1024 || progress.bytesTotal <= progress.bytesDone) {
    return "";
  }
  const rawSeconds = (progress.bytesTotal - progress.bytesDone) / averageSpeed;
  const seconds = Math.max(1, Math.round(rawSeconds / 5) * 5);
  if (seconds < 2) {
    return "A few seconds left";
  }
  if (seconds < 60) {
    return `${Math.round(seconds)}s left`;
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min left`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} h ${rest} min left` : `${hours} h left`;
}

function statsLine(progress: TransferProgress) {
  if (progress.kind === "recycle" && progress.aborted) {
    return progress.failed ? "Check the Recycle Bin" : "No items left deleted";
  }
  if (progress.kind === "sevenZip" && !progress.bytesTotal) {
    return progress.phase === "measuring" ? "Scanning files" : "7-Zip";
  }
  if (progress.kind === "delete" && progress.phase === "measuring") return `${plural(progress.filesTotal, "item")} counted`;
  if (progress.kind === "delete" && progress.filesTotal > 0) {
    return `${formatCount(progress.filesDone)} of ${plural(progress.filesTotal, "item")} deleted`;
  }
  if (isRemoval(progress)) {
    return `${plural(progress.filesDone, "item")} ${progress.kind === "delete" ? "deleted" : "recycled"}`;
  }
  if (progress.phase === "measuring") {
    return progress.filesTotal > 0 ? `${formatBytes(progress.bytesTotal)} · ${plural(progress.filesTotal, "file")} counted` : "Counting files";
  }
  const amount = progress.bytesTotal > 0 ? `${formatBytes(progress.bytesDone)} of ${formatBytes(progress.bytesTotal)}` : formatBytes(progress.bytesDone);
  if (progress.filesTotal <= 0) {
    return amount;
  }
  return `${amount} · ${formatCount(progress.filesDone)} of ${plural(progress.filesTotal, "file")}`;
}

function titleOf(progress: TransferProgress) {
  if (progress.kind === "delete" && progress.phase === "measuring") return "Counting items to delete";
  if (isRemoval(progress)) {
    if (progress.aborted) return progress.failed ? "Some items could not be restored" : "Delete cancelled";
    if (progress.failed) return "Some items could not be removed";
    if (progress.phase === "done") return progress.kind === "delete" ? "Deleted" : "Recycled";
    return progress.kind === "delete" ? "Deleting permanently" : "Moving to Recycle Bin";
  }
  if (progress.phase === "queued") {
    return progress.kind === "copy" ? "Copy queued" : progress.kind === "move" ? "Move queued" : progress.kind === "extract" ? "Extract queued" : "Compress queued";
  }
  if (progress.phase === "paused") {
    return "Paused";
  }
  if (progress.phase === "conflict") {
    return "File conflict";
  }
  if (progress.phase === "measuring") {
    return "Preparing";
  }
  if (progress.phase === "done") {
    if (progress.failed) {
      return "Stopped";
    }
    if (progress.aborted) {
      return "Cancelled";
    }
    return progress.kind === "copy" ? "Copied" : progress.kind === "move" ? "Moved" : progress.kind === "extract" ? "Extracted" : "Compressed";
  }
  if (progress.kind === "sevenZip") return "Compressing with 7-Zip";
  return progress.kind === "copy" ? "Copying" : progress.kind === "move" ? "Moving" : progress.kind === "extract" ? "Extracting" : "Compressing";
}

function iconOf(progress: TransferProgress) {
  if (progress.phase === "done" && !progress.failed && !progress.aborted) {
    return Check;
  }
  if (isRemoval(progress)) return Trash2;
  if (progress.kind === "extract" || progress.kind === "compress" || progress.kind === "sevenZip") {
    return Archive;
  }
  return progress.kind === "copy" ? Copy : FolderInput;
}

function smoothLine(points: readonly (readonly [number, number])[]) {
  const first = points[0];
  if (!first) {
    return "";
  }
  let path = `M ${first[0].toFixed(2)} ${first[1].toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[Math.max(0, index - 1)] ?? points[index];
    const current = points[index];
    const next = points[index + 1];
    const after = points[Math.min(points.length - 1, index + 2)] ?? next;
    if (!previous || !current || !next || !after) {
      continue;
    }
    const c1x = current[0] + (next[0] - previous[0]) / 6;
    const c1y = Math.min(HEIGHT - PAD_Y, Math.max(PAD_Y, current[1] + (next[1] - previous[1]) / 6));
    const c2x = next[0] - (after[0] - current[0]) / 6;
    const c2y = Math.min(HEIGHT - PAD_Y, Math.max(PAD_Y, next[1] - (after[1] - current[1]) / 6));
    path += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${next[0].toFixed(2)} ${next[1].toFixed(2)}`;
  }
  return path;
}

function SpeedChart({ samples }: { samples: number[] }) {
  const geometry = useMemo(() => {
    const peak = Math.max(1, ...samples);
    const span = Math.max(1, samples.length - 1);
    const points = samples.map((value, index) => {
      const x = PAD_X + (index / span) * (WIDTH - PAD_X * 2);
      const y = HEIGHT - PAD_Y - (Math.max(0, value) / peak) * (HEIGHT - PAD_Y * 2);
      return [x, y] as const;
    });
    const line = smoothLine(points);
    const last = points[points.length - 1] ?? [PAD_X, HEIGHT - PAD_Y];
    const first = points[0] ?? [PAD_X, HEIGHT - PAD_Y];
    const area = `${line} L ${last[0].toFixed(2)} ${(HEIGHT - 1).toFixed(2)} L ${first[0].toFixed(2)} ${(HEIGHT - 1).toFixed(2)} Z`;
    return { peak, points, line, area, last };
  }, [samples]);
  const peakText = geometry.peak > 1 && Math.max(...samples) >= 1 ? formatSpeed(Math.max(...samples)) : "";

  return (
    <div id="progress-popup-chart-frame" className="relative mt-2 overflow-hidden rounded-lg bg-zinc-950/80">
      <svg id="progress-popup-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block h-[4.25rem] w-full" role="img" aria-label="Write speed">
        <defs id="progress-popup-chart-defs">
          <linearGradient id="progress-popup-chart-fill" x1="0" y1="0" x2="0" y2="1">
            <stop id="progress-popup-chart-fill-start" offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
            <stop id="progress-popup-chart-fill-end" offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((band) => {
          const y = PAD_Y + (1 - band) * (HEIGHT - PAD_Y * 2);
          return <line id={`progress-popup-chart-grid-${band}`} key={band} x1={PAD_X} x2={WIDTH - PAD_X} y1={y} y2={y} stroke="#3f3f46" strokeWidth="1" />;
        })}
        <path id="progress-popup-chart-area" d={geometry.area} fill="url(#progress-popup-chart-fill)" />
        <path id="progress-popup-chart-line" d={geometry.line} fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle id="progress-popup-chart-halo" cx={geometry.last[0]} cy={geometry.last[1]} r="5" fill="#38bdf8" opacity="0.25" />
        <circle id="progress-popup-chart-dot" cx={geometry.last[0]} cy={geometry.last[1]} r="2.4" fill="#e0f2fe" />
      </svg>
      <div id="progress-popup-chart-fade" className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-zinc-950 to-transparent" />
      <p id="progress-popup-peak" className="absolute top-1.5 right-2 text-[10px] text-zinc-500 tabular-nums">
        {peakText ? `Peak ${peakText}` : "Last 16 seconds"}
      </p>
    </div>
  );
}

/** Shared progress for file operations. */
export function ProgressPopup() {
  const [jobs, setJobs] = useState<Map<number, JobRecord>>(() => new Map());
  const [parallel, setParallel] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const revealTimers = useRef(new Map<number, number>());
  const hideTimers = useRef(new Map<number, number>());

  useEffect(() => {
    const stop = onTransferProgress((next) => {
      const clearReveal = () => {
        const timer = revealTimers.current.get(next.id);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          revealTimers.current.delete(next.id);
        }
      };
      const clearHide = () => {
        const timer = hideTimers.current.get(next.id);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          hideTimers.current.delete(next.id);
        }
      };

      if (next.phase !== "done") {
        clearHide();
      }

      setJobs((prev) => {
        const copy = new Map(prev);
        const existing = copy.get(next.id);
        if (next.phase === "done") {
          clearReveal();
          if (!existing?.visible) {
            copy.delete(next.id);
            return copy;
          }
          copy.set(next.id, { ...existing, progress: next, cancelling: false });
          clearHide();
          const hideTimer = window.setTimeout(() => {
            hideTimers.current.delete(next.id);
            setJobs((curr) => {
              const after = new Map(curr);
              after.delete(next.id);
              return after;
            });
          }, next.failed || next.aborted ? 2600 : 1600);
          hideTimers.current.set(next.id, hideTimer);
          return copy;
        }

        const record: JobRecord = existing
          ? { ...existing, progress: next }
          : { progress: next, samples: emptySamples(), started: Date.now(), visible: false, cancelling: false };
        copy.set(next.id, record);

        if (!record.visible && !revealTimers.current.has(next.id)) {
          const timer = window.setTimeout(() => {
            revealTimers.current.delete(next.id);
            setJobs((curr) => {
              const item = curr.get(next.id);
              if (!item) {
                return curr;
              }
              const nextMap = new Map(curr);
              nextMap.set(next.id, { ...item, visible: true });
              return nextMap;
            });
          }, REVEAL_MS);
          revealTimers.current.set(next.id, timer);
        }
        return copy;
      });
    });

    return () => {
      void stop.then((unlisten) => unlisten());
      for (const timer of revealTimers.current.values()) {
        window.clearTimeout(timer);
      }
      for (const timer of hideTimers.current.values()) {
        window.clearTimeout(timer);
      }
      revealTimers.current.clear();
      hideTimers.current.clear();
    };
  }, []);

  const visibleJobs = useMemo(
    () => Array.from(jobs.values()).filter((job) => job.visible).sort((a, b) => a.progress.id - b.progress.id),
    [jobs],
  );

  useEffect(() => {
    if (visibleJobs.length === 0) {
      setHidden(false);
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [visibleJobs.length]);

  const hasRunning = visibleJobs.some((job) => job.progress.phase === "running" && !isRemoval(job.progress));
  useEffect(() => {
    if (!hasRunning) {
      return;
    }
    const timer = window.setInterval(() => {
      setJobs((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [id, record] of next.entries()) {
          if (record.progress.phase === "running" && !isRemoval(record.progress)) {
            changed = true;
            next.set(id, { ...record, samples: record.samples.slice(1).concat(record.progress.bytesPerSecond) });
          }
        }
        return changed ? next : prev;
      });
    }, SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [hasRunning]);

  if (visibleJobs.length === 0) {
    return null;
  }

  const primary = visibleJobs.find((job) => job.progress.phase === "running" || job.progress.phase === "conflict" || job.progress.phase === "paused") ?? visibleJobs[0];
  const secondary = visibleJobs.filter((job) => job.progress.id !== primary.progress.id);
  const progress = primary.progress;
  const measuring = indeterminate(progress);
  const removal = isRemoval(progress);
  const running = progress.phase !== "done";
  const isPaused = progress.phase === "paused" || progress.paused === true;
  const ratio = progress.bytesTotal > 0 ? progress.bytesDone / progress.bytesTotal : progress.fraction;
  const percent = progress.aborted ? 0 : removal && !running && !progress.failed ? 100 : Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  const averageSpeed = primary.samples.reduce((total, sample) => total + sample, 0) / primary.samples.length;
  const eta = etaText(progress, averageSpeed);
  const Icon = iconOf(progress);

  const cancel = (id: number) => {
    const mark = (cancelling: boolean) => setJobs((prev) => {
      const job = prev.get(id);
      if (!job || job.progress.phase === "done") return prev;
      return new Map(prev).set(id, { ...job, cancelling });
    });
    mark(true);
    void cancelTransferJob(id).catch(() => mark(false));
  };

  const toggleParallel = () => {
    const next = !parallel;
    setParallel(next);
    void setTransferParallel(next);
  };

  if (hidden) {
    const failed = progress.phase === "done" && progress.failed;
    const finished = progress.phase === "done" && !progress.failed && !progress.aborted;
    const summary = visibleJobs.length > 1 ? `${visibleJobs.length} tasks` : titleOf(progress);
    return (
      <aside
        id="progress-popup-minimized"
        role="status"
        aria-live="polite"
        aria-label={`${summary} ${measuring ? "" : `${percent}%`}`.trim()}
        className="fixed right-4 bottom-4 z-30 overflow-hidden rounded-full border border-zinc-700/90 bg-zinc-900/95 shadow-xl shadow-black/50 backdrop-blur-md select-none"
      >
        <button
          id="progress-popup-show"
          type="button"
          title={`${titleOf(progress)} — ${statsLine(progress)}${eta ? ` · ${eta}` : ""} (click to show)`}
          aria-label="Show progress dialog"
          onClick={() => setHidden(false)}
          className="relative flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-zinc-800/80"
        >
          <span
            id="progress-popup-minimized-icon"
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded-full",
              failed
                ? "bg-red-500/15 text-red-400"
                : isPaused
                  ? "bg-amber-500/15 text-amber-300"
                  : finished
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-sky-500/15 text-sky-300",
            )}
          >
            {measuring ? (
              <Loader2 id="progress-popup-minimized-spinner" className="size-3 animate-spin" aria-hidden="true" />
            ) : isPaused ? (
              <Pause id="progress-popup-minimized-pause-icon" className="size-3" aria-hidden="true" />
            ) : (
              <Icon id="progress-popup-minimized-glyph" className="size-3" aria-hidden="true" />
            )}
          </span>
          <span id="progress-popup-minimized-label" className="font-medium text-zinc-100">
            {summary}
          </span>
          <span id="progress-popup-minimized-percent" className="font-semibold text-sky-300 tabular-nums">
            {measuring ? "…" : `${percent}%`}
          </span>
          {!measuring && !isPaused && running && progress.bytesPerSecond >= 1 ? (
            <span id="progress-popup-minimized-speed" className="text-[11px] text-zinc-400 tabular-nums">
              {formatSpeed(progress.bytesPerSecond)}
            </span>
          ) : null}
          <ChevronUp id="progress-popup-show-icon" className="size-3.5 text-zinc-400" aria-hidden="true" />
          <span id="progress-popup-minimized-bar" className="pointer-events-none absolute right-0 bottom-0 left-0 h-0.5 bg-zinc-800">
            {measuring ? (
              <span id="progress-popup-minimized-bar-fill" className="block h-full w-full animate-pulse bg-sky-500/50" />
            ) : (
              <span
                id="progress-popup-minimized-bar-fill"
                className={cn(
                  "block h-full transition-[width] duration-300",
                  failed ? "bg-red-400" : isPaused ? "bg-amber-400" : finished ? "bg-emerald-400" : "bg-sky-400",
                )}
                style={{ width: `${percent}%` }}
              />
            )}
          </span>
        </button>
      </aside>
    );
  }

  return (
    <aside id="progress-popup" role="status" aria-live="polite" aria-label={titleOf(progress)} className="fixed right-4 bottom-4 z-30 w-[23rem] overflow-hidden rounded-xl border border-zinc-700/90 bg-zinc-900/95 shadow-2xl shadow-black/50 backdrop-blur-md select-none">
      <div id="progress-popup-accent" className="h-0.5 bg-gradient-to-r from-sky-400 via-sky-500/30 to-transparent" />
      <div id="progress-popup-body" className="px-3.5 pt-3 pb-3.5">
        <div id="progress-popup-queue-bar" className="mb-2 flex items-center justify-between text-[11px] text-zinc-400">
          <span id="progress-popup-queue-count" className="flex items-center gap-1">
            <Layers id="progress-popup-queue-icon" className="size-3 text-sky-400" aria-hidden="true" />
            {visibleJobs.length === 1 ? "Progress" : `${visibleJobs.length} active / queued`}
          </span>
          <div id="progress-popup-queue-actions" className="flex items-center gap-1">
            {!removal && <button
              id="progress-popup-parallel-toggle"
              type="button"
              title={parallel ? "Running up to 3 transfers in parallel" : "Running transfers sequentially in a queue"}
              onClick={toggleParallel}
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                parallel ? "bg-sky-500/20 text-sky-300" : "bg-zinc-800 text-zinc-400 hover:text-zinc-200",
              )}
            >
              {parallel ? "Parallel" : "Queued"}
            </button>}
            <button
              id="progress-popup-hide"
              type="button"
              title="Hide progress dialog"
              aria-label="Hide progress dialog"
              onClick={() => setHidden(true)}
              className="rounded p-0.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
            >
              <ChevronDown id="progress-popup-hide-icon" className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div id="progress-popup-header" className="flex items-start gap-2.5">
          <div id="progress-popup-icon" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
            {measuring ? <Loader2 id="progress-popup-spinner" className="h-4 w-4 animate-spin" /> : <Icon id="progress-popup-glyph" className="h-4 w-4" />}
          </div>
          <div id="progress-popup-heading" className="min-w-0 flex-1">
            <h2 id="progress-popup-title" className="truncate text-sm font-medium text-zinc-100">
              {titleOf(progress)}
            </h2>
            <p id="progress-popup-dest" title={progress.dest} className="truncate text-xs text-zinc-400">
              {nameOf(progress.dest) || progress.dest}
            </p>
          </div>
          <div id="progress-popup-meter" className="shrink-0 text-right">
            <p id="progress-popup-percent" className="text-lg leading-none font-semibold text-sky-300 tabular-nums">
              {measuring ? "…" : `${percent}%`}
            </p>
            <p id="progress-popup-elapsed" className="mt-1 text-[11px] text-zinc-500 tabular-nums">
              {formatElapsed(now - primary.started)}
            </p>
          </div>
        </div>

        {!removal && <>
          <div id="progress-popup-speed-row" className="mt-2.5 flex items-end justify-between gap-3">
            <div id="progress-popup-speed-block">
              <p id="progress-popup-speed-label" className="text-[10px] tracking-wide text-zinc-500 uppercase">
                {measuring ? "Counted" : progress.kind === "sevenZip" ? "Estimated speed" : "Speed"}
              </p>
              <p id="progress-popup-speed" className="text-xl leading-none font-semibold text-zinc-50 tabular-nums">
                {measuring ? (progress.bytesTotal > 0 ? formatBytes(progress.bytesTotal) : "—") : isPaused ? "Paused" : formatSpeed(progress.bytesPerSecond)}
              </p>
            </div>
          </div>
          <SpeedChart samples={primary.samples} />
        </>}
        <div id="progress-popup-bar" className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          {measuring ? (
            <div id="progress-popup-bar-fill" className="h-full w-full animate-pulse bg-sky-500/50" />
          ) : (
            <div
              id="progress-popup-bar-fill"
              className={cn(
                "h-full rounded-full transition-[width] duration-300",
                isPaused ? "bg-amber-400" : "bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.65)]",
              )}
              style={{ width: `${percent}%` }}
            />
          )}
        </div>
        <p id="progress-popup-current" title={progress.current} className="mt-2 truncate text-xs text-zinc-400">
          {progress.current || (measuring ? "Counting files" : "Starting")}
        </p>
        <div id="progress-popup-footer" className="mt-2.5 flex items-center justify-between gap-2">
          <div id="progress-popup-stats" className="min-w-0">
            <p id="progress-popup-bytes" className="truncate text-xs text-zinc-300 tabular-nums">
              {statsLine(progress)}
            </p>
            {eta ? (
              <p id="progress-popup-eta" title={eta} className="line-clamp-3 break-all text-[11px] text-zinc-500 tabular-nums">
                {eta}
              </p>
            ) : null}
          </div>
          {running && progress.kind !== "delete" ? (
            <div id="progress-popup-controls" className="flex shrink-0 items-center gap-1">
              {!removal && progress.kind !== "sevenZip" && (progress.phase === "running" || progress.phase === "paused") ? (
                <Button
                  id="progress-popup-pause"
                  variant="outline"
                  size="sm"
                  title={isPaused ? "Resume" : "Pause"}
                  onClick={() => void (isPaused ? resumeTransfer(progress.id) : pauseTransfer(progress.id))}
                >
                  {isPaused ? <Play id="progress-popup-pause-icon" className="size-3.5" aria-hidden="true" /> : <Pause id="progress-popup-pause-icon" className="size-3.5" aria-hidden="true" />}
                </Button>
              ) : null}
              <Button
                id="progress-popup-cancel"
                variant="outline"
                size="sm"
                disabled={primary.cancelling}
                title={removal ? "Cancel and restore recycled items" : "Cancel"}
                onClick={() => cancel(progress.id)}
              >
                {primary.cancelling ? "Cancelling" : "Cancel"}
              </Button>
            </div>
          ) : null}
        </div>

        {secondary.length > 0 ? (
          <div id="progress-popup-secondary" className="mt-3 flex max-h-36 flex-col gap-1.5 overflow-y-auto border-t border-zinc-800 pt-2.5">
            {secondary.map((job) => {
              const p = job.progress;
              const pct = Math.round(Math.min(1, Math.max(0, p.bytesTotal > 0 ? p.bytesDone / p.bytesTotal : p.fraction)) * 100);
              const paused = p.phase === "paused" || p.paused;
              return (
                <div id={`progress-job-${p.id}`} key={p.id} className="rounded-md border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5">
                  <div id={`progress-job-${p.id}-head`} className="flex items-center gap-2 text-xs">
                    <span id={`progress-job-${p.id}-title`} className="min-w-0 flex-1 truncate font-medium text-zinc-200">
                      {titleOf(p)} · {nameOf(p.dest) || p.dest}
                    </span>
                    <span id={`progress-job-${p.id}-pct`} className="shrink-0 text-[11px] text-zinc-400 tabular-nums">
                      {isRemoval(p) ? statsLine(p) : `${pct}%`}
                    </span>
                    {!isRemoval(p) && p.kind !== "sevenZip" && (p.phase === "running" || p.phase === "paused") ? (
                      <button
                        id={`progress-job-${p.id}-pause`}
                        type="button"
                        title={paused ? "Resume" : "Pause"}
                        onClick={() => void (paused ? resumeTransfer(p.id) : pauseTransfer(p.id))}
                        className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                      >
                        {paused ? <Play id={`progress-job-${p.id}-pause-icon`} className="size-3" /> : <Pause id={`progress-job-${p.id}-pause-icon`} className="size-3" />}
                      </button>
                    ) : null}
                    {p.kind !== "delete" && p.phase !== "done" ? (
                      <button
                        id={`progress-job-${p.id}-cancel`}
                        type="button"
                        title={isRemoval(p) ? "Cancel and restore recycled items" : "Cancel"}
                        disabled={job.cancelling}
                        onClick={() => cancel(p.id)}
                        className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
                      >
                        <X id={`progress-job-${p.id}-cancel-icon`} className="size-3" />
                      </button>
                    ) : null}
                  </div>
                  <div id={`progress-job-${p.id}-bar`} className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
                    <div id={`progress-job-${p.id}-fill`} className="h-full bg-sky-400" style={{ width: `${p.aborted ? 0 : indeterminate(p) || (isRemoval(p) && p.phase === "done" && !p.failed) ? 100 : pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
