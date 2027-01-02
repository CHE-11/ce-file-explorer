import { save } from "@tauri-apps/plugin-dialog";
import { QuickLookEditor, WordWrapToggle, normalized, type EditorDocument } from "./QuickLookEditor";
import { QuickLookTerminal, type TerminalLine } from "./QuickLookTerminal";
import { nameOf, samePath } from "../../lib/paths";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  Eye,
  File,
  Folder,
  FolderOpen,
  ListTree,
  Loader2,
  Pencil,
  Play,
  RotateCw,
  Square,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { DirListing, FsEntry, TextPreview } from "../../../../types/explorer";
import { extractArchiveTemp, listArchive, readArchiveText } from "../../lib/archive-client";
import { cn } from "../../lib/cn";
import { onCodeRunExit, onCodeRunOutput, sendCodeRunInput, startCodeRun, stopCodeRun } from "../../lib/code-run-client";
import { expandRunCommand, runnerFor } from "../../lib/code-runner";
import { canFormatCode, formatCode } from "../../lib/code-format";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, PDF_EXTENSIONS, VIDEO_EXTENSIONS, visibleEntries } from "../../lib/entries";
import { useExplorerActions } from "../../lib/explorer-actions";
import { activeTab, emptyTabData, useExplorer } from "../../lib/explorer-store";
import { formatBytes, formatDateTime, plural } from "../../lib/format";
import { readText } from "../../lib/fs-client";
import { createLineTokenizer, supportsHighlight } from "../../lib/highlight";
import { iconKey, useThumbnail } from "../../lib/icons";
import { MarkdownView } from "../../lib/markdown";
import { messageOf } from "../../lib/message";
import { isArchiveFile, joinArchivePath, splitArchivePath } from "../../lib/paths";
import { Button } from "../Button";
import { FileIcon } from "./FileIcon";
import { QuickLookImageEditor } from "./QuickLookImageEditor";
import { focusPane } from "./Pane";

const QUICKLOOK_TEXT_LIMIT = 512 * 1024;
const VIEW_MODES = [
  { view: "edit", label: "Edit", icon: Pencil },
  { view: "split", label: "Split", icon: Columns2 },
  { view: "preview", label: "Preview", icon: Eye },
] as const;
type ViewMode = (typeof VIEW_MODES)[number]["view"];

export function QuickLookModal() {
  const { state } = useExplorer();
  return state.quickLook ? <QuickLookSession /> : null;
}

