import { Image as ImageIcon, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ImageFormat } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { useExplorerActions } from "../../lib/explorer-actions";
import { useExplorer } from "../../lib/explorer-store";
import { plural } from "../../lib/format";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

type ResizeMode = "none" | "scale" | "bounds";

const FORMATS: { id: ImageFormat; label: string }[] = [
  { id: "keep", label: "Keep format" },
  { id: "webp", label: "WebP" },
  { id: "png", label: "PNG" },
  { id: "jpg", label: "JPG" },
];

export function ImageConvertDialog() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const request = state.imageConvert;
  const paths = request?.paths ?? [];

  const [format, setFormat] = useState<ImageFormat>("webp");
  const [quality, setQuality] = useState(88);
  const [resizeMode, setResizeMode] = useState<ResizeMode>("none");
  const [scalePercent, setScalePercent] = useState(50);
  const [maxWidth, setMaxWidth] = useState("1920");
  const [maxHeight, setMaxHeight] = useState("1080");
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (request) {
      setFormat(request.initialFormat ?? "webp");
      setResizeMode(request.initialFormat === "keep" ? "scale" : "none");
      setOverwrite(false);
      setBusy(false);
    }
  }, [request]);

  const close = () => {
    if (!busy) {
      dispatch({ type: "imageConvert", request: null });
    }
  };

  const apply = async () => {
    if (paths.length === 0 || busy) {
      return;
    }
    setBusy(true);
    try {
      const parsedW = Number.parseInt(maxWidth, 10);
      const parsedH = Number.parseInt(maxHeight, 10);
      await actions.convertImages({
        paths,
        format,
        quality: format === "jpg" ? quality : null,
        scalePercent: resizeMode === "scale" ? scalePercent : null,
        maxWidth: resizeMode === "bounds" && Number.isFinite(parsedW) && parsedW > 0 ? parsedW : null,
        maxHeight: resizeMode === "bounds" && Number.isFinite(parsedH) && parsedH > 0 ? parsedH : null,
        overwrite,
      });
      dispatch({ type: "imageConvert", request: null });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="image-convert-dialog"
      title={`Convert & Resize (${plural(paths.length, "image")})`}
      open={request !== null}
      onClose={close}
      onEnter={() => void apply()}
      panelClassName="max-w-lg"
      headerActions={
        <Button id="image-convert-close" variant="ghost" size="sm" aria-label="Close" onClick={close}>
          <X id="image-convert-close-icon" className="size-4" aria-hidden="true" />
        </Button>
      }
    >
      <div id="image-convert-body" className="flex flex-col gap-4 text-sm">
        <div id="image-convert-format-section" className="flex flex-col gap-1.5">
          <span id="image-convert-format-label" className="text-xs font-medium text-zinc-400">
            Output format
          </span>
          <div id="image-convert-format-grid" className="grid grid-cols-4 gap-1.5">
            {FORMATS.map((option) => (
              <button
                id={`image-convert-format-${option.id}`}
                key={option.id}
                type="button"
                onClick={() => setFormat(option.id)}
                className={cn(
                  "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors",
                  format === option.id
                    ? "border-sky-500 bg-sky-500/15 text-sky-300"
                    : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {format === "jpg" ? (
          <div id="image-convert-quality-section" className="flex flex-col gap-1.5">
            <div id="image-convert-quality-head" className="flex items-center justify-between text-xs">
              <span id="image-convert-quality-label" className="font-medium text-zinc-400">
                JPEG quality
              </span>
              <span id="image-convert-quality-value" className="tabular-nums text-zinc-200">
                {quality}%
              </span>
            </div>
            <input
              id="image-convert-quality-range"
              type="range"
              min={10}
              max={100}
              value={quality}
              onChange={(event) => setQuality(Number(event.target.value))}
              className="accent-sky-400"
            />
          </div>
        ) : null}

        <div id="image-convert-resize-section" className="flex flex-col gap-2">
          <span id="image-convert-resize-label" className="text-xs font-medium text-zinc-400">
            Resize
          </span>
          <div id="image-convert-resize-modes" className="grid grid-cols-3 gap-1.5">
            {[
              { id: "none" as const, label: "Original size" },
              { id: "scale" as const, label: "Scale %" },
              { id: "bounds" as const, label: "Max dimensions" },
            ].map((mode) => (
              <button
                id={`image-convert-resize-${mode.id}`}
                key={mode.id}
                type="button"
                onClick={() => setResizeMode(mode.id)}
                className={cn(
                  "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors",
                  resizeMode === mode.id
                    ? "border-sky-500 bg-sky-500/15 text-sky-300"
                    : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {resizeMode === "scale" ? (
            <div id="image-convert-scale-controls" className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-950 p-2">
              {[25, 50, 75, 150, 200].map((pct) => (
                <button
                  id={`image-convert-scale-${pct}`}
                  key={pct}
                  type="button"
                  onClick={() => setScalePercent(pct)}
                  className={cn(
                    "rounded px-2 py-0.5 text-xs tabular-nums",
                    scalePercent === pct ? "bg-sky-500/20 text-sky-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200",
                  )}
                >
                  {pct}%
                </button>
              ))}
              <input
                id="image-convert-scale-input"
                type="number"
                min={1}
                max={400}
                value={scalePercent}
                onChange={(event) => setScalePercent(Math.max(1, Math.min(400, Number(event.target.value) || 100)))}
                className="ml-auto h-7 w-20 rounded border border-zinc-700 bg-zinc-900 px-2 text-right text-xs text-zinc-100 tabular-nums outline-none focus:border-sky-500"
              />
            </div>
          ) : null}

          {resizeMode === "bounds" ? (
            <div id="image-convert-bounds-controls" className="grid grid-cols-2 gap-2 rounded-md border border-zinc-800 bg-zinc-950 p-2">
              <label id="image-convert-max-w-label" className="flex flex-col gap-1 text-xs text-zinc-400">
                Max width (px)
                <input
                  id="image-convert-max-w"
                  type="number"
                  min={1}
                  value={maxWidth}
                  onChange={(event) => setMaxWidth(event.target.value)}
                  className="h-7 rounded border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100 tabular-nums outline-none focus:border-sky-500"
                />
              </label>
              <label id="image-convert-max-h-label" className="flex flex-col gap-1 text-xs text-zinc-400">
                Max height (px)
                <input
                  id="image-convert-max-h"
                  type="number"
                  min={1}
                  value={maxHeight}
                  onChange={(event) => setMaxHeight(event.target.value)}
                  className="h-7 rounded border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100 tabular-nums outline-none focus:border-sky-500"
                />
              </label>
            </div>
          ) : null}
        </div>

        <label id="image-convert-overwrite-label" className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
          <input
            id="image-convert-overwrite"
            type="checkbox"
            checked={overwrite}
            onChange={(event) => setOverwrite(event.target.checked)}
            className="accent-sky-500"
          />
          Overwrite original files instead of creating copies
        </label>

        <div id="image-convert-actions" className="flex items-center justify-end gap-2 border-t border-zinc-800 pt-3">
          <Button id="image-convert-cancel" variant="ghost" size="sm" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button id="image-convert-apply" variant="primary" size="sm" disabled={busy} onClick={() => void apply()}>
            {busy ? <Loader2 id="image-convert-busy-icon" className="size-3.5 animate-spin" aria-hidden="true" /> : <ImageIcon id="image-convert-go-icon" className="size-3.5" aria-hidden="true" />}
            {busy ? "Processing…" : "Convert"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
