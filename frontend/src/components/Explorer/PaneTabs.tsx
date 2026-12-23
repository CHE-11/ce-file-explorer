import { FolderSearch, Monitor, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PaneState, PaneTab } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { tabLabel } from "../../lib/explorer-store";
import { FileIcon } from "./FileIcon";

type PaneTabsProps = {
  idPrefix: string;
  paneIndex: number;
  pane: PaneState;
  active: boolean;
  onActivate: (tabId: string) => void;
  onCloseTabs: (tabIds: string[], replace?: boolean) => void;
  onCloseAll: () => void;
  /** When on, a double-click on the tab closes it. */
  closeOnDoubleClick: boolean;
  onNew: () => void;
  onMove: (from: number, to: number) => void;
  onTransfer: (fromPane: number, from: number, toPane: number, to: number) => void;
};

type TabHit = { pane: number; index: number; onStrip: boolean };

/** The tab or pane under the pointer, used while dragging a tab to another column. */
function tabDropTarget(x: number, y: number): TabHit | null {
  const elements = document.elementsFromPoint(x, y);
  for (const element of elements) {
    if (!(element instanceof HTMLElement)) {
      continue;
    }
    const tab = element.closest<HTMLElement>("[data-tab-index]");
    if (tab?.dataset.tabPane !== undefined && tab.dataset.tabIndex !== undefined) {
      return { pane: Number(tab.dataset.tabPane), index: Number(tab.dataset.tabIndex), onStrip: true };
    }
    const strip = element.closest<HTMLElement>("[data-tab-strip]");
    if (strip?.dataset.tabPane !== undefined) {
      return { pane: Number(strip.dataset.tabPane), index: strip.querySelectorAll("[data-tab-index]").length, onStrip: true };
    }
  }
  for (const element of elements) {
    if (!(element instanceof HTMLElement)) {
      continue;
    }
    const section = element.closest<HTMLElement>("section[id^='pane-']");
    const match = section?.id.match(/^pane-(\d+)$/);
    if (!match || !section) {
      continue;
    }
    const strip = section.querySelector<HTMLElement>("[data-tab-strip]");
    return { pane: Number(match[1]), index: strip ? strip.querySelectorAll("[data-tab-index]").length : 0, onStrip: false };
  }
  return null;
}

let dropPane: number | null = null;
const dropListeners = new Set<(pane: number | null) => void>();

function setTabDrop(pane: number | null) {
  if (dropPane === pane) {
    return;
  }
  dropPane = pane;
  for (const listener of dropListeners) {
    listener(pane);
  }
}

type TabGhost = {
  tab: PaneTab;
  label: string;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
};

function useTabDropPane() {
  const [pane, setPane] = useState<number | null>(dropPane);
  useEffect(() => {
    dropListeners.add(setPane);
    return () => {
      dropListeners.delete(setPane);
    };
  }, []);
  return pane;
}

function TabIcon({ id, tab }: { id: string; tab: PaneTab }) {
  if (tab.kind === "this-pc") {
    return <Monitor id={id} className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />;
  }
  if (tab.kind === "search") {
    return <FolderSearch id={id} className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />;
  }
  if (tab.kind === "recycle-bin") {
    return <Trash2 id={id} className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />;
  }
  return <FileIcon id={id} iconKey={tab.path || "<folder>"} isDir className="size-3.5" />;
}

type TabMenu = { x: number; y: number; tabId: string; index: number };