function QuickLookSession() {
  const { state, dispatch } = useExplorer();
  const [doc, setDoc] = useState<EditorDocument | null>(null);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<ViewMode>("edit");
  const [wrap, setWrap] = useState(false);
  const [running, setRunning] = useState(false);
  const [runCommand, setRunCommand] = useState("");
  const [runExit, setRunExit] = useState<number | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([]);
  const runIdRef = useRef<string | null>(null);
  const runningRef = useRef(false);
  const lineId = useRef(0);
  const backdropClick = useRef(false);
  const previewing = mode === "preview";
  const browsing = !doc || (previewing && doc.entry.extension === "svg");
  const dirty = doc && doc.draft !== normalized(doc.original);
  const canFormat = doc && !previewing && canFormatCode(doc.entry.extension.toLowerCase());
  const status = busy ? "Saving…" : formatting ? "Formatting…" : notice === "Saved" || notice === "Already formatted" ? notice : "";

  useEffect(() => {
    if (doc && !previewing && !pending && !busy) {
      document.getElementById("quick-look-input")?.focus();
    }
  }, [doc?.entry.path, mode, pending, busy]);

  const leave = (next: () => void) => {
    if (busy || pending) return;
    if (dirty) setPending(() => next);
    else next();
  };
  const actions = useExplorerActions();
  const quick = state.quickLook;
  const paneIndex = quick?.pane ?? 0;
  const pane = state.session.panes[paneIndex];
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

  const focusedPath = data?.focused && entries.some((e) => e.path === data.focused) ? data.focused : (data?.selected[0] ?? entries[0]?.path ?? null);
  const currentIndex = focusedPath ? entries.findIndex((e) => e.path === focusedPath) : -1;
  const entry = doc?.entry ?? (currentIndex >= 0 ? entries[currentIndex] : null);

  const [zoom, setZoom] = useState(1);
  const [imageSource, setImageSource] = useState<HTMLImageElement | null>(null);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [rawMd, setRawMd] = useState(false);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setImageSource(null);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    setDimensions(null);
    setRawMd(false);
  }, [entry?.path]);

  useEffect(() => {
    let live = true;
    const output = onCodeRunOutput((event) => {
      if (!live || !runningRef.current) return;
      if (runIdRef.current && event.id !== runIdRef.current) return;
      if (!runIdRef.current) runIdRef.current = event.id;
      appendTerminal(event.stream, event.text);
    });
    const exit = onCodeRunExit((event) => {
      if (!live || !runningRef.current) return;
      if (runIdRef.current && event.id !== runIdRef.current) return;
      runningRef.current = false;
      setRunning(false);
      setRunExit(event.code);
      if (event.error) {
        appendTerminal("stderr", `${event.error}\n`);
      } else {
        appendTerminal("system", event.code === null ? "\nStopped.\n" : `\nExited with code ${event.code}.\n`);
      }
    });
    return () => {
      live = false;
      runningRef.current = false;
      void stopCodeRun().catch(() => undefined);
      void output.then((stop) => stop());
      void exit.then((stop) => stop());
    };
  }, []);

  const appendTerminal = (stream: TerminalLine["stream"], text: string) => {
    if (!text) return;
    lineId.current += 1;
    const id = lineId.current;
    setTerminalLines((current) => {
      const next = [...current, { id, stream, text }];
      return next.length > 400 ? next.slice(next.length - 400) : next;
    });
  };

  const stopRun = () => {
    runningRef.current = false;
    void stopCodeRun().catch(() => undefined);
    setRunning(false);
  };

  const closeTerminal = () => {
    setTerminalOpen(false);
    setTerminalLines([]);
    setRunCommand("");
    setRunExit(null);
    runIdRef.current = null;
  };

  const close = () => {
    stopRun();
    closeTerminal();
    dispatch({ type: "quickLook", pane: null });
    window.setTimeout(() => focusPane(paneIndex), 0);
  };

  const formatDraft = async () => {
    const input = document.getElementById("quick-look-input");
    if (!doc || !canFormat || busy || pending || formatting || !(input instanceof HTMLTextAreaElement)) return;
    // A lazy formatter can finish after another edit, a save, or navigation.
    const stillEditing = () => input.isConnected && !input.readOnly && !input.closest("[inert], .hidden") && input.value === doc.draft;
    setFormatting(true);
    setNotice("");
    try {
      const result = await formatCode(doc.draft, doc.entry.extension.toLowerCase());
      if (!stillEditing()) return;
      input.focus();
      if (result === doc.draft) {
        setNotice("Already formatted");
        return;
      }
      const { selectionStart, selectionEnd, scrollTop } = input;
      input.select();
      // A single native replacement keeps the pre-format draft in WebView2's undo history.
      const inserted = document.execCommand("insertText", false, result);
      input.setSelectionRange(selectionStart, selectionEnd);
      input.scrollTop = scrollTop;
      if (!inserted) throw new Error("The editor could not apply the change.");
    } catch (error) {
      if (stillEditing()) setNotice(`Cannot format: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setFormatting(false);
    }
  };

  const persist = async (asCopy = false, after?: () => void) => {
    if (!doc || busy) return;
    setPending(null);
    if (!dirty && !asCopy) {
      after?.();
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const path = asCopy ? await save({ defaultPath: doc.entry.path }) : doc.entry.path;
      if (!path) return;
      const text = !dirty ? doc.original : doc.original.includes("\r\n") ? doc.draft.replaceAll("\n", "\r\n") : doc.draft;
      const size = await actions.saveDocument({
        path, text, encoding: doc.encoding,
        original: samePath(path, doc.entry.path) ? doc.original : null,
      });
      const name = nameOf(path);
      const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
      if (extension !== doc.entry.extension) setMode("edit");
      setDoc({ ...doc, original: text, entry: { ...doc.entry, path, size, name, extension } });
      setNotice("Saved");
      after?.();
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  };

  const startRun = async (path: string, command: string) => {
    setTerminalOpen(true);
    lineId.current = 1;
    setTerminalLines([{ id: 1, stream: "system", text: `> ${command}\n` }]);
    setRunExit(null);
    setRunCommand(command);
    runningRef.current = true;
    runIdRef.current = null;
    setRunning(true);
    try {
      const started = await startCodeRun(path, command);
      runIdRef.current = started.id;
    } catch (error) {
      runningRef.current = false;
      setRunning(false);
      appendTerminal("stderr", `${messageOf(error)}\n`);
    }
  };

  const runCurrent = () => {
    if (!entry || entry.isDir || busy || pending || running) return;
    if (splitArchivePath(entry.path)) return;
    const runner = runnerFor(entry.extension, state.settings.codeRunners);
    if (!runner) return;
    const path = doc?.entry.path ?? entry.path;
    const command = expandRunCommand(runner.command, path);
    const launch = () => void startRun(path, command);
    if (dirty) {
      void persist(false, launch);
      return;
    }
    launch();
  };

  const openExternal = () => {
    if (!entry) return;
    close();
    void actions.openEntry(paneIndex, entry);
  };

  const step = (delta: number) => {
    if (!tab || entries.length === 0) {
      return;
    }
    const base = currentIndex >= 0 ? currentIndex : 0;
    const nextIdx = (base + delta + entries.length) % entries.length;
    const nextEntry = entries[nextIdx];
    if (nextEntry && nextEntry.path !== entry?.path) {
      stopRun();
      closeTerminal();
      setDoc(null);
      setNotice("");
      setMode("edit");
      dispatch({ type: "select", tabId: tab.id, selected: [nextEntry.path], focused: nextEntry.path, anchor: nextEntry.path });
    }
  };

  useEffect(() => {
    if (!quick || imageSource) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (pending) {
        if (event.key === "Escape") {
          event.preventDefault();
          setPending(null);
        }
        return;
      }
      if (canFormat && event.shiftKey && event.altKey && !event.ctrlKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void formatDraft();
        return;
      }
      if (doc && event.ctrlKey && (event.key.toLowerCase() === "s" || event.key === "Enter")) {
        event.preventDefault();
        void persist(event.shiftKey && event.key !== "Enter", event.key === "Enter" ? close : undefined);
        return;
      }
      if (event.key === "F5" && entry && runnerFor(entry.extension, state.settings.codeRunners)) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) runCurrent();
        return;
      }
      if (event.key === "Escape" || (browsing && event.key === " " && !(event.target instanceof HTMLButtonElement))) {
        event.preventDefault();
        event.stopPropagation();
        leave(close);
        return;
      }
      if (!browsing || event.target instanceof HTMLButtonElement) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        leave(() => step(-1));
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        leave(() => step(1));
        return;
      }
      if (event.key === "Enter" && entry) {
        event.preventDefault();
        leave(openExternal);
        return;
      }
      if (event.key.toLowerCase() === "r") {
        setRotation((r) => (r + 90) % 360);
      } else if (event.key.toLowerCase() === "t") {
        setRawMd((v) => !v);
      } else if (event.key === "=" || event.key === "+") {
        setZoom((z) => Math.min(6, +(z * 1.25).toFixed(2)));
      } else if (event.key === "-") {
        setZoom((z) => Math.max(0.25, +(z / 1.25).toFixed(2)));
      } else if (event.key === "0") {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        setRotation(0);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  if (!quick || !entry) {
    return null;
  }

  const ext = entry.extension.toLowerCase();
  const canRun = !entry.isDir && !splitArchivePath(entry.path) && !!runnerFor(ext, state.settings.codeRunners);
  const isImage = !entry.isDir && IMAGE_EXTENSIONS.has(ext);
  const isVideo = !entry.isDir && VIDEO_EXTENSIONS.has(ext);
  const isAudio = !entry.isDir && AUDIO_EXTENSIONS.has(ext);
  const isPdf = !entry.isDir && PDF_EXTENSIONS.has(ext);
  const isArchive = !entry.isDir && isArchiveFile(entry.path);
  const isMarkdown = !entry.isDir && (ext === "md" || ext === "markdown");
  const isSvg = isImage && ext === "svg";
  const hasModes = !!doc && (isSvg || ext === "html" || ext === "htm");
  const showSvgControls = isSvg && mode !== "edit";
  const editImage = (
    <Button id="quick-look-edit-image" size="sm" variant="outline" disabled={!dimensions || busy}
      onClick={() => {
        const image = document.getElementById("quick-look-image");
        if (image instanceof HTMLImageElement && image.complete && image.naturalWidth) setImageSource(image);
      }}>
      <Pencil id="quick-look-edit-image-icon" className="size-3.5" />
      Edit image
    </Button>
  );
  const zoomControls = (
    <>
      <Button id="quick-look-zoom-out" variant="ghost" size="sm" title={browsing ? "Zoom out (-)" : "Zoom out"} onClick={() => setZoom((z) => Math.max(0.25, +(z / 1.25).toFixed(2)))}>
        <ZoomOut id="quick-look-zoom-out-icon" className="size-3.5" />
      </Button>
      <span id="quick-look-zoom-val" className="w-11 text-center text-xs text-zinc-400 tabular-nums">
        {Math.round(zoom * 100)}%
      </span>
      <Button id="quick-look-zoom-in" variant="ghost" size="sm" title={browsing ? "Zoom in (+)" : "Zoom in"} onClick={() => setZoom((z) => Math.min(6, +(z * 1.25).toFixed(2)))}>
        <ZoomIn id="quick-look-zoom-in-icon" className="size-3.5" />
      </Button>
    </>
  );
  const rotateControl = (
    <Button id="quick-look-rotate" variant="ghost" size="sm" className="justify-self-end" title={browsing ? "Rotate 90° (R)" : "Rotate 90°"} onClick={() => setRotation((r) => (r + 90) % 360)}>
      <RotateCw id="quick-look-rotate-icon" className="size-3.5" />
    </Button>
  );
  const media = (
    <QuickLookMedia
      key={entry.path}
      entry={entry}
      isImage={isImage}
      isVideo={isVideo}
      isAudio={isAudio}
      isPdf={isPdf}
      svgDraft={isSvg ? doc?.draft : undefined}
      zoom={zoom}
      rotation={rotation}
      pan={pan}
      onZoom={setZoom}
      onPan={setPan}
      onDimensions={setDimensions}
      dragRef={dragRef}
    />
  );

  return (
    <div
      id="quick-look-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Quick Look: ${entry.name}`}
      onPointerDownCapture={(event) => {
        backdropClick.current = event.target === event.currentTarget;
      }}
      onPointerUpCapture={(event) => {
        backdropClick.current &&= event.target === event.currentTarget;
      }}
      onClick={() => {
        if (backdropClick.current && !imageSource) leave(close);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
    >
      <div
        id="quick-look-modal"
        onClick={(event) => event.stopPropagation()}
        className="flex h-[min(88vh,54rem)] w-[min(92vw,74rem)] flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        {imageSource && (
          <QuickLookImageEditor image={imageSource} entry={entry} rotation={rotation} onClose={() => setImageSource(null)} />
        )}
        <div id="quick-look-viewer" className={imageSource ? "hidden" : "contents"}>
        {pending && (
          <div id="quick-look-prompt" role="alertdialog" aria-modal="true" aria-label="Unsaved changes"
            className="flex flex-wrap items-center justify-center gap-2 border-b border-zinc-700 p-3 text-sm text-zinc-100">
            Save changes to {entry.name}?
            <Button id="quick-look-cancel" autoFocus onClick={() => setPending(null)}>Cancel</Button>
            <Button id="quick-look-discard" onClick={() => { setPending(null); pending(); }}>Discard and Close</Button>
            <Button id="quick-look-confirm" variant="primary" onClick={() => void persist(false, pending)}>Save and Close</Button>
          </div>
        )}
        <header id="quick-look-header" inert={!!pending} className="grid min-h-11 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-zinc-800 px-3 py-1">
          <div id="quick-look-file" className="flex min-w-0 items-center gap-1">
            <FileIcon id="quick-look-icon" iconKey={iconKey(entry)} isDir={entry.isDir} className="mr-1 size-4 shrink-0" />
            <span id="quick-look-name" title={entry.name} className="truncate text-sm font-medium text-zinc-100">
              {entry.name}
            </span>
            <Button
              id="quick-look-open"
              variant="ghost"
              size="xs"
              className="size-6 shrink-0 p-0"
              aria-label="Open externally"
              title={browsing ? "Open externally (Enter)" : "Open externally"}
              onClick={() => leave(openExternal)}
            >
              <ExternalLink id="quick-look-open-icon" className="size-3.5" />
            </Button>
            {!entry.isDir && (
              <span id="quick-look-meta" className="hidden shrink-0 text-xs text-zinc-500 tabular-nums md:inline">
                {formatBytes(entry.size)}
                {dimensions && (!doc || mode !== "edit") ? ` · ${dimensions.width}×${dimensions.height}` : ""}
              </span>
            )}
          </div>

          <div id="quick-look-navigation" className="flex items-center gap-1">
            <Button id="quick-look-prev" variant="ghost" size="sm" title={browsing ? "Previous item (Left/Up)" : "Previous item"} onClick={() => leave(() => step(-1))}>
              <ChevronLeft id="quick-look-prev-icon" className="size-4" />
            </Button>
            {currentIndex >= 0 && (
              <span id="quick-look-position" className="text-xs text-zinc-400 tabular-nums">
                {currentIndex + 1} / {entries.length}
              </span>
            )}
            <Button id="quick-look-next" variant="ghost" size="sm" title={browsing ? "Next item (Right/Down)" : "Next item"} onClick={() => leave(() => step(1))}>
              <ChevronRight id="quick-look-next-icon" className="size-4" />
            </Button>
          </div>

          <div id="quick-look-actions" className="flex min-w-0 flex-wrap items-center justify-end gap-1">
            {isImage && !doc && <>{zoomControls}{rotateControl}{editImage}</>}
            {canRun && (
              <Button
                id="quick-look-run"
                size="sm"
                variant={running ? "outline" : "primary"}
                title={running ? "Stop" : "Run (F5)"}
                aria-label={running ? "Stop" : "Run"}
                disabled={busy || !!pending}
                onClick={() => (running ? stopRun() : runCurrent())}
              >
                {running ? <Square id="quick-look-run-icon" className="size-3.5" /> : <Play id="quick-look-run-icon" className="size-3.5" />}
                {running ? "Stop" : "Run"}
              </Button>
            )}
            {doc ? (
              <>
                {status && <span id="quick-look-status" role="status" className="text-xs text-zinc-400">{status}</span>}
                {canFormat && (
                  <Button id="quick-look-format" size="sm" variant="outline" title="Format code (Shift+Alt+F)"
                    aria-keyshortcuts="Shift+Alt+F" disabled={busy || formatting} onClick={() => void formatDraft()}>
                    <ListTree id="quick-look-format-icon" className="size-4" />
                    Format
                  </Button>
                )}
                {!previewing && <WordWrapToggle wrap={wrap} onToggle={() => {
                  setWrap(!wrap);
                  document.getElementById("quick-look-input")?.focus();
                }} />}
                {isMarkdown && (
                  <Button
                    id="quick-look-preview"
                    size="sm"
                    variant={previewing ? "primary" : "outline"}
                    className="size-7 p-0"
                    aria-label="Markdown preview"
                    aria-pressed={previewing}
                    title={previewing ? "Return to editor" : "Preview Markdown"}
                    onClick={() => setMode(previewing ? "edit" : "preview")}
                  >
                    <Eye id="quick-look-preview-icon" className="size-4" />
                  </Button>
                )}
                <Button
                  id="quick-look-discard-changes"
                  size="sm"
                  variant="outline"
                  className="size-7 p-0 enabled:hover:text-red-300"
                  aria-label="Discard changes"
                  title="Discard changes"
                  disabled={busy || !dirty}
                  onClick={() => {
                    setDoc({ ...doc, draft: normalized(doc.original) });
                    setNotice("");
                    if (!previewing) document.getElementById("quick-look-input")?.focus();
                  }}
                >
                  <Trash2 id="quick-look-discard-changes-icon" className="size-4" />
                </Button>
                <Button id="quick-look-save" size="sm" variant="primary" title="Ctrl+S" disabled={busy || !dirty} onClick={() => void persist()}>Save</Button>
              </>
            ) : isMarkdown ? (
              <Button id="quick-look-md-toggle" variant="outline" size="sm" title="Toggle Rendered/Raw (T)" onClick={() => setRawMd((v) => !v)}>
                {rawMd ? "Rendered" : "Raw"}
              </Button>
            ) : null}
            <Button id="quick-look-close" variant="secondary" size="sm" title={browsing ? "Close (Space / Esc)" : "Close (Esc)"} onClick={() => leave(close)}>
              <X id="quick-look-close-icon" className="size-4" />
              Close
            </Button>
          </div>
        </header>

        {hasModes && (
          <div id="quick-look-toolbar" inert={!!pending} className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-zinc-800 px-3 py-1.5">
            {showSvgControls && (
              <div id="quick-look-image-controls" className="flex items-center gap-1 justify-self-start">{zoomControls}</div>
            )}
            <div id="quick-look-modes" role="group" aria-label="View mode" className="col-start-2 flex gap-1 rounded-lg bg-zinc-950 p-0.5">
              {VIEW_MODES.map(({ view, label, icon: Icon }) => (
                <Button id={`quick-look-mode-${view}`} key={view} size="sm" variant={view === mode ? "primary" : "ghost"}
                  aria-pressed={view === mode} className="px-3" onClick={() => setMode(view)}>
                  <Icon id={`quick-look-mode-${view}-icon`} aria-hidden="true" className="size-3.5" />
                  {label}
                </Button>
              ))}
            </div>
            {showSvgControls && <div id="quick-look-svg-actions" className="flex justify-end gap-1">{rotateControl}{editImage}</div>}
          </div>
        )}

        {notice && !status && <p id="quick-look-save-error" role="alert" className="px-4 py-2 text-sm text-red-300">{notice}</p>}
        <div id="quick-look-stage" inert={!!pending} className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-950">
        <div id="quick-look-body" className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950">
          {doc ? (
            <>
              <div id="quick-look-source" className={cn("h-full min-w-0 flex-1", previewing && "hidden")}>
                <QuickLookEditor draft={doc.draft} locked={busy} wrap={wrap} extension={doc.entry.extension} onChange={(draft) => {
                  setDoc({ ...doc, draft });
                  setNotice("");
                }} />
              </div>
              {mode !== "edit" && (
                <div id="quick-look-draft-preview" className={cn("h-full min-w-0 flex-1 overflow-auto",
                  mode === "split" && "border-l border-zinc-700", isMarkdown && "px-6 py-4")}>
                  {isSvg ? media : isMarkdown ? (
                    <MarkdownView idPrefix="quick-look" source={doc.draft} />
                  ) : (
                    <StaticHtmlPreview draft={doc.draft} />
                  )}
                </div>
              )}
            </>
          ) : entry.isDir ? (
            <div id="quick-look-folder" className="flex flex-col items-center gap-3 p-8 text-center">
              <FileIcon id="quick-look-folder-icon" iconKey={iconKey(entry)} isDir className="size-20" />
              <p id="quick-look-folder-path" className="max-w-lg break-all text-sm text-zinc-200">
                {entry.path}
              </p>
              <p id="quick-look-folder-mod" className="text-xs text-zinc-500">
                Modified {formatDateTime(entry.modified)}
              </p>
              <Button
                id="quick-look-folder-open"
                variant="primary"
                size="sm"
                onClick={() => {
                  close();
                  actions.openFolder(paneIndex, entry.path);
                }}
              >
                <FolderOpen id="quick-look-folder-open-icon" className="size-4" />
                Open folder
              </Button>
            </div>
          ) : isArchive ? (
            <QuickLookArchive
              archivePath={entry.path}
              onOpenArchive={() => {
                close();
                actions.openFolder(paneIndex, joinArchivePath(entry.path, ""));
              }}
              onExtractSmart={() => {
                close();
                void actions.extractSmart(paneIndex, entry.path, false);
              }}
            />
          ) : isSvg && !entry.link && !splitArchivePath(entry.path) && entry.size <= QUICKLOOK_TEXT_LIMIT ? (
            <QuickLookText key={entry.path} entry={entry} rawMd={false} imageFallback={media} onEdit={(source) => {
              setMode("preview");
              setDoc(source);
            }} />
          ) : isImage || isVideo || isAudio || isPdf ? (
            media
          ) : (
            <QuickLookText key={entry.path} onEdit={setDoc} entry={entry} rawMd={rawMd} />
          )}
        </div>
        {terminalOpen && (
          <QuickLookTerminal
            command={runCommand}
            running={running}
            exitCode={runExit}
            lines={terminalLines}
            onStop={stopRun}
            onClose={closeTerminal}
            onInput={(text) => {
              void sendCodeRunInput(text).catch((error) => appendTerminal("stderr", `${messageOf(error)}\n`));
            }}
          />
        )}
        </div>
        </div>
      </div>
    </div>
  );
}

