import { save } from "@tauri-apps/plugin-dialog";
import { Crop, FlipHorizontal, FlipVertical, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { useExplorerActions } from "../../lib/explorer-actions";
import { nameOf, splitArchivePath } from "../../lib/paths";
import { Button } from "../Button";

type Frame = { width: number; height: number; matrix: DOMMatrix };
type Point = { x: number; y: number };
type Selection = Point & { width: number; height: number };

// Compose in displayed pixel coordinates. History stores no extra copies of the bitmap.
function rotate({ width, height, matrix }: Frame, clockwise: boolean): Frame {
  const turn = clockwise ? [0, 1, -1, 0, height, 0] : [0, -1, 1, 0, 0, width];
  return { width: height, height: width, matrix: new DOMMatrix(turn).multiply(matrix) };
}

function initialFrames(image: HTMLImageElement, rotation: number) {
  const frames = [{ width: image.naturalWidth, height: image.naturalHeight, matrix: new DOMMatrix() }];
  for (let angle = 0; angle < rotation; angle += 90) frames.push(rotate(frames.at(-1)!, true));
  return frames;
}

type Props = { image: HTMLImageElement; entry: FsEntry; rotation: number; onClose: () => void };

export function QuickLookImageEditor({ image, entry, rotation, onClose }: Props) {
  const actions = useExplorerActions();
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<Point | null>(null);
  const [history, setHistory] = useState(() => initialFrames(image, rotation));
  const frame = history.at(-1)!;
  const { width, height, matrix } = frame;
  const [cropping, setCropping] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [renderFailed, setRenderFailed] = useState(false);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    try {
      if (!ctx) throw new Error();
      ctx.reset();
      ctx.setTransform(matrix);
      ctx.drawImage(image, 0, 0);
      setRenderFailed(false);
    } catch {
      setRenderFailed(true);
    }
  }, [image, frame]);

  function endCrop() {
    start.current = null;
    setSelection(null);
    setCropping(false);
  }

  function update(frames: Frame[]) {
    setHistory(frames);
    setError("");
    setSaved("");
    endCrop();
  }

  function applyCrop() {
    if (!selection) return;
    const { x, y, width, height } = selection;
    update([...history, { width, height, matrix: new DOMMatrix().translate(-x, -y).multiply(matrix) }]);
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(width, Math.round((event.clientX - rect.left) * width / rect.width))),
      y: Math.max(0, Math.min(height, Math.round((event.clientY - rect.top) * height / rect.height))),
    };
  }

  function select(event: PointerEvent<HTMLCanvasElement>) {
    const from = start.current;
    if (!from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const to = point(event);
    setSelection(from.x === to.x || from.y === to.y ? null : {
      x: Math.min(from.x, to.x), y: Math.min(from.y, to.y),
      width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y),
    });
  }

  async function saveCopy() {
    if (!canvas.current || busy || cropping || renderFailed) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const source = splitArchivePath(entry.path) ? entry.name : entry.path;
      const path = await save({
        defaultPath: source.replace(/\.[^.]+$/, "") + "-edited.png",
        filters: [{ name: "PNG image", extensions: ["png"] }],
      });
      if (!path) return;
      const pngBase64 = canvas.current.toDataURL("image/png").split(",")[1];
      if (!pngBase64) throw new Error("The image is too large to export.");
      await actions.saveImageCopy({ path, pngBase64 });
      setSaved(nameOf(path));
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if (event.isComposing || event.altKey) return;
      if (event.ctrlKey ? !["z", "s"].includes(key) : !["escape", "r", "enter"].includes(key)) return;
      if (key === "enter" && (!cropping || event.target instanceof HTMLButtonElement)) return;
      event.preventDefault();
      event.stopPropagation();
      if (busy || event.repeat) return;
      if (key === "escape") cropping ? endCrop() : onClose();
      else if (cropping) {
        if (key === "enter") applyCrop();
      } else if (key === "s") void saveCopy();
      else if (key === "z" && history.length > 1) update(history.slice(0, -1));
      else if (key === "r") update([...history, rotate(frame, !event.shiftKey)]);
    }
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  });

  const tools = [
    ["left", "Rotate left (Shift+R)", RotateCcw, () => rotate(frame, false)],
    ["right", "Rotate right (R)", RotateCw, () => rotate(frame, true)],
    ["horizontal", "Flip horizontally", FlipHorizontal, () => ({
      width, height, matrix: new DOMMatrix([-1, 0, 0, 1, width, 0]).multiply(matrix),
    })],
    ["vertical", "Flip vertically", FlipVertical, () => ({
      width, height, matrix: new DOMMatrix([1, 0, 0, -1, 0, height]).multiply(matrix),
    })],
  ] as const;

  return (
    <>
      <div id="image-tools" inert={busy} className="flex flex-wrap items-center gap-1 border-b border-zinc-700 p-2">
        <span id="image-name" className="min-w-16 flex-1 truncate px-2 text-sm text-zinc-100">{entry.name}</span>
        {cropping ? (
          <>
            <span id="image-crop-help" className="px-2 text-xs text-zinc-300">
              {selection ? `${selection.width} × ${selection.height} px` : "Drag across the image to select an area"}
            </span>
            <Button id="image-cancel" size="sm" onClick={endCrop}>Cancel</Button>
            <Button id="image-apply" size="sm" variant="primary" disabled={!selection} onClick={applyCrop}>Apply crop</Button>
          </>
        ) : (
          <>
            <Button id="image-crop" size="sm" variant="outline" disabled={renderFailed} onClick={() => setCropping(true)}>
              <Crop id="image-crop-icon" className="size-4" /> Crop
            </Button>
            {tools.map(([id, label, Icon, transform]) => (
              <Button id={`image-${id}`} key={id} size="sm" variant="ghost" title={label} aria-label={label}
                onClick={() => update([...history, transform()])}>
                <Icon id={`image-${id}-icon`} className="size-4" />
              </Button>
            ))}
            <Button id="image-undo" size="sm" variant="ghost" title="Undo (Ctrl+Z)" disabled={history.length === 1}
              onClick={() => update(history.slice(0, -1))}><Undo2 id="image-undo-icon" className="size-4" />Undo</Button>
            <Button id="image-reset" size="sm" variant="ghost" disabled={history.length === 1} onClick={() => update([history[0]])}>Reset</Button>
            <Button id="image-save" size="sm" variant="primary" disabled={renderFailed} onClick={() => void saveCopy()}>
              {busy ? "Saving…" : "Save PNG copy"}
            </Button>
            <Button id="image-close" size="sm" onClick={onClose}>{history.length > 1 && !saved ? "Discard edits" : "Back"}</Button>
          </>
        )}
      </div>
      <div id="image-stage" className="checker-bg grid min-h-0 flex-1 place-items-center overflow-hidden [container-type:size]">
        <div id="image-frame" className="relative overflow-hidden" style={{
          width: `min(100cqw, ${100 * width / height}cqh)`, aspectRatio: `${width}/${height}`,
        }}>
          <canvas id="image-canvas" ref={canvas} width={width} height={height} aria-label={entry.name}
            className={cropping ? "block h-full w-full cursor-crosshair touch-none" : "block h-full w-full"}
            onPointerDown={(event) => {
              if (!cropping || event.button !== 0 || !event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              start.current = point(event);
              setSelection(null);
            }}
            onPointerMove={select}
            onPointerUp={select}
            onLostPointerCapture={() => { start.current = null; }}
          />
          {selection && (
            <div id="image-selection" className="pointer-events-none absolute ring-1 ring-white ring-inset shadow-[0_0_0_100vmax_#0009]"
              style={{ left: `${100 * selection.x / width}%`, top: `${100 * selection.y / height}%`,
                width: `${100 * selection.width / width}%`, height: `${100 * selection.height / height}%` }} />
          )}
        </div>
      </div>
      <div id="image-info" role="status" className="flex justify-between gap-3 px-4 py-2 text-xs text-zinc-400">
        <span id="image-size" className="shrink-0 tabular-nums">{width} × {height} px</span>
        {renderFailed || error ? (
          <span id="image-error" className="text-red-300">{renderFailed ? "Unable to render this image." : error}</span>
        ) : (
          <span id="image-note" className="truncate">{saved ? `Saved ${saved}` : "Exports a still PNG. The original stays unchanged."}</span>
        )}
      </div>
    </>
  );
}
