import { Check, Copy, FolderInput, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TransferProgress } from "../../../../types/explorer";
import { cancelTransfer, onTransferProgress } from "../../lib/fs-client";
import { formatBytes, formatCount, plural } from "../../lib/format";
import { nameOf } from "../../lib/paths";
import { Button } from "../Button";

const SAMPLES = 64;
const SAMPLE_MS = 250;
const REVEAL_MS = 350;
const WIDTH = 320;
const HEIGHT = 78;
const PAD_X = 2;
const PAD_Y = 8;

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

function etaText(progress: TransferProgress) {
  if (progress.phase === "measuring") {
    return "Counting files";
  }
  if (progress.phase === "done") {
    if (progress.failed) {
      return "Stopped before it finished";
    }
    if (progress.aborted) {
      return "Cancelled";
    }
    return "Finished";
  }
  if (progress.bytesPerSecond < 1024 || progress.bytesTotal <= progress.bytesDone) {
    return "";
  }
  const seconds = (progress.bytesTotal - progress.bytesDone) / progress.bytesPerSecond;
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
  if (progress.phase === "measuring") {
    return "Preparing";
  }
  if (progress.phase === "done") {
    if (progress.failed) {
      return "Stopped";
    }
    if (progress.aborted) {
      return progress.kind === "copy" ? "Copy cancelled" : "Move cancelled";
    }
    return progress.kind === "copy" ? "Copied" : "Moved";
  }
  return progress.kind === "copy" ? "Copying" : "Moving";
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
    <div id="transfer-popup-chart-frame" className="relative mt-2 overflow-hidden rounded-lg bg-zinc-950/80">
      <svg id="transfer-popup-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block h-[4.75rem] w-full" role="img" aria-label="Write speed">
        <defs id="transfer-popup-chart-defs">
          <linearGradient id="transfer-popup-chart-fill" x1="0" y1="0" x2="0" y2="1">
            <stop id="transfer-popup-chart-fill-start" offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
            <stop id="transfer-popup-chart-fill-end" offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((band) => {
          const y = PAD_Y + (1 - band) * (HEIGHT - PAD_Y * 2);
          return <line id={`transfer-popup-chart-grid-${band}`} key={band} x1={PAD_X} x2={WIDTH - PAD_X} y1={y} y2={y} stroke="#3f3f46" strokeWidth="1" />;
        })}
        <path id="transfer-popup-chart-area" d={geometry.area} fill="url(#transfer-popup-chart-fill)" />
        <path id="transfer-popup-chart-line" d={geometry.line} fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle id="transfer-popup-chart-halo" cx={geometry.last[0]} cy={geometry.last[1]} r="5" fill="#38bdf8" opacity="0.25" />
        <circle id="transfer-popup-chart-dot" cx={geometry.last[0]} cy={geometry.last[1]} r="2.4" fill="#e0f2fe" />
      </svg>
      <div id="transfer-popup-chart-fade" className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-zinc-950 to-transparent" />
      <p id="transfer-popup-peak" className="absolute top-1.5 right-2 text-[10px] text-zinc-500 tabular-nums">
        {peakText ? `Peak ${peakText}` : "Last 16 seconds"}
      </p>
    </div>
  );
}