function usePreviewDraft(draft: string | undefined) {
  const [source, setSource] = useState(draft);
  useEffect(() => {
    const timer = window.setTimeout(() => setSource(draft), 150);
    return () => window.clearTimeout(timer);
  }, [draft]);
  return source;
}

function StaticHtmlPreview({ draft }: { draft: string }) {
  const source = usePreviewDraft(draft);
  const html = useMemo(() => {
    // Strip navigation in a detached document. The sandbox and CSP isolate the rendered copy.
    const root = document.implementation.createHTMLDocument().documentElement;
    root.innerHTML = source ?? "";
    root.querySelectorAll("base, meta, script, link, iframe, object, embed").forEach((node) => node.remove());
    root.querySelectorAll("a, area").forEach((node) => {
      node.removeAttribute("href");
      node.removeAttribute("xlink:href");
    });
    const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
    return `<!doctype html><meta id="quick-look-html-policy" http-equiv="Content-Security-Policy" content="${policy}">${root.innerHTML}`;
  }, [source]);
  return (
    <iframe id="quick-look-html" title="Static HTML preview" sandbox="" referrerPolicy="no-referrer"
      srcDoc={html} className="block h-full w-full border-0 bg-white" />
  );
}

function QuickLookMedia({
  entry,
  svgDraft,
  isImage,
  isVideo,
  isAudio,
  isPdf,
  zoom,
  rotation,
  pan,
  onZoom,
  onPan,
  onDimensions,
  dragRef,
}: {
  entry: FsEntry;
  svgDraft?: string;
  isImage: boolean;
  isVideo: boolean;
  isAudio: boolean;
  isPdf: boolean;
  zoom: number;
  rotation: number;
  pan: { x: number; y: number };
  onZoom: (updater: (z: number) => number) => void;
  onPan: (next: { x: number; y: number }) => void;
  onDimensions: (dims: { width: number; height: number } | null) => void;
  dragRef: { current: { x: number; y: number; ox: number; oy: number } | null };
}) {
  const [resolved, setResolved] = useState("");
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const svg = usePreviewDraft(svgDraft);
  const virtual = splitArchivePath(entry.path);

  useEffect(() => {
    if (svg !== undefined) {
      // Keep SVG markup in an image context, never in the app's DOM.
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      setResolved(url);
      return () => URL.revokeObjectURL(url);
    }
    if (!virtual) {
      setResolved(convertFileSrc(entry.path));
      return;
    }
    setResolved("");
    let live = true;
    void extractArchiveTemp(virtual.archive, virtual.inner)
      .then((temp) => {
        if (live) {
          setResolved(convertFileSrc(temp));
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [entry.path, virtual?.archive, virtual?.inner, svg]);

  if (!resolved) {
    return <Loader2 id="quick-look-media-loading" className="size-6 animate-spin text-zinc-500" />;
  }

  const src = resolved;
  if (isImage) {
    if (failedImage === src) {
      return (
        <p id="quick-look-image-error" role="status" className="grid h-full place-items-center p-4 text-sm text-zinc-400">
          {svg !== undefined ? "Unable to preview SVG. Check the markup." : "Unable to preview image."}
        </p>
      );
    }
    return (
      <div
        id="quick-look-image-stage"
        onWheel={(event) => {
          event.preventDefault();
          const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
          onZoom((z) => Math.max(0.25, Math.min(6, +(z * factor).toFixed(2))));
        }}
        onPointerDown={(event) => {
          if (zoom <= 1) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = { x: event.clientX, y: event.clientY, ox: pan.x, oy: pan.y };
        }}
        onPointerMove={(event) => {
          if (!dragRef.current) {
            return;
          }
          onPan({
            x: dragRef.current.ox + (event.clientX - dragRef.current.x),
            y: dragRef.current.oy + (event.clientY - dragRef.current.y),
          });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        className={cn("checker-bg flex h-full w-full items-center justify-center overflow-hidden", zoom > 1 && "cursor-grab active:cursor-grabbing")}
      >
        <img
          id="quick-look-image"
          crossOrigin="anonymous"
          src={src}
          alt={entry.name}
          draggable={false}
          onError={() => { setFailedImage(src); onDimensions(null); }}
          onLoad={(event) => onDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
          }}
          className="max-h-full max-w-full object-contain transition-transform duration-75"
        />
      </div>
    );
  }
  if (isVideo) {
    return <video id="quick-look-video" src={src} controls autoPlay className="h-full w-full bg-black object-contain" />;
  }
  if (isAudio) {
    return (
      <div id="quick-look-audio-stage" className="flex w-full max-w-lg flex-col items-center gap-4 p-8">
        <FileIcon id="quick-look-audio-icon" iconKey={iconKey(entry)} isDir={false} className="size-20" />
        <audio id="quick-look-audio" src={src} controls autoPlay className="w-full" />
      </div>
    );
  }
  if (isPdf) {
    return <iframe id="quick-look-pdf" src={src} title={entry.name} className="h-full w-full border-0 bg-white" />;
  }
  return null;
}

function QuickLookArchive({
  archivePath,
  onOpenArchive,
  onExtractSmart,
}: {
  archivePath: string;
  onOpenArchive: () => void;
  onExtractSmart: () => void;
}) {
  const [listing, setListing] = useState<DirListing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void listArchive(archivePath, "")
      .then((res) => {
        if (live) {
          setListing(res);
        }
      })
      .catch((err) => {
        if (live) {
          setError(String(err));
        }
      });
    return () => {
      live = false;
    };
  }, [archivePath]);

  if (error) {
    return <p id="quick-look-archive-error" className="p-6 text-sm text-red-300">{error}</p>;
  }
  if (!listing) {
    return <Loader2 id="quick-look-archive-loading" className="size-6 animate-spin text-zinc-500" />;
  }

  return (
    <div id="quick-look-archive" className="flex h-full w-full flex-col">
      <div id="quick-look-archive-bar" className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/50 px-4 py-2 text-xs">
        <span id="quick-look-archive-summary" className="flex items-center gap-2 text-zinc-300">
          <Archive id="quick-look-archive-glyph" className="size-4 text-amber-300" />
          {plural(listing.entries.length, "top-level item")}
        </span>
        <div id="quick-look-archive-btns" className="flex items-center gap-2">
          <Button id="quick-look-archive-extract" variant="outline" size="sm" onClick={onExtractSmart}>
            Extract here (smart)
          </Button>
          <Button id="quick-look-archive-open" variant="primary" size="sm" onClick={onOpenArchive}>
            Browse archive
          </Button>
        </div>
      </div>
      <div id="quick-look-archive-list" className="min-h-0 flex-1 divide-y divide-zinc-900 overflow-y-auto px-4 py-2 text-sm">
        {listing.entries.map((item, idx) => (
          <div id={`quick-look-arch-${idx}`} key={item.path} className="flex items-center gap-3 py-1.5 text-zinc-200">
            {item.isDir ? <Folder id={`quick-look-arch-${idx}-icon`} className="size-4 text-amber-300" /> : <File id={`quick-look-arch-${idx}-icon`} className="size-4 text-zinc-400" />}
            <span id={`quick-look-arch-${idx}-name`} className="min-w-0 flex-1 truncate">{item.name}</span>
            <span id={`quick-look-arch-${idx}-size`} className="text-xs text-zinc-500 tabular-nums">{item.isDir ? "Folder" : formatBytes(item.size)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickLookText({ entry, rawMd, onEdit, imageFallback }: {
  entry: FsEntry;
  rawMd: boolean;
  onEdit: (doc: EditorDocument) => void;
  imageFallback?: ReactNode;
}) {
  const [preview, setPreview] = useState<TextPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const thumb = useThumbnail(imageFallback || splitArchivePath(entry.path) ? null : entry.path, 512, entry.modified);

  useEffect(() => {
    let live = true;
    setPreview(null);
    setError(null);
    const virtual = splitArchivePath(entry.path);
    const loader = virtual ? readArchiveText(virtual.archive, virtual.inner, QUICKLOOK_TEXT_LIMIT) : readText(entry.path, QUICKLOOK_TEXT_LIMIT);
    void loader
      .then((res) => {
        if (live) {
          if (!virtual && !entry.link && !res.binary && !res.truncated && res.encoding) {
            onEdit({ entry, original: res.text, draft: normalized(res.text), encoding: res.encoding });
          } else {
            setPreview(res);
          }
        }
      })
      .catch((err) => {
        if (live) {
          setError(String(err));
        }
      });
    return () => {
      live = false;
    };
  }, [entry.path, entry.modified]);

  if (imageFallback && (preview || error)) return imageFallback;
  if (error) {
    return <p id="quick-look-text-error" className="p-6 text-sm text-red-300">{error}</p>;
  }
  if (!preview) {
    return <Loader2 id="quick-look-text-loading" className="size-6 animate-spin text-zinc-500" />;
  }
  if (preview.binary) {
    return (
      <div id="quick-look-binary" className="flex flex-col items-center gap-3 p-8 text-center">
        {thumb ? (
          <img id="quick-look-binary-thumb" src={thumb} alt="" className="max-h-72 max-w-full object-contain" />
        ) : (
          <FileIcon id="quick-look-binary-icon" iconKey={iconKey(entry)} isDir={false} className="size-20" />
        )}
        <p id="quick-look-binary-note" className="text-xs text-zinc-400">
          Binary file ({formatBytes(entry.size)}) · Press Enter to open with default app
        </p>
      </div>
    );
  }

  const reason = preview.truncated ? "Partial preview" : splitArchivePath(entry.path) ? "Archive entry" : entry.link ? "Linked file" : "Unsupported encoding";
  const banner = <p id="quick-look-read-only" className="mb-2 text-xs text-amber-300">{reason} · Read only</p>;
  const isMd = entry.extension === "md" || entry.extension === "markdown";
  if (isMd && !rawMd) {
    return (
      <div id="quick-look-md-scroll" className="h-full w-full overflow-y-auto px-6 py-4">
        {banner}
        <MarkdownView idPrefix="quick-look" source={preview.text} />
      </div>
    );
  }

  const lines = preview.text.split(/\r?\n/);
  const tokenize = supportsHighlight(entry.extension) ? createLineTokenizer(entry.extension) : null;

  return (
    <div id="quick-look-text-scroll" className="h-full w-full overflow-auto p-4">
      {banner}
      <pre id="quick-look-text-pre" className="m-0 font-mono text-xs leading-5 text-zinc-200 select-text">
        {lines.map((line, idx) => (
          <div id={`quick-look-line-${idx}`} key={idx} className="flex">
            <span id={`quick-look-line-${idx}-num`} className="mr-4 w-10 shrink-0 text-right text-zinc-600 select-none">
              {idx + 1}
            </span>
            <span id={`quick-look-line-${idx}-code`} className="whitespace-pre">
              {tokenize
                ? tokenize(line || " ").map((span, sIdx) =>
                    span.cls ? (
                      <span id={`quick-look-line-${idx}-s-${sIdx}`} key={sIdx} className={span.cls}>
                        {span.text}
                      </span>
                    ) : (
                      span.text
                    ),
                  )
                : line || " "}
            </span>
          </div>
        ))}
      </pre>
    </div>
  );
}
