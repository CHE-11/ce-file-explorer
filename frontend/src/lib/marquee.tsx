import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

/** A rectangle in the scroll container's content coordinates (includes scroll offset). */
export type MarqueeRect = { left: number; top: number; right: number; bottom: number };

export type MarqueeOverlay = { left: number; top: number; width: number; height: number };

const DRAG_THRESHOLD = 4;
const SCROLL_EDGE = 28;

type Options = {
  /** Paths whose boxes intersect the content-space rectangle. */
  hitTest: (rect: MarqueeRect) => string[];
  /** Fired once, when the pointer has moved far enough to be a drag. */
  onStart: (additive: boolean) => void;
  onChange: (paths: string[], additive: boolean, focusPath: string | null, committed: boolean) => void;
  /** Escape restores the selection from before the drag. */
  onCancel: () => void;
};

/**
 * Rubber-band selection. The left button starts it on empty space in
 * `containerRef` (not on a `[data-select-item]` or `[data-marquee-ignore]`
 * element). The middle button starts it on a file too, so a drag can select
 * without picking the file up. The rectangle is anchored in scroll content,
 * so it stays on the same items while the view auto-scrolls.
 */
export function useMarqueeSelect(containerRef: RefObject<HTMLElement | null>, options: Options) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const finishRef = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const [overlay, setOverlay] = useState<MarqueeOverlay | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      finishRef.current?.();
    };
  }, []);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }
    const stopAutoScroll = (event: MouseEvent) => {
      if (event.button !== 1 || blocked(element, event.target, event.clientX, event.clientY, true)) {
        return;
      }
      event.preventDefault();
    };
    element.addEventListener("mousedown", stopAutoScroll, true);
    return () => element.removeEventListener("mousedown", stopAutoScroll, true);
  }, [containerRef]);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const middle = event.button === 1;
    if (event.button !== 0 && !middle) {
      return;
    }
    const container = containerRef.current;
    if (!container || blocked(container, event.target, event.clientX, event.clientY, middle)) {
      return;
    }
    if (middle) {
      event.preventDefault();
    }

    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const boundsAtStart = container.getBoundingClientRect();
    const originX = startX - boundsAtStart.left + container.scrollLeft;
    const originY = startY - boundsAtStart.top + container.scrollTop;
    let lastX = startX;
    let lastY = startY;
    let active = false;
    let ended = false;
    let frame = 0;

    const publish = (draw: boolean) => {
      const el = containerRef.current;
      if (!el || !alive.current) {
        return;
      }
      const bounds = el.getBoundingClientRect();
      const x = lastX - bounds.left + el.scrollLeft;
      const y = lastY - bounds.top + el.scrollTop;
      const content: MarqueeRect = {
        left: Math.min(originX, x),
        top: Math.min(originY, y),
        right: Math.max(originX, x),
        bottom: Math.max(originY, y),
      };
      if (draw) {
        const screenLeft = bounds.left + content.left - el.scrollLeft;
        const screenTop = bounds.top + content.top - el.scrollTop;
        const screenRight = bounds.left + content.right - el.scrollLeft;
        const screenBottom = bounds.top + content.bottom - el.scrollTop;
        const viewRight = bounds.left + el.clientWidth;
        const viewBottom = bounds.top + el.clientHeight;
        const left = Math.max(screenLeft, bounds.left);
        const top = Math.max(screenTop, bounds.top);
        const right = Math.min(screenRight, viewRight);
        const bottom = Math.min(screenBottom, viewBottom);
        setOverlay(
          right > left && bottom > top
            ? { left: Math.round(left), top: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) }
            : null,
        );
      }
      const hitTest = optionsRef.current.hitTest;
      const under = hitTest({ left: x, top: y, right: x + 1, bottom: y + 1 });
      optionsRef.current.onChange(hitTest(content), additive, under[0] ?? null, !draw);
    };

    const scrollTick = () => {
      frame = 0;
      if (ended || !active) {
        return;
      }
      const el = containerRef.current;
      if (!el) {
        return;
      }
      const bounds = el.getBoundingClientRect();
      let delta = 0;
      if (lastY < bounds.top + SCROLL_EDGE) {
        delta = -Math.max(2, Math.round((SCROLL_EDGE - (lastY - bounds.top)) * 0.35));
      } else if (lastY > bounds.bottom - SCROLL_EDGE) {
        delta = Math.max(2, Math.round((SCROLL_EDGE - (bounds.bottom - lastY)) * 0.35));
      }
      if (delta !== 0) {
        const before = el.scrollTop;
        el.scrollTop = before + delta;
        if (el.scrollTop !== before) {
          publish(true);
        }
      }
      frame = window.requestAnimationFrame(scrollTick);
    };

    const finish = (cancel: boolean) => {
      if (ended) {
        return;
      }
      ended = true;
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("keydown", onKey, true);
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
      document.body.classList.remove("select-none");
      finishRef.current = null;
      if (!alive.current) {
        return;
      }
      if (!active) {
        return;
      }
      setOverlay(null);
      if (cancel) {
        optionsRef.current.onCancel();
        return;
      }
      publish(false);
      const swallow = (click: MouseEvent) => {
        if (click.button !== (middle ? 1 : 0)) {
          return;
        }
        click.preventDefault();
        click.stopPropagation();
        window.removeEventListener("click", swallow, true);
        window.removeEventListener("auxclick", swallow, true);
      };
      window.addEventListener(middle ? "auxclick" : "click", swallow, true);
      window.setTimeout(() => {
        window.removeEventListener("click", swallow, true);
        window.removeEventListener("auxclick", swallow, true);
      }, 100);
    };

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId || ended) {
        return;
      }
      lastX = move.clientX;
      lastY = move.clientY;
      if (!active) {
        if (Math.hypot(lastX - startX, lastY - startY) < DRAG_THRESHOLD) {
          return;
        }
        active = true;
        document.body.classList.add("select-none");
        optionsRef.current.onStart(additive);
        frame = window.requestAnimationFrame(scrollTick);
      }
      move.preventDefault();
      publish(true);
    };

    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) {
        return;
      }
      finish(false);
    };

    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || !active) {
        return;
      }
      key.preventDefault();
      key.stopPropagation();
      finish(true);
    };

    finishRef.current = () => finish(true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("keydown", onKey, true);
    container.focus({ preventScroll: true });
  };

  return { onPointerDown, overlay };
}

export function MarqueeBox({ id, box }: { id: string; box: MarqueeOverlay | null }) {
  if (!box) {
    return null;
  }
  return (
    <div
      id={id}
      aria-hidden="true"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      className="pointer-events-none fixed z-30 border border-sky-400 bg-sky-400/25"
    />
  );
}

function blocked(container: HTMLElement, target: EventTarget | null, clientX: number, clientY: number, allowOnItems: boolean) {
  const selector = allowOnItems ? "[data-marquee-ignore], input, textarea" : "[data-select-item], [data-marquee-ignore], input, textarea";
  if (!(target instanceof Element) || target.closest(selector)) {
    return true;
  }
  const bounds = container.getBoundingClientRect();
  return clientX - bounds.left > container.clientWidth || clientY - bounds.top > container.clientHeight;
}
