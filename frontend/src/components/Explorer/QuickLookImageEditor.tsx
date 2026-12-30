import { save } from "@tauri-apps/plugin-dialog";
import { Crop, FlipHorizontal, FlipVertical, RotateCcw, RotateCw, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { useExplorerActions } from "../../lib/explorer-actions";
import { nameOf, splitArchivePath } from "../../lib/paths";
import { Button } from "../Button";

// An applied crop, kept in the pixel coordinates of the frame it was applied to.
type Clip = { width: number; height: number; radius: number; matrix: DOMMatrix };
type Frame = { width: number; height: number; matrix: DOMMatrix; clips: Clip[] };
type Point = { x: number; y: number };
type Selection = Point & { width: number; height: number };
// x and y are fractions of the crop area. An edge handle leaves its 0.5 axis alone.
type Handle = Point & { id: string; kind: "edge" | "corner" | "radius" | "move"; className: string };
// Where a drag began and where the pointer is now. Without a handle, it draws a new area.
type Drag = { at: Point; to: Point; area: Selection; radius: number; handle?: Handle };
type Modifiers = { shiftKey: boolean; altKey: boolean };

const MIN_ZOOM = 0.1;
// Chromium leaves a canvas blank above these limits.
const MAX_CANVAS_SIDE = 65535;
const MAX_CANVAS_AREA = 2 ** 28;
// Later handles sit on top where they overlap.
const HANDLES: Handle[] = [
  { id: "n", x: 0.5, y: 0, kind: "edge", className: "h-2.5 w-full cursor-ns-resize" },
  { id: "s", x: 0.5, y: 1, kind: "edge", className: "h-2.5 w-full cursor-ns-resize" },
  { id: "w", x: 0, y: 0.5, kind: "edge", className: "h-full w-2.5 cursor-ew-resize" },
  { id: "e", x: 1, y: 0.5, kind: "edge", className: "h-full w-2.5 cursor-ew-resize" },
  { id: "nw", x: 0, y: 0, kind: "corner", className: "cursor-nwse-resize" },
  { id: "ne", x: 1, y: 0, kind: "corner", className: "cursor-nesw-resize" },
  { id: "sw", x: 0, y: 1, kind: "corner", className: "cursor-nesw-resize" },
  { id: "se", x: 1, y: 1, kind: "corner", className: "cursor-nwse-resize" },
  { id: "radius-nw", x: 0, y: 0, kind: "radius", className: "" },
  { id: "radius-ne", x: 1, y: 0, kind: "radius", className: "" },
  { id: "radius-sw", x: 0, y: 1, kind: "radius", className: "" },
  { id: "radius-se", x: 1, y: 1, kind: "radius", className: "" },
];
const MOVE: Handle = { id: "move", x: 0.5, y: 0.5, kind: "move", className: "" };
// Screen pixels between a square corner and its radius handle, so the two stay easy to tell apart.
const RADIUS_INSET = 16;

// Shift keeps the proportions. Alt resizes around the center. Dragging past the fixed side flips the area.
function resize(from: Selection, handle: Handle, dx: number, dy: number, { shiftKey, altKey }: Modifiers): Selection | null {
  const grow = altKey ? 2 : 1;
  let w = from.width + (handle.x * 2 - 1) * Math.round(dx) * grow;
  let h = from.height + (handle.y * 2 - 1) * Math.round(dy) * grow;
  if (shiftKey) {
    const scaleX = handle.x === 0.5 ? 0 : Math.abs(w / from.width);
    const scaleY = handle.y === 0.5 ? 0 : Math.abs(h / from.height);
    const scale = Math.max(scaleX, scaleY);
    w = (w < 0 ? -1 : 1) * Math.max(1, Math.round(from.width * scale));
    h = (h < 0 ? -1 : 1) * Math.max(1, Math.round(from.height * scale));
  }
  if (!w || !h) return null;
  const place = (start: number, size: number, side: number, next: number) => {
    if (altKey || side === 0.5) return Math.round(start + (size - Math.abs(next)) / 2);
    const fixed = side ? start : start + size;
    return (next > 0) === (side === 1) ? fixed : fixed - Math.abs(next);
  };
  return { x: place(from.x, from.width, handle.x, w), y: place(from.y, from.height, handle.y, h), width: Math.abs(w), height: Math.abs(h) };
}

// Compose in displayed pixel coordinates. History stores no extra copies of the bitmap.
function rotate({ width, height, matrix, clips }: Frame, clockwise: boolean): Frame {
  const turn = clockwise ? [0, 1, -1, 0, height, 0] : [0, -1, 1, 0, 0, width];
  return { width: height, height: width, matrix: new DOMMatrix(turn).multiply(matrix), clips };
}

function initialFrames(image: HTMLImageElement, rotation: number) {
  const frames: Frame[] = [{ width: image.naturalWidth, height: image.naturalHeight, matrix: new DOMMatrix(), clips: [] }];
  for (let angle = 0; angle < rotation; angle += 90) frames.push(rotate(frames.at(-1)!, true));
  return frames;
}

type Props = { image: HTMLImageElement; entry: FsEntry; rotation: number; onClose: () => void };

export function QuickLookImageEditor({ image, entry, rotation, onClose }: Props) {
  const actions = useExplorerActions();
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<Drag | null>(null);
  const [history, setHistory] = useState(() => initialFrames(image, rotation));
  const frame = history.at(-1)!;
  const { width, height, matrix, clips } = frame;
  const [cropping, setCropping] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [radiusInput, setRadiusInput] = useState(0);
  const [zoom, setZoom] = useState(1);
  // Without a selection, the crop covers the whole image. A selection may reach past it.
  const area = selection ?? { x: 0, y: 0, width, height };
  const maxRadius = Math.floor(Math.min(area.width, area.height) / 2);
  const radius = Math.min(radiusInput, maxRadius);
  const cropProblem = area.x >= width || area.y >= height || area.x + area.width <= 0 || area.y + area.height <= 0
    ? "Include part of the image"
    : Math.max(area.width, area.height) > MAX_CANVAS_SIDE || area.width * area.height > MAX_CANVAS_AREA
      ? "This area is too large"
      : "";
  const resized = area.x !== 0 || area.y !== 0 || area.width !== width || area.height !== height;
  const canApply = !cropProblem && (resized || radius > 0);
  // Cropping leaves a margin so the corners can be dragged past the image.
  const scale = cropping ? zoom * 0.8 : zoom;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [renderFailed, setRenderFailed] = useState(false);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    try {
      if (!ctx) throw new Error();
      ctx.reset();
      for (const clip of clips) {
        ctx.setTransform(matrix.multiply(clip.matrix.inverse()));
        ctx.beginPath();
        ctx.roundRect(0, 0, clip.width, clip.height, clip.radius);
        ctx.clip();
      }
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
    setRadiusInput(0);
    setCropping(false);
  }

  function update(frames: Frame[]) {
    setHistory(frames);
    setError("");
    setSaved("");
    endCrop();
  }

  function applyCrop() {
    if (!canApply) return;
    const { x, y, width, height } = area;
    const cropped = new DOMMatrix().translate(-x, -y).multiply(matrix);
    update([...history, {
      width, height, matrix: cropped,
      // Later crops can grow, so clip even square corners to keep removed pixels hidden.
      clips: [...clips, { width, height, radius, matrix: cropped }],
    }]);
  }

  function zoomBy(factor: number) {
    setZoom((value) => Math.max(MIN_ZOOM, Math.min(1, +(value * factor).toFixed(2))));
  }

  // Image pixels under the pointer. These can fall outside the image, but not outside the stage.
  function point(event: PointerEvent<HTMLDivElement>) {
    const stage = event.currentTarget.getBoundingClientRect();
    const rect = canvas.current!.getBoundingClientRect();
    const clientX = Math.max(stage.left, Math.min(stage.right, event.clientX));
    const clientY = Math.max(stage.top, Math.min(stage.bottom, event.clientY));
    return {
      x: (clientX - rect.left) * width / rect.width,
      y: (clientY - rect.top) * height / rect.height,
    };
  }

  function startSelect(event: PointerEvent<HTMLDivElement>) {
    if (!cropping || event.button !== 0 || !event.isPrimary) return;
    const target = event.target as HTMLElement;
    const handle = [...HANDLES, MOVE].find((item) => item.id === target.dataset.handle);
    // Capturing on the handle keeps its cursor for the whole drag.
    (handle ? target : event.currentTarget).setPointerCapture(event.pointerId);
    const at = point(event);
    start.current = { at, to: at, area, radius, handle };
    if (!handle) setSelection(null);
  }

  function select(event: PointerEvent<HTMLDivElement>) {
    const drag = start.current;
    if (!drag || !event.isPrimary) return;
    drag.to = point(event);
    applyDrag(drag, event);
  }

  function applyDrag(drag: Drag, modifiers: Modifiers) {
    const { at, to, area: from, handle } = drag;
    if (!handle) {
      const [x1, y1, x2, y2] = [at.x, at.y, to.x, to.y].map(Math.round);
      if (x1 === x2 || y1 === y2) return;
      setSelection({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) });
      return;
    }
    const dx = to.x - at.x;
    const dy = to.y - at.y;
    if (handle.kind === "move") {
      setSelection({ ...from, x: from.x + Math.round(dx), y: from.y + Math.round(dy) });
      return;
    }
    if (handle.kind === "radius") {
      const pixel = canvas.current!.getBoundingClientRect().width / width;
      // Handles meet in the middle near the full radius. From there, every direction leads back out.
      const inward = (delta: number, far: number, size: number) =>
        (size / 2 - drag.radius) * pixel < 10 ? -Math.abs(delta) : far ? -delta : delta;
      const moved = (inward(dx, handle.x, from.width) + inward(dy, handle.y, from.height)) / 2;
      const travel = maxRadius - RADIUS_INSET / pixel;
      if (travel <= 0) return;
      setRadiusInput(Math.max(0, Math.min(maxRadius, Math.round(drag.radius + moved * maxRadius / travel))));
      return;
    }
    const next = resize(from, handle, dx, dy, modifiers);
    if (next) setSelection(next);
  }

  function handlePosition({ kind, x, y }: Handle) {
    if (kind !== "radius") return { left: `${100 * x}%`, top: `${100 * y}%` };
    // Slides from the fixed inset to the center of the largest possible curve.
    const progress = maxRadius ? radius / maxRadius : 0;
    const place = (far: number, size: number) => {
      const inset = `${RADIUS_INSET * (1 - progress)}px + ${100 * progress * maxRadius / size}%`;
      return far ? `calc(100% - (${inset}))` : `calc(${inset})`;
    };
    return { left: place(x, area.width), top: place(y, area.height) };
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
      if (cropping && (key === "shift" || key === "alt")) {
        // Alt on its own would move focus to the window menu.
        if (key === "alt") event.preventDefault();
        if (start.current) applyDrag(start.current, event);
        return;
      }
      if (event.type === "keyup") return;
      if (event.isComposing || event.altKey) return;
      if (!event.ctrlKey && ["+", "=", "-", "0"].includes(key) && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        event.stopPropagation();
        if (key === "0") setZoom(1);
        else zoomBy(key === "-" ? 1 / 1.25 : 1.25);
        return;
      }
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
    window.addEventListener("keyup", handleKey, true);
    return () => {
      window.removeEventListener("keydown", handleKey, true);
      window.removeEventListener("keyup", handleKey, true);
    };
  });

  const tools = [
    ["left", "Rotate left (Shift+R)", RotateCcw, () => rotate(frame, false)],
    ["right", "Rotate right (R)", RotateCw, () => rotate(frame, true)],
    ["horizontal", "Flip horizontally", FlipHorizontal, () => ({
      width, height, clips, matrix: new DOMMatrix([-1, 0, 0, 1, width, 0]).multiply(matrix),
    })],
    ["vertical", "Flip vertically", FlipVertical, () => ({
      width, height, clips, matrix: new DOMMatrix([1, 0, 0, -1, 0, height]).multiply(matrix),
    })],
  ] as const;

  return (
    <>
      <div id="image-tools" inert={busy} className="flex flex-wrap items-center gap-1 border-b border-zinc-700 p-2">
        <span id="image-name" className="min-w-16 flex-1 truncate px-2 text-sm text-zinc-100">{entry.name}</span>
        {cropping ? (
          <>
            <span id="image-crop-help" className="px-2 text-xs text-zinc-300">
              {cropProblem || "Drag the box to resize it, or a dot to round the corners"}
            </span>
            <label id="image-radius-label" htmlFor="image-radius" className="text-xs text-zinc-300">Corner radius</label>
            <input id="image-radius" type="range" min={0} max={maxRadius} value={radius} disabled={maxRadius === 0}
              aria-valuetext={`${radius} pixels`} className="w-32 cursor-pointer accent-sky-400 disabled:opacity-40"
              onChange={(event) => setRadiusInput(event.currentTarget.valueAsNumber)} />
            <input id="image-radius-value" type="number" min={0} max={maxRadius} value={radius} disabled={maxRadius === 0}
              aria-label="Corner radius in pixels"
              className="h-7 w-16 rounded-md border border-zinc-700 bg-zinc-800 px-2 text-xs text-zinc-100 tabular-nums disabled:opacity-40"
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setRadiusInput(Math.max(0, Math.round(event.currentTarget.valueAsNumber || 0)))} />
            <span id="image-radius-unit" className="mr-1 text-xs text-zinc-400">px</span>
            <Button id="image-cancel" size="sm" onClick={endCrop}>Cancel</Button>
            <Button id="image-apply" size="sm" variant="primary" disabled={!canApply} onClick={applyCrop}>Apply crop</Button>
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
      <div id="image-stage"
        className={cn("checker-bg grid min-h-0 flex-1 place-items-center overflow-hidden [container-type:size]", cropping && "cursor-crosshair touch-none")}
        onWheel={(event) => { if (event.deltaY) zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15); }}
        onPointerDown={startSelect}
        onPointerMove={select}
        onPointerUp={select}
        onLostPointerCapture={() => { start.current = null; }}
      >
        <div id="image-frame" className="relative" style={{
          width: `calc(${scale} * min(100cqw, ${100 * width / height}cqh))`, aspectRatio: `${width}/${height}`,
        }}>
          <canvas id="image-canvas" ref={canvas} width={width} height={height} aria-label={entry.name} className="block h-full w-full" />
          {cropping && (
            <div id="image-selection" className="pointer-events-none absolute [container-type:size]"
              style={{ left: `${100 * area.x / width}%`, top: `${100 * area.y / height}%`,
                width: `${100 * area.width / width}%`, height: `${100 * area.height / height}%` }}>
              <div id="image-selection-shape" data-handle={MOVE.id}
                className={cn("absolute inset-0 shadow-[0_0_0_100vmax_#0009]", resized && "pointer-events-auto cursor-move")}
                style={{ borderRadius: `${100 * radius / area.width}% / ${100 * radius / area.height}%` }} />
              <div id="image-selection-outline" className="absolute inset-0 outline-2 -outline-offset-1 outline-sky-500" />
              {HANDLES.map((handle) => (
                <div id={`image-handle-${handle.id}`} key={handle.id} data-handle={handle.id}
                  title={handle.kind === "radius" ? "Corner radius" : "Shift keeps proportions. Alt resizes from the center."}
                  className={cn("pointer-events-auto absolute -translate-1/2 place-items-center", handle.className,
                    handle.kind === "corner" && "grid size-5",
                    // Too small a box leaves no room between the corners and the radius handles.
                    handle.kind === "radius" && "hidden size-5 cursor-pointer [@container_(min-width:64px)_and_(min-height:64px)]:grid")}
                  style={handlePosition(handle)}>
                  {handle.kind !== "edge" && (
                    <span id={`image-handle-${handle.id}-grip`}
                      className={cn("pointer-events-none size-2.5 border-[1.5px] border-sky-500 bg-white", handle.kind === "radius" && "rounded-full")} />
                  )}
                </div>
              ))}
              <span id="image-selection-size"
                className="absolute top-full left-1/2 mt-3 -translate-x-1/2 rounded-sm bg-sky-600 px-1.5 py-0.5 text-xs whitespace-nowrap text-white tabular-nums">
                {area.width} × {area.height}
              </span>
            </div>
          )}
        </div>
      </div>
      <div id="image-info" className="flex items-center gap-3 px-4 py-2 text-xs text-zinc-400">
        <span id="image-size" className="shrink-0 tabular-nums">{width} × {height} px</span>
        <div id="image-zoom" className="flex shrink-0 items-center">
          <Button id="image-zoom-out" size="xs" variant="ghost" title="Zoom out (-)" aria-label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => zoomBy(1 / 1.25)}>
            <ZoomOut id="image-zoom-out-icon" className="size-3.5" />
          </Button>
          <span id="image-zoom-value" className="w-11 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button id="image-zoom-in" size="xs" variant="ghost" title="Zoom in (+)" aria-label="Zoom in" disabled={zoom >= 1} onClick={() => zoomBy(1.25)}>
            <ZoomIn id="image-zoom-in-icon" className="size-3.5" />
          </Button>
        </div>
        {renderFailed || error ? (
          <span id="image-error" role="status" className="ml-auto text-red-300">{renderFailed ? "Unable to render this image." : error}</span>
        ) : (
          <span id="image-note" role="status" className="ml-auto truncate">{saved ? `Saved ${saved}` : "Exports a still PNG. The original stays unchanged."}</span>
        )}
      </div>
    </>
  );
}