/** Floating copy and move progress, with write speed over the last 16 seconds. */
export function TransferPopup() {
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [visible, setVisible] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [samples, setSamples] = useState<number[]>(emptySamples);
  const [now, setNow] = useState(() => Date.now());
  const started = useRef(Date.now());
  const speed = useRef(0);
  const job = useRef(0);
  const visibleRef = useRef(false);
  const revealTimer = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    const stop = onTransferProgress((next) => {
      speed.current = next.bytesPerSecond;
      if (hideTimer.current !== null && next.phase !== "done") {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
      if (next.phase !== "done" && next.id !== job.current) {
        job.current = next.id;
        started.current = Date.now();
        setSamples(emptySamples());
        setCancelling(false);
      }
      if (next.phase === "done") {
        job.current = next.id;
        if (revealTimer.current !== null) {
          window.clearTimeout(revealTimer.current);
          revealTimer.current = null;
        }
        if (!visibleRef.current) {
          setProgress(null);
          return;
        }
        setProgress(next);
        setCancelling(false);
        hideTimer.current = window.setTimeout(() => {
          hideTimer.current = null;
          visibleRef.current = false;
          setVisible(false);
          setProgress(null);
        }, next.failed || next.aborted ? 2400 : 1600);
        return;
      }
      setProgress(next);
      if (!visibleRef.current && revealTimer.current === null) {
        revealTimer.current = window.setTimeout(() => {
          revealTimer.current = null;
          visibleRef.current = true;
          setVisible(true);
        }, REVEAL_MS);
      }
    });
    return () => {
      void stop.then((unlisten) => unlisten());
      if (revealTimer.current !== null) {
        window.clearTimeout(revealTimer.current);
      }
      if (hideTimer.current !== null) {
        window.clearTimeout(hideTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [visible]);

  useEffect(() => {
    if (!visible || progress?.phase !== "running") {
      return;
    }
    const timer = window.setInterval(() => {
      setSamples((current) => current.slice(1).concat(speed.current));
    }, SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [visible, progress?.phase, progress?.id]);

  if (!visible || !progress) {
    return null;
  }

  const measuring = progress.phase === "measuring";
  const running = progress.phase !== "done";
  const ratio = progress.bytesTotal > 0 ? progress.bytesDone / progress.bytesTotal : progress.fraction;
  const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  const eta = etaText(progress);
  const Icon = progress.phase === "done" && !progress.failed && !progress.aborted ? Check : progress.kind === "copy" ? Copy : FolderInput;

  return (
    <aside id="transfer-popup" role="status" aria-live="polite" aria-label={titleOf(progress)} className="fixed right-4 bottom-4 z-30 w-[23rem] overflow-hidden rounded-xl border border-zinc-700/90 bg-zinc-900/95 shadow-2xl shadow-black/50 backdrop-blur-md select-none">
      <div id="transfer-popup-accent" className="h-0.5 bg-gradient-to-r from-sky-400 via-sky-500/30 to-transparent" />
      <div id="transfer-popup-body" className="px-3.5 pt-3 pb-3.5">
        <div id="transfer-popup-header" className="flex items-start gap-2.5">
          <div id="transfer-popup-icon" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
            {measuring ? <Loader2 id="transfer-popup-spinner" className="h-4 w-4 animate-spin" /> : <Icon id="transfer-popup-glyph" className="h-4 w-4" />}
          </div>
          <div id="transfer-popup-heading" className="min-w-0 flex-1">
            <h2 id="transfer-popup-title" className="truncate text-sm font-medium text-zinc-100">
              {titleOf(progress)}
            </h2>
            <p id="transfer-popup-dest" title={progress.dest} className="truncate text-xs text-zinc-400">
              {nameOf(progress.dest) || progress.dest}
            </p>
          </div>
          <div id="transfer-popup-meter" className="shrink-0 text-right">
            <p id="transfer-popup-percent" className="text-lg leading-none font-semibold text-sky-300 tabular-nums">
              {measuring ? "…" : `${percent}%`}
            </p>
            <p id="transfer-popup-elapsed" className="mt-1 text-[11px] text-zinc-500 tabular-nums">
              {formatElapsed(now - started.current)}
            </p>
          </div>
        </div>
        <div id="transfer-popup-speed-row" className="mt-3 flex items-end justify-between gap-3">
          <div id="transfer-popup-speed-block">
            <p id="transfer-popup-speed-label" className="text-[10px] tracking-wide text-zinc-500 uppercase">
              {measuring ? "Counted" : "Write speed"}
            </p>
            <p id="transfer-popup-speed" className="text-2xl leading-none font-semibold text-zinc-50 tabular-nums">
              {measuring ? (progress.bytesTotal > 0 ? formatBytes(progress.bytesTotal) : "—") : formatSpeed(progress.bytesPerSecond)}
            </p>
          </div>
        </div>
        <SpeedChart samples={samples} />
        <div id="transfer-popup-bar" className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          {measuring ? (
            <div id="transfer-popup-bar-fill" className="h-full w-full animate-pulse bg-sky-500/50" />
          ) : (
            <div
              id="transfer-popup-bar-fill"
              className="h-full rounded-full bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.65)] transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          )}
        </div>
        <p id="transfer-popup-current" title={progress.current} className="mt-2 truncate text-xs text-zinc-400">
          {progress.current || (measuring ? "Counting files" : "Starting")}
        </p>
        <div id="transfer-popup-footer" className="mt-2.5 flex items-center justify-between gap-3">
          <div id="transfer-popup-stats" className="min-w-0">
            <p id="transfer-popup-bytes" className="truncate text-xs text-zinc-300 tabular-nums">
              {statsLine(progress)}
            </p>
            {eta ? (
              <p id="transfer-popup-eta" className="text-[11px] text-zinc-500 tabular-nums">
                {eta}
              </p>
            ) : null}
          </div>
          {running ? (
            <Button
              id="transfer-popup-cancel"
              variant="outline"
              size="sm"
              disabled={cancelling}
              onClick={() => {
                setCancelling(true);
                void cancelTransfer();
              }}
            >
              {cancelling ? "Cancelling" : "Cancel"}
            </Button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
