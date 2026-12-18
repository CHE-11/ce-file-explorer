import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Bookmark, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { RenamePreset } from "../../../../../types/app";
import type { CaseMode, CaseTarget, RenameKind, RenameName, RenameRow } from "../../../../../types/rename";
import { cn } from "../../../lib/cn";
import { useExplorer } from "../../../lib/explorer-store";
import { baseName, messageOf, pickedFolderPath } from "../../../lib/message";
import { applyRename, previewRename } from "../../../lib/rename-client";
import { Button } from "../../Button";
import { FinishEditor } from "./FinishEditor";

const KINDS: { id: RenameKind; label: string }[] = [
  { id: "prefix", label: "Prefix" },
  { id: "suffix", label: "Suffix" },
  { id: "replace", label: "Replace" },
  { id: "regex", label: "Regex" },
  { id: "case", label: "Case" },
  { id: "template", label: "Template" },
  { id: "number", label: "Number" },
];

const CASE_MODES: { id: CaseMode; label: string }[] = [
  { id: "none", label: "Unchanged" },
  { id: "lower", label: "lowercase" },
  { id: "upper", label: "UPPERCASE" },
  { id: "title", label: "Title Case" },
  { id: "snake", label: "snake_case" },
  { id: "kebab", label: "kebab-case" },
  { id: "camel", label: "camelCase" },
  { id: "pascal", label: "PascalCase" },
];

const CASE_TARGETS: { id: CaseTarget; label: string }[] = [
  { id: "stem", label: "Name stem" },
  { id: "extension", label: "Extension" },
  { id: "all", label: "Whole name" },
];

const TOKENS = [
  { token: "{stem}", title: "Original file name without extension" },
  { token: "{parent}", title: "Parent folder name" },
  { token: "{date}", title: "Modified date (YYYY-MM-DD)" },
  { token: "{datetime}", title: "Modified date and time" },
  { token: "{width}x{height}", title: "Image dimensions" },
  { token: "{n}", title: "Sequential number (1, 2, 3)" },
  { token: "{nn}", title: "Sequential number, two digits (01, 02, 03)" },
  { token: "{ext}", title: "Original extension" },
];

type BatchRenameProps = {
  /** Files and folders to rename, each as its own line. */
  initialPaths?: string[];
  onApplied?: (pairs: { from: string; to: string }[]) => void;
};

