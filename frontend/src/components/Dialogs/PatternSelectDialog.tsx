import { Filter, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { compilePatternMatcher, visibleEntries } from "../../lib/entries";
import { activeTab, emptyTabData, useExplorer } from "../../lib/explorer-store";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

export function PatternSelectDialog() {
  const { state, dispatch } = useExplorer();
  const paneIndex = state.patternSelect;
  const open = paneIndex !== null;

  const [pattern, setPattern] = useState("*.");
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setPattern("*.");
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [open]);

  const pane = paneIndex !== null ? state.session.panes[paneIndex] : null;
  const tab = pane ? activeTab(pane) : null;
  const data = tab ? (state.tabs[tab.id] ?? emptyTabData()) : null;

  const entries = useMemo(() => {
    if (!data?.listing || !tab) {
      return [];
    }
    return visibleEntries(data.listing.entries, {
      showHidden: state.settings.showHidden,
      showSystem: state.settings.showSystem,
      filter: data.filter,
      sort: tab.sort,
      sizes: data.sizes,
      foldersOnTop: state.settings.foldersOnTop,
    });
  }, [data, tab, state.settings]);

  const compiled = useMemo(() => compilePatternMatcher(pattern, useRegex, caseSensitive), [pattern, useRegex, caseSensitive]);

  const matchedPaths = useMemo(() => {
    if (!compiled.match) {
      return [];
    }
    return entries.filter((entry) => compiled.match?.(entry.name)).map((entry) => entry.path);
  }, [entries, compiled]);

  const close = () => dispatch({ type: "patternSelect", pane: null });

  const applyMode = (mode: "replace" | "add" | "remove") => {
    if (!tab || !data || compiled.error || !compiled.match) {
      return;
    }
    const matchSet = new Set(matchedPaths);
    let next: string[];
    if (mode === "replace") {
      next = matchedPaths;
    } else if (mode === "add") {
      const seen = new Set(data.selected);
      next = [...data.selected, ...matchedPaths.filter((p) => !seen.has(p))];
    } else {
      next = data.selected.filter((p) => !matchSet.has(p));
    }
    dispatch({
      type: "select",
      tabId: tab.id,
      selected: next,
      focused: next[0] ?? data.focused,
      anchor: next[0] ?? null,
    });
    close();
  };

  return (
    <Dialog
      id="pattern-select-dialog"
      title="Select by pattern"
      open={open}
      onClose={close}
      onEnter={() => applyMode("replace")}
      panelClassName="max-w-md"
      headerActions={
        <Button id="pattern-select-close" variant="ghost" size="sm" aria-label="Close" onClick={close}>
          <X id="pattern-select-close-icon" className="size-4" aria-hidden="true" />
        </Button>
      }
    >
      <div id="pattern-select-body" className="flex flex-col gap-3 text-sm">
        <label id="pattern-select-input-label" className="flex flex-col gap-1 text-xs text-zinc-400">
          {useRegex ? "Regular expression" : "Wildcard pattern (* and ?)"}
          <input
            id="pattern-select-input"
            ref={inputRef}
            value={pattern}
            placeholder={useRegex ? "^IMG_\\d+\\.jpg$" : "*.png"}
            spellCheck={false}
            onChange={(event) => setPattern(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyMode("replace");
              }
            }}
            className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 font-mono text-sm text-zinc-100 outline-none focus:border-sky-500"
          />
        </label>

        <div id="pattern-select-options" className="flex items-center gap-4 text-xs text-zinc-300">
          <label id="pattern-select-regex-label" className="flex cursor-pointer items-center gap-1.5">
            <input
              id="pattern-select-regex"
              type="checkbox"
              checked={useRegex}
              onChange={(event) => setUseRegex(event.target.checked)}
              className="accent-sky-500"
            />
            Use regex
          </label>
          <label id="pattern-select-case-label" className="flex cursor-pointer items-center gap-1.5">
            <input
              id="pattern-select-case"
              type="checkbox"
              checked={caseSensitive}
              onChange={(event) => setCaseSensitive(event.target.checked)}
              className="accent-sky-500"
            />
            Case sensitive
          </label>
          <span id="pattern-select-count" className="ml-auto text-zinc-400 tabular-nums">
            {compiled.error ? "Invalid pattern" : `${matchedPaths.length.toLocaleString()} / ${entries.length.toLocaleString()} match`}
          </span>
        </div>

        {compiled.error ? (
          <p id="pattern-select-error" className="rounded border border-red-900 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300">
            {compiled.error}
          </p>
        ) : null}

        <div id="pattern-select-actions" className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800 pt-3">
          <Button id="pattern-select-remove" variant="ghost" size="sm" disabled={!!compiled.error || matchedPaths.length === 0} onClick={() => applyMode("remove")}>
            Deselect matching
          </Button>
          <Button id="pattern-select-add" variant="outline" size="sm" disabled={!!compiled.error || matchedPaths.length === 0} onClick={() => applyMode("add")}>
            Add to selection
          </Button>
          <Button id="pattern-select-replace" variant="primary" size="sm" disabled={!!compiled.error} onClick={() => applyMode("replace")}>
            <Filter id="pattern-select-replace-icon" className="size-3.5" aria-hidden="true" />
            Select matching
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