/** Tabs across the top of a pane. Shift-click selects a range. Middle-click closes. Drag sideways to reorder, or onto another column to move the tab there. */
export function PaneTabs({ idPrefix, paneIndex, pane, active, onActivate, onCloseTabs, onCloseAll, closeOnDoubleClick, onNew, onMove, onTransfer }: PaneTabsProps) {
  const drag = useRef<{ stop: () => void } | null>(null);
  const callbacks = useRef({ onMove, onTransfer });
  callbacks.current = { onMove, onTransfer };
  const dropTarget = useTabDropPane();
  const [ghost, setGhost] = useState<TabGhost | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ ids: string[]; anchor: number }>({ ids: [], anchor: 0 });
  const [menu, setMenu] = useState<TabMenu | null>(null);
  const pickedIds = picked.ids.filter((id) => pane.tabs.some((tab) => tab.id === id));

  useEffect(() => {
    if (!active || pickedIds.length < 2) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "w") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseTabs(pickedIds);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, onCloseTabs, pickedIds]);

  const closeTarget = (tabId: string) => {
    onCloseTabs(pickedIds.includes(tabId) && pickedIds.length > 1 ? pickedIds : [tabId]);
  };

  useEffect(() => {
    return () => drag.current?.stop();
  }, []);

  return (
    <div
      id={`${idPrefix}-tabs`}
      role="tablist"
      data-tab-strip=""
      data-tab-pane={paneIndex}
      className={cn(
        "pane-tabs flex h-8 shrink-0 items-end gap-0.5 overflow-x-auto overflow-y-hidden border-b border-zinc-800 bg-zinc-900 px-1",
        dropTarget === paneIndex && "bg-sky-950",
      )}
    >
      {pane.tabs.map((tab, index) => {
        const selected = tab.id === pane.activeTabId;
        const id = `${idPrefix}-tab-${index}`;
        const label = tabLabel(tab);
        return (
          <div
            id={id}
            key={tab.id}
            role="tab"
            aria-selected={selected}
            title={tab.kind === "folder" ? tab.path : label}
            data-drop-path={tab.kind === "folder" ? tab.path : undefined}
            data-tab-pane={paneIndex}
            data-tab-index={index}
            onPointerDown={(event) => {
              if (event.button === 1) {
                event.preventDefault();
                return;
              }
              if (event.button !== 0) {
                return;
              }
              if (event.shiftKey) {
                const anchor = picked.ids.length > 0 ? picked.anchor : Math.max(0, pane.tabs.findIndex((each) => each.id === pane.activeTabId));
                const start = Math.min(anchor, index);
                const end = Math.max(anchor, index);
                setPicked({ ids: pane.tabs.slice(start, end + 1).map((each) => each.id), anchor });
                onActivate(tab.id);
                return;
              }
              setPicked({ ids: [tab.id], anchor: index });
              onActivate(tab.id);
              const rect = event.currentTarget.getBoundingClientRect();
              const preview = {
                tab,
                label,
                offsetX: event.clientX - rect.left,
                offsetY: event.clientY - rect.top,
                width: rect.width,
              };
              const start = { pointer: event.pointerId, pane: paneIndex, from: index, x: event.clientX, y: event.clientY, moved: false };
              const previousCursor = document.body.style.cursor;
              const onPointerMove = (move: PointerEvent) => {
                if (move.pointerId !== start.pointer) {
                  return;
                }
                if (!start.moved && Math.hypot(move.clientX - start.x, move.clientY - start.y) < 8) {
                  return;
                }
                if (!start.moved) {
                  start.moved = true;
                  document.body.style.cursor = "grabbing";
                  setDraggingId(tab.id);
                }
                setGhost({ ...preview, x: move.clientX, y: move.clientY });
                const hit = tabDropTarget(move.clientX, move.clientY);
                if (hit && hit.pane !== start.pane) {
                  setTabDrop(hit.pane);
                  return;
                }
                setTabDrop(null);
                if (!hit?.onStrip || hit.index === start.from) {
                  return;
                }
                callbacks.current.onMove(start.from, hit.index);
                start.from = hit.index;
              };
              const finish = (end: PointerEvent) => {
                if (end.pointerId !== start.pointer) {
                  return;
                }
                const hit = start.moved ? tabDropTarget(end.clientX, end.clientY) : null;
                if (hit && hit.pane !== start.pane) {
                  callbacks.current.onTransfer(start.pane, start.from, hit.pane, hit.index);
                }
                stop();
              };
              const stop = () => {
                window.removeEventListener("pointermove", onPointerMove);
                window.removeEventListener("pointerup", finish);
                window.removeEventListener("pointercancel", finish);
                setGhost(null);
                setDraggingId(null);
                setTabDrop(null);
                document.body.style.cursor = previousCursor;
                if (drag.current?.stop === stop) {
                  drag.current = null;
                }
              };
              drag.current?.stop();
              drag.current = { stop };
              window.addEventListener("pointermove", onPointerMove);
              window.addEventListener("pointerup", finish);
              window.addEventListener("pointercancel", finish);
            }}
            onDoubleClick={(event) => {
              if (!closeOnDoubleClick || pane.tabs.length <= 1) {
                return;
              }
              const target = event.target;
              if (target instanceof Element && target.closest("button")) {
                return;
              }
              closeTarget(tab.id);
            }}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault();
                closeTarget(tab.id);
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!pickedIds.includes(tab.id)) {
                setPicked({ ids: [tab.id], anchor: index });
              }
              setMenu({ x: event.clientX, y: event.clientY, tabId: tab.id, index });
            }}
            className={cn(
              "group flex h-7 max-w-48 min-w-24 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 px-2 text-xs select-none",
              selected
                ? cn("border-zinc-700 bg-[var(--pane-surface)] text-zinc-100", active && "shadow-[inset_0_2px_0_var(--app-sky-400)]")
                : pickedIds.includes(tab.id)
                  ? "border-zinc-700 bg-zinc-800 text-zinc-200"
                  : "border-transparent text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200",
              draggingId === tab.id && "opacity-40",
            )}
          >
            <TabIcon id={`${id}-icon`} tab={tab} />
            <span id={`${id}-label`} className="min-w-0 flex-1 truncate">
              {label}
            </span>
            {pane.tabs.length > 1 ? (
              <button
                id={`${id}-close`}
                type="button"
                title="Close tab (Ctrl+W)"
                aria-label={`Close ${label}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTarget(tab.id);
                }}
                className={cn("rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100", !selected && "opacity-0 group-hover:opacity-100")}
              >
                <X id={`${id}-close-icon`} className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        );
      })}
      <button
        id={`${idPrefix}-tab-new`}
        type="button"
        title="New tab (Ctrl+T)"
        aria-label="New tab"
        onClick={onNew}
        className="mb-0.5 flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      >
        <Plus id={`${idPrefix}-tab-new-icon`} className="size-3.5" aria-hidden="true" />
      </button>
      {menu ? (
        <TabMenu
          id={`${idPrefix}-tab-menu`}
          menu={menu}
          count={pane.tabs.length}
          selectedCount={pickedIds.includes(menu.tabId) ? pickedIds.length : 1}
          onClose={() => setMenu(null)}
          onChoose={(kind) => {
            const tab = pane.tabs[menu.index];
            if (!tab || tab.id !== menu.tabId) {
              setMenu(null);
              return;
            }
            const ids = pane.tabs.map((each) => each.id);
            if (kind === "close") {
              onCloseTabs(pickedIds.includes(tab.id) && pickedIds.length > 1 ? pickedIds : [tab.id]);
            } else if (kind === "left") {
              onCloseTabs(ids.slice(0, menu.index));
            } else if (kind === "right") {
              onCloseTabs(ids.slice(menu.index + 1));
            } else if (kind === "others") {
              onCloseTabs(ids.filter((id) => id !== tab.id));
            } else if (kind === "pane") {
              onCloseTabs(ids, true);
            } else {
              onCloseAll();
            }
            setMenu(null);
          }}
        />
      ) : null}
      {ghost
        ? createPortal(
            <div
              id="tab-drag-ghost"
              style={{ left: ghost.x - ghost.offsetX, top: ghost.y - ghost.offsetY, width: ghost.width }}
              className="pointer-events-none fixed z-[70] flex h-7 items-center gap-1.5 rounded-t-md border border-zinc-600 border-b-0 bg-zinc-950 px-2 text-xs text-zinc-100 shadow-xl shadow-black/40"
            >
              <TabIcon id="tab-drag-ghost-icon" tab={ghost.tab} />
              <span id="tab-drag-ghost-label" className="min-w-0 flex-1 truncate">
                {ghost.label}
              </span>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function TabMenu({
  id,
  menu,
  count,
  selectedCount,
  onClose,
  onChoose,
}: {
  id: string;
  menu: TabMenu;
  count: number;
  selectedCount: number;
  onClose: () => void;
  onChoose: (kind: "close" | "left" | "right" | "others" | "pane" | "all") => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("pointerdown", onClose);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onClose);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const rows: { kind: "close" | "left" | "right" | "others" | "pane" | "all"; label: string; disabled: boolean }[] = [
    { kind: "close", label: selectedCount > 1 ? `Close ${selectedCount} tabs` : "Close", disabled: count <= 1 && selectedCount <= 1 },
    { kind: "left", label: "Close to the left", disabled: menu.index <= 0 },
    { kind: "right", label: "Close to the right", disabled: menu.index >= count - 1 },
    { kind: "others", label: "Close others", disabled: count <= 1 },
    { kind: "pane", label: "Close all in pane", disabled: false },
    { kind: "all", label: "Close all tabs", disabled: false },
  ];

  return createPortal(
    <div
      id={id}
      role="menu"
      style={{ left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 220) }}
      onPointerDown={(event) => event.stopPropagation()}
      className="fixed z-[60] w-48 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-xl"
    >
      {rows.map((row) => (
        <button
          id={`${id}-${row.kind}`}
          key={row.kind}
          type="button"
          role="menuitem"
          disabled={row.disabled}
          onClick={() => onChoose(row.kind)}
          className="flex w-full items-center px-3 py-1 text-left text-zinc-200 hover:bg-zinc-800 disabled:pointer-events-none disabled:text-zinc-600"
        >
          <span id={`${id}-${row.kind}-label`}>{row.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