export function BatchRename({ initialPaths = [], onApplied }: BatchRenameProps = {}) {
  const { state, dispatch } = useExplorer();
  const presets = state.settings.renamePresets ?? [];

  const [paths, setPaths] = useState<string[]>(initialPaths);
  const [rootsOnly, setRootsOnly] = useState(initialPaths.length > 0);
  const [kind, setKind] = useState<RenameKind>("template");
  const [text, setText] = useState("");
  const [replacement, setReplacement] = useState("");
  const [start, setStart] = useState(1);
  const [pad, setPad] = useState(2);
  const [caseMode, setCaseMode] = useState<CaseMode>("none");
  const [caseTarget, setCaseTarget] = useState<CaseTarget>("stem");
  const [caseInsensitive, setCaseInsensitive] = useState(true);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  const [names, setNames] = useState<RenameName[]>([]);
  const [finish, setFinish] = useState("");
  const [rows, setRows] = useState<RenameRow[]>([]);
  const [applying, setApplying] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState(0.5);
  const applyingRef = useRef(applying);
  const requestRef = useRef(0);
  const owned = useRef(false);
  const namesRef = useRef<HTMLDivElement>(null);
  const splitDrag = useRef<number | null>(null);
  const originalRef = useRef<HTMLDivElement>(null);
  const finishScrollRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const replacementInputRef = useRef<HTMLInputElement>(null);
  const refreshRef = useRef<(nextPaths: string[], nextRootsOnly: boolean) => Promise<void>>(async () => undefined);
  applyingRef.current = applying;

  const refresh = async (
    nextPaths = paths,
    nextKind = kind,
    nextText = text,
    nextStart = start,
    nextPad = pad,
    nextReplacement = replacement,
    nextNames = names,
    nextRootsOnly = rootsOnly,
    nextCaseMode = caseMode,
    nextCaseTarget = caseTarget,
    nextCaseInsensitive = caseInsensitive,
  ) => {
    if (nextPaths.length === 0) {
      requestRef.current += 1;
      setRows([]);
      setFinish("");
      return;
    }
    const request = ++requestRef.current;
    setError(null);
    try {
      const nextRows = await previewRename({
        paths: nextPaths,
        kind: nextKind,
        text: nextText,
        replacement: nextReplacement,
        start: nextStart,
        pad: nextPad,
        names: nextNames,
        rootsOnly: nextRootsOnly,
        caseMode: nextKind === "case" || nextKind === "template" ? nextCaseMode : "none",
        caseTarget: nextCaseTarget,
        caseInsensitive: nextCaseInsensitive,
      });
      if (request !== requestRef.current) {
        return;
      }
      setRows(nextRows);
      if (!owned.current) {
        setFinish(nextRows.map((row) => baseName(row.to)).join("\n"));
      }
    } catch (caught) {
      if (request === requestRef.current) {
        setError(messageOf(caught));
      }
    }
  };
  refreshRef.current = async (nextPaths, nextRootsOnly) => {
    owned.current = false;
    setNames([]);
    await refresh(nextPaths, kind, text, start, pad, replacement, [], nextRootsOnly, caseMode, caseTarget, caseInsensitive);
  };

  useEffect(() => {
    if (initialPaths.length > 0) {
      void refreshRef.current(initialPaths, true);
    }
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (applyingRef.current || payload.type === "leave") {
          setDragOver(false);
          return;
        }
        const over = overRenameTool(payload.position);
        if (payload.type === "drop") {
          setDragOver(false);
          if (!over) {
            return;
          }
          const next = payload.paths.map((path) => path.trim()).filter((path) => path.length > 0);
          if (next.length === 0) {
            return;
          }
          setPaths(next);
          setRootsOnly(true);
          void refreshRef.current(next, true);
          return;
        }
        setDragOver(over);
      })
      .then((stop) => {
        if (cancelled) {
          stop();
          return;
        }
        unlisten = stop;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const chooseFiles = async () => {
    const picked = await open({ multiple: true, directory: false, title: "Choose files to rename" });
    const next = pickedPaths(picked);
    if (next.length === 0) {
      return;
    }
    setPaths(next);
    setRootsOnly(false);
    owned.current = false;
    setNames([]);
    await refresh(next, kind, text, start, pad, replacement, [], false, caseMode, caseTarget, caseInsensitive);
  };

  const chooseFolder = async () => {
    const picked = await open({ multiple: false, directory: true, title: "Choose a folder of files to rename" });
    const folder = pickedFolderPath(picked);
    if (!folder) {
      return;
    }
    const next = [folder];
    setPaths(next);
    setRootsOnly(false);
    owned.current = false;
    setNames([]);
    await refresh(next, kind, text, start, pad, replacement, [], false, caseMode, caseTarget, caseInsensitive);
  };

  const finishText = fitLines(finish, rows.length).join("\n");
  const originalText = rows.map((row) => baseName(row.from)).join("\n");

  const usePlan = (
    nextKind = kind,
    nextText = text,
    nextStart = start,
    nextPad = pad,
    nextReplacement = replacement,
    nextCaseMode = caseMode,
    nextCaseTarget = caseTarget,
    nextCaseInsensitive = caseInsensitive,
  ) => {
    owned.current = false;
    setNames([]);
    void refresh(paths, nextKind, nextText, nextStart, nextPad, nextReplacement, [], rootsOnly, nextCaseMode, nextCaseTarget, nextCaseInsensitive);
  };

  const onFinishEdit = (next: string) => {
    if (rows.length === 0) {
      return;
    }
    const edited = fitLines(next, rows.length);
    const fitted = edited.join("\n");
    const nextNames = rows.map((row, index) => ({ from: row.from, name: edited[index] ?? "" }));
    owned.current = true;
    setFinish(fitted);
    setNames(nextNames);
    void refresh(paths, kind, text, start, pad, replacement, nextNames, rootsOnly, caseMode, caseTarget, caseInsensitive);
  };

  const insertToken = (token: string) => {
    const targetInput = kind === "replace" || kind === "regex" ? replacementInputRef.current : textInputRef.current;
    const isReplacement = kind === "replace" || kind === "regex";
    const currentVal = isReplacement ? replacement : text;
    const pos = targetInput?.selectionStart ?? currentVal.length;
    const nextVal = `${currentVal.slice(0, pos)}${token}${currentVal.slice(pos)}`;
    if (isReplacement) {
      setReplacement(nextVal);
      usePlan(kind, text, start, pad, nextVal);
    } else {
      setText(nextVal);
      usePlan(kind, nextVal);
    }
    window.requestAnimationFrame(() => {
      targetInput?.focus();
      targetInput?.setSelectionRange(pos + token.length, pos + token.length);
    });
  };

  const applyPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) {
      return;
    }
    const nextCaseMode = preset.caseMode ?? "none";
    const nextCaseTarget = preset.caseTarget ?? "stem";
    const nextCaseInsensitive = preset.caseInsensitive ?? true;
    setKind(preset.kind);
    setText(preset.text);
    setReplacement(preset.replacement);
    setStart(preset.start);
    setPad(preset.pad);
    setCaseMode(nextCaseMode);
    setCaseTarget(nextCaseTarget);
    setCaseInsensitive(nextCaseInsensitive);
    usePlan(preset.kind, preset.text, preset.start, preset.pad, preset.replacement, nextCaseMode, nextCaseTarget, nextCaseInsensitive);
  };

  const saveCurrentPreset = () => {
    const name = presetName.trim();
    if (!name) {
      return;
    }
    const nextPreset: RenamePreset = {
      id: `preset-${Date.now().toString(36)}`,
      name,
      kind,
      text,
      replacement,
      start,
      pad,
      caseMode,
      caseTarget,
      caseInsensitive,
    };
    dispatch({
      type: "settings",
      settings: { ...state.settings, renamePresets: [...presets, nextPreset] },
    });
    setSelectedPresetId(nextPreset.id);
    setPresetName("");
    setSavingPreset(false);
  };

  const deleteSelectedPreset = () => {
    if (!selectedPresetId) {
      return;
    }
    dispatch({
      type: "settings",
      settings: { ...state.settings, renamePresets: presets.filter((p) => p.id !== selectedPresetId) },
    });
    setSelectedPresetId("");
  };

  const resizeShare = (clientX: number) => {
    const rect = namesRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      return;
    }
    const minShare = Math.min(0.45, 120 / rect.width);
    const next = (clientX - rect.left) / rect.width;
    setShare(Math.min(1 - minShare, Math.max(minShare, next)));
  };

  const onSplitDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    splitDrag.current = event.pointerId;
    resizeShare(event.clientX);
  };

  const onSplitMove = (event: PointerEvent<HTMLDivElement>) => {
    if (splitDrag.current !== event.pointerId) {
      return;
    }
    resizeShare(event.clientX);
  };

  const onSplitEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (splitDrag.current !== event.pointerId) {
      return;
    }
    splitDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onSplitKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const next =
      event.key === "ArrowLeft" ? share - 0.04 : event.key === "ArrowRight" ? share + 0.04 : event.key === "Home" ? 0.2 : event.key === "End" ? 0.8 : null;
    if (next === null) {
      return;
    }
    event.preventDefault();
    setShare(Math.min(0.8, Math.max(0.2, next)));
  };

  const save = async () => {
    if (applying || rows.length === 0) {
      return;
    }
    const lines = fitLines(finishText, rows.length);
    const nextNames = rows.map((row, index) => ({ from: row.from, name: lines[index] ?? "" }));
    requestRef.current += 1;
    setApplying(true);
    setError(null);
    try {
      const preview = await previewRename({
        paths: rows.map((row) => row.from),
        kind,
        text,
        replacement,
        start,
        pad,
        names: nextNames,
        rootsOnly,
        caseMode: kind === "case" || kind === "template" ? caseMode : "none",
        caseTarget,
        caseInsensitive,
      });
      const ready = preview.filter((row) => row.ok);
      if (ready.length === 0) {
        owned.current = false;
        setRows(preview);
        setNames([]);
        setFinish(preview.map((row) => baseName(row.to)).join("\n"));
        return;
      }
      const done = await applyRename(ready);
      const renamedPairs = done.filter((row) => row.message === "Renamed").map((row) => ({ from: row.from, to: row.to }));
      if (renamedPairs.length > 0) {
        onApplied?.(renamedPairs);
      }
      const doneByFrom = new Map(done.map((row) => [row.from, row]));
      const shown = preview.map((row) => doneByFrom.get(row.from) ?? row);
      owned.current = false;
      setRows(shown);
      setNames([]);
      setFinish(shown.map((row) => baseName(row.to)).join("\n"));
      setPaths(shown.map((row) => (row.message === "Renamed" ? row.to : row.from)));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setApplying(false);
    }
  };

  const syncScroll = (source: HTMLElement) => {
    const top = source.scrollTop;
    for (const node of [originalRef.current, finishScrollRef.current, statusRef.current]) {
      if (node && node !== source && node.scrollTop !== top) {
        node.scrollTop = top;
      }
    }
  };

  const readyCount = rows.filter((row) => row.ok).length;
  const columnBasis = `${share * 100}%`;
  const showTokens = kind === "prefix" || kind === "suffix" || kind === "replace" || kind === "regex" || kind === "template";

  return (
    <section
      id="rename-tool"
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", dragOver && "ring-2 ring-inset ring-sky-500")}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          if (!applying && readyCount > 0) {
            void save();
          }
        }
      }}
    >
      <header id="rename-header" className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2.5">
        <div id="rename-heading" className="min-w-0">
          <h1 id="rename-title" className="text-base font-semibold text-zinc-100">
            Batch rename
          </h1>
          <p id="rename-hint" className="mt-0.5 text-xs text-zinc-500">
            Regex ($1), case transforms, metadata tokens, or edit lines directly in Finish.
          </p>
        </div>
        <div id="rename-pickers" className="flex shrink-0 flex-wrap items-center gap-2">
          <div id="rename-presets" className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5">
            <Bookmark id="rename-preset-icon" className="size-3.5 text-zinc-500" aria-hidden="true" />
            {savingPreset ? (
              <>
                <input
                  id="rename-preset-name"
                  value={presetName}
                  placeholder="Preset name"
                  autoFocus
                  onChange={(event) => setPresetName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      saveCurrentPreset();
                    } else if (event.key === "Escape") {
                      event.stopPropagation();
                      setSavingPreset(false);
                    }
                  }}
                  className="h-6 w-28 bg-transparent px-1 text-xs text-zinc-100 outline-none placeholder:text-zinc-600"
                />
                <button
                  id="rename-preset-confirm"
                  type="button"
                  onClick={saveCurrentPreset}
                  className="rounded px-1.5 py-0.5 text-xs text-sky-300 hover:bg-zinc-800"
                >
                  Save
                </button>
                <button
                  id="rename-preset-cancel"
                  type="button"
                  onClick={() => setSavingPreset(false)}
                  className="rounded px-1 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <select
                  id="rename-preset-select"
                  aria-label="Rename presets"
                  value={selectedPresetId}
                  onChange={(event) => applyPreset(event.target.value)}
                  className="h-6 max-w-36 bg-transparent text-xs text-zinc-200 outline-none"
                >
                  <option id="rename-preset-none" value="">
                    Presets…
                  </option>
                  {presets.map((preset) => (
                    <option id={`rename-preset-${preset.id}`} key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
                <button
                  id="rename-preset-add"
                  type="button"
                  title="Save current settings as preset"
                  aria-label="Save preset"
                  onClick={() => setSavingPreset(true)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <Plus id="rename-preset-add-icon" className="size-3.5" aria-hidden="true" />
                </button>
                {selectedPresetId ? (
                  <button
                    id="rename-preset-delete"
                    type="button"
                    title="Delete selected preset"
                    aria-label="Delete preset"
                    onClick={deleteSelectedPreset}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
                  >
                    <Trash2 id="rename-preset-delete-icon" className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </>
            )}
          </div>
          <Button id="rename-choose-files" variant="outline" size="sm" disabled={applying} onClick={() => void chooseFiles()}>
            <span id="rename-choose-files-label">Choose files</span>
          </Button>
          <Button id="rename-choose-folder" variant="outline" size="sm" disabled={applying} onClick={() => void chooseFolder()}>
            <span id="rename-choose-folder-label">Choose folder</span>
          </Button>
        </div>
      </header>

      <div id="rename-pattern" className="flex flex-col gap-2 border-b border-zinc-800 px-4 py-2.5">
        <div id="rename-pattern-row" className="flex flex-wrap items-end gap-3">
          <div id="rename-kind" className="flex flex-wrap overflow-hidden rounded-md border border-zinc-700" role="group" aria-label="Rename pattern">
            {KINDS.map((option) => (
              <button
                id={`rename-kind-${option.id}`}
                key={option.id}
                type="button"
                aria-pressed={kind === option.id}
                disabled={applying}
                onClick={() => {
                  const nextCaseMode = option.id === "template" ? "none" : option.id === "case" && caseMode === "none" ? "title" : caseMode;
                  setKind(option.id);
                  setCaseMode(nextCaseMode);
                  usePlan(option.id, text, start, pad, replacement, nextCaseMode);
                }}
                className={cn("h-8 px-2.5 text-xs font-medium", kind === option.id ? "bg-sky-600 text-white" : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800")}
              >
                <span id={`rename-kind-${option.id}-label`}>{option.label}</span>
              </button>
            ))}
          </div>

          {kind === "number" ? (
            <div id="rename-number" className="flex items-end gap-2">
              <label id="rename-start-label" htmlFor="rename-start" className="text-xs text-zinc-400">
                Start
                <input
                  id="rename-start"
                  type="number"
                  min={0}
                  value={start}
                  disabled={applying}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    setStart(next);
                    usePlan(kind, text, next);
                  }}
                  className="mt-1 block h-8 w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
                />
              </label>
              <label id="rename-pad-label" htmlFor="rename-pad" className="text-xs text-zinc-400">
                Digits
                <input
                  id="rename-pad"
                  type="number"
                  min={1}
                  max={6}
                  value={pad}
                  disabled={applying}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    setPad(next);
                    usePlan(kind, text, start, next);
                  }}
                  className="mt-1 block h-8 w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
                />
              </label>
            </div>
          ) : kind === "replace" || kind === "regex" ? (
            <div id="rename-replace" className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
              <label id="rename-find-label" htmlFor="rename-find" className="min-w-32 flex-1 text-xs text-zinc-400">
                {kind === "regex" ? "Regex pattern" : "Find"}
                <input
                  id="rename-find"
                  ref={textInputRef}
                  value={text}
                  placeholder={kind === "regex" ? "e.g. ^IMG_(\\d+)_(.+)$" : undefined}
                  disabled={applying}
                  onChange={(event) => {
                    setText(event.target.value);
                    usePlan(kind, event.target.value);
                  }}
                  className="mt-1 block h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 font-mono text-sm text-zinc-100 outline-none focus:border-sky-500"
                />
              </label>
              <label id="rename-replacement-label" htmlFor="rename-replacement" className="min-w-32 flex-1 text-xs text-zinc-400">
                {kind === "regex" ? "Replace ($1, $2…)" : "Replace with"}
                <input
                  id="rename-replacement"
                  ref={replacementInputRef}
                  value={replacement}
                  placeholder={kind === "regex" ? "e.g. $2-$1" : undefined}
                  disabled={applying}
                  onChange={(event) => {
                    setReplacement(event.target.value);
                    usePlan(kind, text, start, pad, event.target.value);
                  }}
                  className="mt-1 block h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 font-mono text-sm text-zinc-100 outline-none focus:border-sky-500"
                />
              </label>
              {kind === "regex" ? (
                <label id="rename-regex-icase-label" className="flex h-8 cursor-pointer items-center gap-1.5 px-1 text-xs text-zinc-300">
                  <input
                    id="rename-regex-icase"
                    type="checkbox"
                    checked={caseInsensitive}
                    onChange={(event) => {
                      setCaseInsensitive(event.target.checked);
                      usePlan(kind, text, start, pad, replacement, caseMode, caseTarget, event.target.checked);
                    }}
                    className="accent-sky-500"
                  />
                  Ignore case
                </label>
              ) : null}
            </div>
          ) : kind === "case" ? (
            <div id="rename-case-controls" className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
              <label id="rename-case-mode-label" className="text-xs text-zinc-400">
                Transform
                <select
                  id="rename-case-mode"
                  value={caseMode}
                  disabled={applying}
                  onChange={(event) => {
                    const next = event.target.value as CaseMode;
                    setCaseMode(next);
                    usePlan(kind, text, start, pad, replacement, next, caseTarget);
                  }}
                  className="mt-1 block h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
                >
                  {CASE_MODES.filter((m) => m.id !== "none").map((option) => (
                    <option id={`rename-case-${option.id}`} key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label id="rename-case-target-label" className="text-xs text-zinc-400">
                Apply to
                <select
                  id="rename-case-target"
                  value={caseTarget}
                  disabled={applying}
                  onChange={(event) => {
                    const next = event.target.value as CaseTarget;
                    setCaseTarget(next);
                    usePlan(kind, text, start, pad, replacement, caseMode, next);
                  }}
                  className="mt-1 block h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
                >
                  {CASE_TARGETS.map((option) => (
                    <option id={`rename-target-${option.id}`} key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <div id="rename-text-group" className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
              <label id="rename-text-label" htmlFor="rename-text" className="min-w-40 flex-1 text-xs text-zinc-400">
                {kind === "prefix" ? "Prefix" : kind === "suffix" ? "Suffix" : "Name template"}
                <input
                  id="rename-text"
                  ref={textInputRef}
                  value={text}
                  placeholder={kind === "template" ? "{date}_{stem}_{n}" : undefined}
                  disabled={applying}
                  onChange={(event) => {
                    setText(event.target.value);
                    usePlan(kind, event.target.value);
                  }}
                  className="mt-1 block h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 font-mono text-sm text-zinc-100 outline-none focus:border-sky-500"
                />
              </label>
              {kind === "template" ? (
                <label id="rename-template-case-label" className="text-xs text-zinc-400">
                  Case
                  <select
                    id="rename-template-case"
                    value={caseMode}
                    disabled={applying}
                    onChange={(event) => {
                      const next = event.target.value as CaseMode;
                      setCaseMode(next);
                      usePlan(kind, text, start, pad, replacement, next, caseTarget);
                    }}
                    className="mt-1 block h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
                  >
                    {CASE_MODES.map((option) => (
                      <option id={`rename-tcase-${option.id}`} key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          )}

          <Button id="rename-save" variant="primary" disabled={applying || readyCount === 0} title="Save (Ctrl+S)" onClick={() => void save()}>
            <Save id="rename-save-icon" className="size-3.5" aria-hidden="true" />
            <span id="rename-save-label">{applying ? "Saving…" : "Save"}</span>
          </Button>
        </div>

        {showTokens ? (
          <div id="rename-tokens" className="flex flex-wrap items-center gap-1.5 text-xs">
            <span id="rename-tokens-label" className="text-zinc-500">
              Tokens:
            </span>
            {TOKENS.map((item) => (
              <button
                id={`rename-token-${item.token.replace(/[^a-z0-9]/gi, "")}`}
                key={item.token}
                type="button"
                title={item.title}
                onClick={() => insertToken(item.token)}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-sky-500/60 hover:text-sky-300"
              >
                {item.token}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {error ? (
        <p id="rename-error" className="border-b border-red-900 bg-red-950/40 px-4 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}
      <div id="rename-editor" className="flex min-h-0 flex-1">
        <div id="rename-names" ref={namesRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div id="rename-editor-labels" className="flex shrink-0 border-b border-zinc-800 bg-zinc-900">
            <p id="rename-original-label" style={{ flex: `0 0 ${columnBasis}` }} className="min-w-0 px-3 py-2 text-xs font-medium text-zinc-400">
              Original
            </p>
            <p id="rename-finish-label" className="min-w-0 flex-1 px-3 py-2 text-xs font-medium text-zinc-400">
              Finish
            </p>
          </div>
          {rows.length === 0 ? (
            <p id="rename-empty" className="px-3 py-8 text-sm text-zinc-500">
              Drop files or folders here, or choose them above. A dropped folder is its own line.
            </p>
          ) : (
            <div id="rename-editor-panes" className="flex min-h-0 flex-1">
              <div
                id="rename-original"
                ref={originalRef}
                onMouseDown={(event) => event.preventDefault()}
                onWheel={(event) => {
                  const finish = finishScrollRef.current;
                  if (!finish) {
                    return;
                  }
                  event.preventDefault();
                  finish.scrollTop += event.deltaY;
                }}
                style={{ flex: `0 0 ${columnBasis}` }}
                className="min-h-0 min-w-0 cursor-default select-none overflow-hidden bg-zinc-950 px-3 py-2 font-mono text-sm leading-6 text-zinc-400"
              >
                {originalText.split("\n").map((line, index) => (
                  <div id={`rename-original-line-${index}`} key={`${rows[index]?.from ?? line}-${index}`} title={rows[index]?.from} className="h-6 truncate">
                    {line}
                  </div>
                ))}
              </div>
              <FinishEditor
                value={finishText}
                disabled={applying}
                onChange={onFinishEdit}
                onScroll={syncScroll}
                scrollRef={finishScrollRef}
              />
            </div>
          )}
          {rows.length > 0 ? (
            <div
              id="rename-split"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize original and finish"
              aria-valuemin={20}
              aria-valuemax={80}
              aria-valuenow={Math.round(share * 100)}
              tabIndex={0}
              title="Drag to resize"
              onPointerDown={onSplitDown}
              onPointerMove={onSplitMove}
              onPointerUp={onSplitEnd}
              onPointerCancel={onSplitEnd}
              onKeyDown={onSplitKey}
              onDoubleClick={() => setShare(0.5)}
              style={{ left: columnBasis }}
              className="group absolute inset-y-0 z-10 w-3 -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline focus-visible:outline-sky-500"
            >
              <span
                id="rename-split-grip"
                className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-zinc-700 group-hover:bg-sky-500 group-focus-visible:bg-sky-500"
              />
            </div>
          ) : null}
        </div>
        <div id="rename-status-column" className="flex w-56 shrink-0 flex-col border-l border-zinc-800">
          <p id="rename-status-label" className="shrink-0 border-b border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-400">
            Status
          </p>
          <div
            id="rename-status"
            ref={statusRef}
            onWheel={(event) => {
              const finish = finishScrollRef.current;
              if (!finish) {
                return;
              }
              event.preventDefault();
              finish.scrollTop += event.deltaY;
            }}
            className="min-h-0 flex-1 cursor-default select-none overflow-hidden bg-zinc-950 py-2 font-mono text-sm leading-6"
          >
            {rows.map((row, index) => (
              <p
                id={`rename-status-${index}`}
                key={`${row.from}-${index}`}
                title={`${row.from}\n${row.message}`}
                className={cn("h-6 truncate px-3", row.message === "Renamed" || row.ok ? "text-emerald-400" : "text-amber-300")}
              >
                {row.message}
              </p>
            ))}
          </div>
        </div>
      </div>
      {dragOver ? (
        <div id="rename-drop" className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-sky-950/40">
          <p id="rename-drop-label" className="rounded-md border border-sky-500 bg-zinc-900 px-3 py-2 text-sm text-sky-100">
            Drop files or folders. Only what you drop is renamed.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function fitLines(text: string, count: number) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (count <= 0) {
    return [];
  }
  while (lines.length < count) {
    lines.push("");
  }
  return lines.slice(0, count);
}

function overRenameTool(position: { x: number; y: number } | null) {
  if (!position) {
    return false;
  }
  const root = document.getElementById("rename-tool");
  if (!root) {
    return false;
  }
  const rect = root.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const x = position.x / scale;
  const y = position.y / scale;
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

function pickedPaths(picked: unknown) {
  if (Array.isArray(picked)) {
    return picked.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  if (typeof picked === "string" && picked.trim()) {
    return [picked];
  }
  return [];
}
