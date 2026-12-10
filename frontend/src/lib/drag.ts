import { useSyncExternalStore } from "react";
import type { DragOutEffect } from "../../../types/explorer";
import { dragFilesOut } from "./fs-client";
import { cachedIcon } from "./icons";
import { isArchiveVirtualPath, isInside, parentPath, samePath, volumeOf } from "./paths";

/**
 * Drag and drop inside the window runs on pointer events, because WebView2 hands
 * HTML drag events to the native file drop handler. Drop targets are marked in the
 * DOM with `data-drop-path` (a folder) or `data-drop-favorites` (a favorite group id).
 */

export type DropTarget =
  | { kind: "folder"; path: string; element: HTMLElement }
  | { kind: "favorites"; groupId: string; index: number; element: HTMLElement }
  | { kind: "recycle"; element: HTMLElement }
  | { kind: "basket"; element: HTMLElement }
  | { kind: "groupOrder"; index: number; element: HTMLElement };

export type AliasDrag = {
  groupId: string;
  itemId: string;
  /** Index of the alias in its group when the drag started. */
  index: number;
};

export type GroupDrag = {
  groupId: string;
  /** Index of the group in the saved list when the drag started. */
  index: number;
  name: string;
};

export type DragSession = {
  paths: string[];
  /** The folder the items came from. */
  source: string | null;
  /** Only folders can become favorites. */
  folders: boolean;
  /** Set while reordering a sidebar alias. A drop moves that alias instead of adding one. */
  alias: AliasDrag | null;
  /** Set while reordering a sidebar group. */
  group: GroupDrag | null;
  iconKey: string | null;
  /** A sidebar icon id, drawn in place of the shell icon while the drag stays in the window. */
  glyph: string | null;
  x: number;
  y: number;
  target: DropTarget | null;
  copy: boolean;
};

export type { DragOutEffect };

export type DropRequest = {
  paths: string[];
  target: DropTarget;
  copy: boolean;
};

let session: DragSession | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDragSession() {
  return useSyncExternalStore(subscribe, () => session);
}

export function isDragging() {
  return session !== null;
}

/** Copy or move, the way File Explorer picks: Ctrl copies, Shift moves, otherwise same drive moves. */
export function dropCopies(paths: string[], destination: string, ctrl: boolean, shift: boolean) {
  if (ctrl) {
    return true;
  }
  if (shift) {
    return false;
  }
  const volume = volumeOf(destination);
  return paths.some((path) => volumeOf(path) !== volume);
}

/** Finds the drop target under a point, or null when dropping there would do nothing. */
export function dropTargetAt(x: number, y: number, paths: string[], folders: boolean, alias?: AliasDrag | null, group?: GroupDrag | null): DropTarget | null {
  const element = document.elementFromPoint(x, y);
  if (group && element instanceof Element) {
    return groupTargetAt(element, y, group);
  }
  if (alias && element instanceof Element) {
    return aliasTargetAt(element, y, alias);
  }
  const marked = element instanceof Element ? element.closest<HTMLElement>("[data-drop-path], [data-drop-favorites], [data-drop-recycle], [data-drop-basket]") : null;
  if (!marked) {
    return null;
  }
  if (marked.dataset.dropBasket !== undefined) {
    if (paths.length === 0 || paths.some(isArchiveVirtualPath)) {
      return null;
    }
    return { kind: "basket", element: marked };
  }
  if (marked.dataset.dropRecycle !== undefined) {
    if (paths.some(isArchiveVirtualPath)) {
      return null;
    }
    return paths.length > 0 ? { kind: "recycle", element: marked } : null;
  }
  const groupId = marked.dataset.dropFavorites;
  if (groupId !== undefined) {
    if (!folders || paths.length === 0) {
      return null;
    }
    const raw = marked.dataset.dropFavoritesIndex;
    const index = raw === undefined ? 0 : Number(raw);
    const at = Number.isFinite(index) ? index : 0;
    const slot = document.getElementById(`nav-group-${groupId}-insert-${at}`);
    return { kind: "favorites", groupId, index: at, element: slot ?? marked };
  }
  const path = marked.dataset.dropPath;
  if (!path) {
    return null;
  }
  if (paths.some((source) => isInside(path, source))) {
    return null;
  }
  return { kind: "folder", path, element: marked };
}

/** Where a dragged sidebar alias would land. The gaps beside the alias itself are not targets. */
function aliasTargetAt(element: Element, y: number, alias: AliasDrag): DropTarget | null {
  const slot = element.closest<HTMLElement>("[data-drop-favorites-index]");
  const slotGroup = slot?.dataset.dropFavorites;
  if (slot && slotGroup !== undefined) {
    return aliasSlot(slotGroup, favoriteIndex(slot), alias, slot);
  }
  const row = element.closest<HTMLElement>("[data-alias-index]");
  const rowGroup = row?.dataset.aliasGroup;
  if (!row || rowGroup === undefined || row.dataset.aliasIndex === undefined) {
    return null;
  }
  const index = Number(row.dataset.aliasIndex);
  if (!Number.isFinite(index)) {
    return null;
  }
  const rect = row.getBoundingClientRect();
  const at = index + (y >= rect.top + rect.height / 2 ? 1 : 0);
  return aliasSlot(rowGroup, at, alias, row);
}

