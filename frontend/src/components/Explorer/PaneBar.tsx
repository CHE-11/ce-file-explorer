import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type PointerEvent } from "react";
import { cn } from "../../lib/cn";

type PaneBarProps = {
  id: string;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  onDragStart: () => void;
  onDrag: (delta: number) => void;
  onDragEnd: () => void;
  onReset: () => void;
  onCollapseLeft: () => void;
  onCollapseRight: () => void;
};

/** The bar between two panes. Drag it to resize. The chevrons hide or show the pane on that side. */
export function PaneBar({ id, leftCollapsed, rightCollapsed, onDragStart, onDrag, onDragEnd, onReset, onCollapseLeft, onCollapseRight }: PaneBarProps) {
  const start = useRef<{ pointer: number; at: number } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { pointer: event.pointerId, at: event.clientX };
    onDragStart();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current?.pointer !== event.pointerId) {
      return;
    }
    onDrag(event.clientX - start.current.at);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current?.pointer !== event.pointerId) {
      return;
    }
    start.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onDragEnd();
  };

  return (
    <div id={id} className="relative w-2.5 shrink-0">
      <div
        id={`${id}-drag`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panes"
        title="Drag to resize panes. Double-click to reset."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onDoubleClick={onReset}
        className="absolute inset-0 cursor-col-resize touch-none"
      >
        <span id={`${id}-grip`} className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-zinc-800" />
      </div>
      <div id={`${id}-controls`} className="pointer-events-none absolute top-1/2 left-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-md bg-zinc-900 py-1 shadow-sm ring-1 ring-zinc-800">
        <button
          id={`${id}-collapse-left`}
          type="button"
          title={leftCollapsed ? "Show left pane" : "Hide left pane"}
          aria-label={leftCollapsed ? "Show left pane" : "Hide left pane"}
          aria-pressed={leftCollapsed}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={onCollapseLeft}
          className={cn(
            "pointer-events-auto flex size-4 items-center justify-center rounded-sm text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100",
            leftCollapsed && "text-sky-300",
          )}
        >
          {leftCollapsed ? (
            <ChevronRight id={`${id}-collapse-left-icon`} className="size-3" aria-hidden="true" />
          ) : (
            <ChevronLeft id={`${id}-collapse-left-icon`} className="size-3" aria-hidden="true" />
          )}
        </button>
        <div
          id={`${id}-handle`}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize panes"
          title="Drag to resize panes. Double-click to reset."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onDoubleClick={onReset}
          className="pointer-events-auto relative z-10 grid cursor-col-resize grid-cols-2 gap-[3px] px-0.5 py-1 touch-none"
        >
          {Array.from({ length: 6 }, (_, index) => (
            <span id={`${id}-handle-dot-${index}`} key={index} className="size-[3px] rounded-full bg-zinc-400" />
          ))}
        </div>
        <button
          id={`${id}-collapse-right`}
          type="button"
          title={rightCollapsed ? "Show right pane" : "Hide right pane"}
          aria-label={rightCollapsed ? "Show right pane" : "Hide right pane"}
          aria-pressed={rightCollapsed}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={onCollapseRight}
          className={cn(
            "pointer-events-auto flex size-4 items-center justify-center rounded-sm text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100",
            rightCollapsed && "text-sky-300",
          )}
        >
          {rightCollapsed ? (
            <ChevronLeft id={`${id}-collapse-right-icon`} className="size-3" aria-hidden="true" />
          ) : (
            <ChevronRight id={`${id}-collapse-right-icon`} className="size-3" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}
