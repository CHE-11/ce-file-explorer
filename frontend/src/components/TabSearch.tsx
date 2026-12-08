import { File, Folder, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { displayName, filterMatcher } from "../lib/entries";
import { focusPane } from "./Explorer/Pane";
import { tabLabel, useExplorer } from "../lib/explorer-store";

type Hit = {
  id: string;
  pane: number;
  tabId: string;
  tabName: string;
  /** Null opens the tab itself. A path selects that item. */
  path: string | null;
  name: string;
  isDir: boolean;
};

const RESULT_LIMIT = 24;

/** Search box for the title bar. It matches open tabs and the files already listed in them. */
export function TabSearch() {
  const { state, dispatch } = useExplorer();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => searchTabs(state, query), [state, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("#toolbar-search")) {
        return;
      }
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const choose = (hit: Hit) => {
    dispatch({ type: "activatePane", pane: hit.pane });
    dispatch({ type: "activateTab", pane: hit.pane, tabId: hit.tabId });
    if (hit.path) {
      dispatch({ type: "select", tabId: hit.tabId, selected: [hit.path], focused: hit.path, anchor: hit.path });
    }
    setQuery("");
    setOpen(false);
    window.setTimeout(() => focusPane(hit.pane), 0);
  };

  const showList = open && query.trim().length > 0;

  return (
    <div id="toolbar-search" className="contents">
      <div id="toolbar-search-box" className="pointer-events-auto relative w-full">
        <Search id="toolbar-search-icon" className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
        <input
          id="toolbar-search-input"
          ref={inputRef}
          value={query}
          placeholder="Search open tabs"
          spellCheck={false}
          autoCapitalize="off"
          aria-label="Search open tabs"
          aria-expanded={showList}
          aria-controls="toolbar-search-results"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
              setOpen(false);
              inputRef.current?.blur();
              return;
            }
            if (!showList || hits.length === 0) {
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActiveIndex((index) => (index + 1) % hits.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => (index - 1 + hits.length) % hits.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const hit = hits[activeIndex] ?? hits[0];
              if (hit) {
                choose(hit);
              }
            }
          }}
          className="h-6 w-full rounded-md border border-zinc-700 bg-zinc-950 pr-7 pl-7 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-sky-500"
        />
        {query ? (
          <button
            id="toolbar-search-clear"
            type="button"
            title="Clear search"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 items-center justify-center rounded text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X id="toolbar-search-clear-icon" className="size-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {showList ? (
        <div
          id="toolbar-search-results"
          role="listbox"
          aria-label="Matches in open tabs"
          className="pointer-events-auto absolute top-full left-1/2 z-40 mt-1 max-h-80 w-[calc(100%-2.25rem)] -translate-x-1/2 overflow-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl"
        >
          {hits.length === 0 ? (
            <p id="toolbar-search-empty" className="px-3 py-2 text-xs text-zinc-500">
              Nothing in the open tabs matches.
            </p>
          ) : (
            hits.map((hit, index) => {
              const Icon = hit.isDir ? Folder : File;
              const current = index === activeIndex;
              return (
                <button
                  id={`toolbar-search-hit-${index}`}
                  key={hit.id}
                  type="button"
                  role="option"
                  aria-selected={current}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(hit)}
                  className={current ? "flex w-full items-center gap-2 bg-zinc-800 px-2 py-1 text-left" : "flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-zinc-800"}
                >
                  <Icon id={`toolbar-search-hit-${index}-icon`} className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                  <span id={`toolbar-search-hit-${index}-name`} className="min-w-0 flex-1 truncate text-xs text-zinc-100">
                    {hit.name}
                  </span>
                  <span id={`toolbar-search-hit-${index}-tab`} className="max-w-36 shrink-0 truncate text-[11px] text-zinc-500">
                    {hit.path ? hit.tabName : "Tab"}
                    {state.session.panes.length > 1 ? ` · ${hit.pane + 1}` : ""}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

function searchTabs(state: ReturnType<typeof useExplorer>["state"], query: string): Hit[] {
  const match = filterMatcher(query);
  if (!match) {
    return [];
  }
  const hits: Hit[] = [];
  const { showHidden, showSystem, showExtensions } = state.settings;
  for (let pane = 0; pane < state.session.panes.length; pane += 1) {
    for (const tab of state.session.panes[pane].tabs) {
      const tabName = tabLabel(tab);
      if (match(tabName)) {
        hits.push({ id: `tab-${tab.id}`, pane, tabId: tab.id, tabName, path: null, name: tabName, isDir: true });
      }
      if (hits.length >= RESULT_LIMIT) {
        return hits;
      }
      const listing = state.tabs[tab.id]?.listing;
      if (!listing) {
        continue;
      }
      for (const entry of listing.entries) {
        if (entry.system && entry.hidden && !showSystem) {
          continue;
        }
        if (entry.hidden && !showHidden) {
          continue;
        }
        const name = displayName(entry, showExtensions);
        if (!match(name) && !match(entry.name)) {
          continue;
        }
        hits.push({ id: `${tab.id}-${entry.path}`, pane, tabId: tab.id, tabName, path: entry.path, name, isDir: entry.isDir });
        if (hits.length >= RESULT_LIMIT) {
          return hits;
        }
      }
    }
  }
  return hits;
}