function favoriteIndex(marked: HTMLElement) {
  const raw = marked.dataset.dropFavoritesIndex;
  const index = raw === undefined ? 0 : Number(raw);
  return Number.isFinite(index) ? index : 0;
}

/** Where a dragged sidebar group would land. The gaps beside the group itself are not targets. */
function groupTargetAt(element: Element, y: number, drag: GroupDrag): DropTarget | null {
  const hit = element.closest<HTMLElement>("[data-sidebar-group-index]");
  const end = element.closest("#nav-groups-end");
  let at: number | null = null;
  if (hit?.dataset.sidebarGroupIndex !== undefined) {
    const index = Number(hit.dataset.sidebarGroupIndex);
    if (!Number.isFinite(index)) {
      return null;
    }
    const rect = hit.getBoundingClientRect();
    at = index + (y >= rect.top + rect.height / 2 ? 1 : 0);
  } else if (end) {
    const blocks = document.querySelectorAll<HTMLElement>("#nav-scroll [data-sidebar-group-index]");
    const last = blocks[blocks.length - 1];
    const lastIndex = last ? Number(last.dataset.sidebarGroupIndex) : NaN;
    at = Number.isFinite(lastIndex) ? lastIndex + 1 : null;
  }
  if (at === null) {
    return null;
  }
  if (at === drag.index || at === drag.index + 1) {
    return null;
  }
  const next = document.querySelector<HTMLElement>(`#nav-scroll [data-sidebar-group-index="${at}"]`);
  const host = next ?? document.getElementById("nav-groups-end");
  if (!host) {
    return null;
  }
  return { kind: "groupOrder", index: at, element: host };
}

function aliasSlot(groupId: string, at: number, alias: AliasDrag, fallback: HTMLElement): DropTarget | null {
  if (alias.groupId === groupId && (at === alias.index || at === alias.index + 1)) {
    return null;
  }
  const slot = document.getElementById(`nav-group-${groupId}-insert-${at}`);
  const header = document.getElementById(`nav-group-${groupId}-header`);
  return { kind: "favorites", groupId, index: at, element: slot ?? header ?? fallback };
}

/** True when every item already sits in `folder`, so a move there is a no-op. */
export function alreadyIn(paths: string[], folder: string) {
  if (paths.some(isArchiveVirtualPath)) {
    return false;
  }
  return paths.every((path) => {
    const parent = parentPath(path);
    return parent !== null && samePath(parent, folder);
  });
}

let highlighted: HTMLElement | null = null;

export function highlightTarget(element: HTMLElement | null) {
  if (highlighted === element) {
    return;
  }
  highlighted?.classList.remove("drop-target", "drop-insert");
  highlighted = element;
  if (highlighted) {
    const insert = highlighted.hasAttribute("data-drop-favorites-index") || highlighted.hasAttribute("data-group-insert");
    highlighted.classList.add(insert ? "drop-insert" : "drop-target");
  }
}

const DRAG_THRESHOLD = 5;

type BeginOptions = {
  paths: string[];
  source: string | null;
  folders: boolean;
  iconKey: string | null;
  /** A sidebar icon id for the in-window drag badge. */
  glyph?: string | null;
  /** Reorder this sidebar alias. Leaving the window cancels instead of starting a native file drag. */
  alias?: AliasDrag;
  /** Reorder this sidebar group. Leaving the window cancels instead of starting a native file drag. */
  group?: GroupDrag;
  onDrop: (request: DropRequest) => void;
  /** The shell finished a drag that left the window. `move` means the originals are gone. */
  onDraggedOut?: (effect: DragOutEffect) => void;
};

/**
 * Call from pointerdown. Nothing happens until the pointer moves a few pixels.
 * Leaving the window hands the files to Windows so they can land on the desktop or in another program.
 */
