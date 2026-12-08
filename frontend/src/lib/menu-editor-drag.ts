import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { ContextMenuEntry } from "../../../types/app";

/** A row already in the menu, or a new row dragged in from the Available column. */
export type MenuDragPayload = { kind: "row"; id: string } | { kind: "new"; make: () => ContextMenuEntry };

export type MenuDragState = {
  payload: MenuDragPayload;
  label: string;
  x: number;
  y: number;
  /** Insert before this row of the list, or null when the pointer is outside the list. */
  index: number | null;
};

const THRESHOLD = 4;
const EDGE = 36;

/**
 * Pointer drag for the menu editor. HTML drag events become native file drops in WebView2,
 * so this tracks the pointer itself. Rows in the drop list carry `data-menu-row`.
 */
export function useMenuDrag(listRef: RefObject<HTMLElement | null>, onDrop: (payload: MenuDragPayload, index: number) => void) {
  const [drag, setDrag] = useState<MenuDragState | null>(null);
  const suppressClick = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  const dropRef = useRef(onDrop);

  useEffect(() => {
    dropRef.current = onDrop;
  }, [onDrop]);

  useEffect(() => () => cleanup.current?.(), []);

  const indexAt = useCallback(
    (x: number, y: number) => {
      const list = listRef.current;
      if (!list) {
        return null;
      }
      const rect = list.getBoundingClientRect();
      if (x < rect.left - 12 || x > rect.right + 12 || y < rect.top - 12 || y > rect.bottom + 12) {
        return null;
      }
      const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-menu-row]"));
      for (let index = 0; index < rows.length; index += 1) {
        const box = rows[index].getBoundingClientRect();
        if (y < box.top + box.height / 2) {
          return index;
        }
      }
      return rows.length;
    },
    [listRef],
  );

  const begin = useCallback(
    (event: ReactPointerEvent<HTMLElement>, payload: MenuDragPayload, label: string) => {
      if (event.button !== 0) {
        return;
      }
      cleanup.current?.();
      const origin = event.currentTarget;
      const startX = event.clientX;
      const startY = event.clientY;
      let active = false;
      let last: MenuDragState | null = null;
      origin.setPointerCapture?.(event.pointerId);

      const scrollList = (y: number) => {
        const list = listRef.current;
        if (!list) {
          return;
        }
        const rect = list.getBoundingClientRect();
        if (y < rect.top + EDGE) {
          list.scrollTop -= Math.ceil((rect.top + EDGE - y) / 3);
        } else if (y > rect.bottom - EDGE) {
          list.scrollTop += Math.ceil((y - (rect.bottom - EDGE)) / 3);
        }
      };

      const onMove = (move: PointerEvent) => {
        if (!active) {
          if (Math.abs(move.clientX - startX) < THRESHOLD && Math.abs(move.clientY - startY) < THRESHOLD) {
            return;
          }
          active = true;
          document.body.style.cursor = "grabbing";
        }
        move.preventDefault();
        scrollList(move.clientY);
        last = { payload, label, x: move.clientX, y: move.clientY, index: indexAt(move.clientX, move.clientY) };
        setDrag(last);
      };
      const finish = (commit: boolean) => {
        if (active) {
          suppressClick.current = true;
          window.setTimeout(() => {
            suppressClick.current = false;
          }, 0);
          if (commit && last && last.index !== null) {
            dropRef.current(payload, last.index);
          }
        }
        cleanup.current?.();
      };
      const onUp = () => finish(true);
      const onCancel = () => finish(false);
      const onKey = (key: KeyboardEvent) => {
        if (key.key === "Escape" && active) {
          key.preventDefault();
          key.stopPropagation();
          finish(false);
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey, true);
      cleanup.current = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey, true);
        document.body.style.cursor = "";
        cleanup.current = null;
        setDrag(null);
      };
    },
    [indexAt, listRef],
  );

  /** True right after a drag, so the click that ends it does not also add or select. */
  const consumeClick = useCallback(() => suppressClick.current, []);

  return { drag, begin, consumeClick };
}
