import { useRef, type PointerEvent } from "react";
import { cn } from "../../lib/cn";

type SplitterProps = {
  id: string;
  label: string;
  /** `vertical` resizes columns. `horizontal` resizes the preview under a pane. */
  orientation?: "vertical" | "horizontal";
  /** Called with how far the pointer moved since the drag started, in CSS pixels. */
  onDrag: (delta: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onReset?: () => void;
  className?: string;
};

/** A bar between two regions that resizes them. */
export function Splitter({ id, label, orientation = "vertical", onDrag, onDragStart, onDragEnd, onReset, className }: SplitterProps) {
  const horizontal = orientation === "horizontal";
  const start = useRef<{ pointer: number; at: number } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { pointer: event.pointerId, at: horizontal ? event.clientY : event.clientX };
    onDragStart?.();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current?.pointer !== event.pointerId) {
      return;
    }
    const at = horizontal ? event.clientY : event.clientX;
    onDrag(at - start.current.at);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current?.pointer !== event.pointerId) {
      return;
    }
    start.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onDragEnd?.();
  };

  return (
    <div
      id={id}
      role="separator"
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-label={label}
      title={onReset ? `${label}. Double-click to reset.` : label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDoubleClick={onReset}
      className={cn(
        "group relative shrink-0 touch-none bg-zinc-900",
        horizontal ? "h-1 w-full cursor-row-resize before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']" : "w-1 cursor-col-resize",
        className,
      )}
    >
      <span
        id={`${id}-grip`}
        className={cn(
          "pointer-events-none absolute bg-zinc-800 group-hover:bg-sky-500",
          horizontal ? "inset-x-0 top-1/2 h-px -translate-y-1/2" : "inset-y-0 left-1/2 w-px -translate-x-1/2",
        )}
      />
    </div>
  );
}