export function beginPointerDrag(event: Pick<PointerEvent, "button" | "clientX" | "clientY" | "pointerId">, options: BeginOptions) {
  if (event.button !== 0 || (options.paths.length === 0 && !options.group)) {
    return;
  }
  const startX = event.clientX;
  const startY = event.clientY;
  const pointerId = event.pointerId;
  let started = false;
  let handedOff = false;

  const finish = () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("keydown", onKey, true);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    highlightTarget(null);
    document.body.style.cursor = "";
    if (session) {
      session = null;
      emit();
    }
  };

  const handOff = () => {
    if (handedOff || !started) {
      return;
    }
    handedOff = true;
    if (options.alias || options.group) {
      finish();
      suppressNextClick();
      return;
    }
    const paths = options.paths.filter((path) => path.length > 0 && !isArchiveVirtualPath(path));
    if (paths.length === 0) {
      finish();
      suppressNextClick();
      return;
    }
    const icon = dragIcon(paths.length, options.iconKey);
    try {
      if (document.documentElement.hasPointerCapture(pointerId)) {
        document.documentElement.releasePointerCapture(pointerId);
      }
    } catch {
      // The pointer was never captured. The shell drag still starts.
    }
    finish();
    const releaseClicks = holdClicks();
    void dragFilesOut(paths, icon)
      .then((result) => options.onDraggedOut?.(result.effect))
      .catch(() => undefined)
      .finally(() => {
        window.setTimeout(releaseClicks, 80);
      });
  };

  const update = (moveEvent: PointerEvent) => {
    const target = dropTargetAt(moveEvent.clientX, moveEvent.clientY, options.paths, options.folders, options.alias, options.group);
    const valid = target && (target.kind !== "folder" || !alreadyIn(options.paths, target.path) || moveEvent.ctrlKey) ? target : null;
    highlightTarget(valid?.element ?? null);
    const copy = valid?.kind === "folder" ? dropCopies(options.paths, valid.path, moveEvent.ctrlKey, moveEvent.shiftKey) : false;
    session = {
      paths: options.paths,
      source: options.source,
      folders: options.folders,
      alias: options.alias ?? null,
      group: options.group ?? null,
      iconKey: options.iconKey,
      glyph: options.glyph ?? null,
      x: moveEvent.clientX,
      y: moveEvent.clientY,
      target: valid,
      copy,
    };
    emit();
  };

  const onMove = (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== pointerId) {
      return;
    }
    if (!started) {
      if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < DRAG_THRESHOLD) {
        return;
      }
      started = true;
      document.body.style.cursor = "grabbing";
      window.getSelection()?.removeAllRanges();
      // Keep receiving moves after the cursor leaves, so the coordinates can go outside the page.
      try {
        document.documentElement.setPointerCapture(pointerId);
      } catch {
        // pointerleave still reports the exit when capture is unavailable.
      }
    }
    if (pointerOutside(moveEvent)) {
      handOff();
      return;
    }
    update(moveEvent);
  };

  const onLeave = (leaveEvent: PointerEvent) => {
    if (leaveEvent.pointerId !== pointerId) {
      return;
    }
    handOff();
  };

  const onUp = (upEvent: PointerEvent) => {
    if (upEvent.pointerId !== pointerId) {
      return;
    }
    const current = session;
    const moved = started;
    finish();
    if (!moved) {
      return;
    }
    // A drag that started on a button must not also activate it.
    suppressNextClick();
    if (!current?.target) {
      return;
    }
    upEvent.preventDefault();
    upEvent.stopPropagation();
    options.onDrop({ paths: current.paths, target: current.target, copy: current.copy });
  };

  const onCancel = () => finish();
  const onKey = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      const moved = started;
      finish();
      if (moved) {
        suppressNextClick();
      }
    }
  };

  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("keydown", onKey, true);
  document.documentElement.addEventListener("pointerleave", onLeave);
}

/** True once the cursor has left the window, including when the page clamps client coordinates. */
function pointerOutside(event: Pick<PointerEvent, "clientX" | "clientY" | "screenX" | "screenY">) {
  if (event.clientX < 0 || event.clientY < 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) {
    return true;
  }
  const width = window.outerWidth;
  const height = window.outerHeight;
  if (width <= 0 || height <= 0) {
    return false;
  }
  // A few pixels of slack, so a rounding difference at the frame does not start a shell drag
  // while the cursor is still over a row at the edge of the page.
  const slop = 8;
  const left = window.screenX;
  const top = window.screenY;
  return event.screenX < left - slop || event.screenY < top - slop || event.screenX >= left + width + slop || event.screenY >= top + height + slop;
}

/** The click that follows a drop should not select or open the row under the cursor. */
function suppressNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, true), 50);
}

/** Swallows clicks until the caller releases them. A shell drag outlasts one click event. */
function holdClicks() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, true);
  return () => window.removeEventListener("click", swallow, true);
}

/** A PNG for the native drag: the first item's icon with a count badge. */
function dragIcon(count: number, key: string | null) {
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 48;
  const context = canvas.getContext("2d");
  if (!context) {
    return canvas.toDataURL("image/png");
  }
  const icon = key ? cachedIcon(key) : null;
  const finishBadge = () => {
    if (count > 1) {
      context.fillStyle = "#0ea5e9";
      context.beginPath();
      context.arc(36, 36, 11, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#ffffff";
      context.font = "bold 12px Segoe UI, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(count > 99 ? "99+" : String(count), 36, 37);
    }
  };
  if (icon) {
    const image = new Image();
    image.src = icon;
    if (image.complete) {
      context.drawImage(image, 4, 4, 32, 32);
    }
  } else {
    context.fillStyle = "#a1a1aa";
    context.fillRect(8, 6, 26, 32);
  }
  finishBadge();
  return canvas.toDataURL("image/png");
}
