import { convertFileSrc } from "@tauri-apps/api/core";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  ExternalLink,
  File,
  Folder,
  FolderOpen,
  Loader2,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DirListing, FsEntry, TextPreview } from "../../../../types/explorer";
import { extractArchiveTemp, listArchive, readArchiveText } from "../../lib/archive-client";
import { cn } from "../../lib/cn";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, PDF_EXTENSIONS, VIDEO_EXTENSIONS, visibleEntries } from "../../lib/entries";
import { useExplorerActions } from "../../lib/explorer-actions";
import { activeTab, emptyTabData, useExplorer } from "../../lib/explorer-store";
import { formatBytes, formatDateTime, plural } from "../../lib/format";
import { readText } from "../../lib/fs-client";
import { supportsHighlight, tokenizeLine } from "../../lib/highlight";
import { iconKey, useThumbnail } from "../../lib/icons";
import { MarkdownView } from "../../lib/markdown";
import { isArchiveFile, joinArchivePath, splitArchivePath } from "../../lib/paths";
import { Button } from "../Button";
import { FileIcon } from "./FileIcon";
import { focusPane } from "./Pane";

const QUICKLOOK_TEXT_LIMIT = 512 * 1024;

export function QuickLookModal() {
  const { state, dispatch } = useExplorer();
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
  const entry = currentIndex >= 0 ? entries[currentIndex] : null;

  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [rawMd, setRawMd] = useState(false);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    setDimensions(null);
    setRawMd(false);
  }, [entry?.path]);

  const close = () => {
    dispatch({ type: "quickLook", pane: null });
    window.setTimeout(() => focusPane(paneIndex), 0);
  };

  const step = (delta: number) => {
    if (!tab || entries.length === 0) {
      return;
    }
    const base = currentIndex >= 0 ? currentIndex : 0;
    const nextIdx = (base + delta + entries.length) % entries.length;
    const nextEntry = entries[nextIdx];
    if (nextEntry) {
      dispatch({ type: "select", tabId: tab.id, selected: [nextEntry.path], focused: nextEntry.path, anchor: nextEntry.path });
    }
  };

  useEffect(() => {
    if (!quick) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        step(-1);
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        step(1);
        return;
      }
      if (event.key === "Enter" && entry) {
        event.preventDefault();
        close();
        void actions.openEntry(paneIndex, entry);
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
  }, [quick, entry, currentIndex, entries, paneIndex]);

  if (!quick || !entry) {
    return null;
  }

  const ext = entry.extension.toLowerCase();
  const isImage = !entry.isDir && IMAGE_EXTENSIONS.has(ext);
  const isVideo = !entry.isDir && VIDEO_EXTENSIONS.has(ext);
  const isAudio = !entry.isDir && AUDIO_EXTENSIONS.has(ext);
  const isPdf = !entry.isDir && PDF_EXTENSIONS.has(ext);
  const isArchive = !entry.isDir && isArchiveFile(entry.path);
  const isMarkdown = !entry.isDir && (ext === "md" || ext === "markdown");

  return (
    <div
      id="quick-look-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Quick Look: ${entry.name}`}
      onClick={close}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
    >
      <div
        id="quick-look-modal"
        onClick={(event) => event.stopPropagation()}
        className="flex h-[min(88vh,54rem)] w-[min(92vw,74rem)] flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <header id="quick-look-header" className="flex h-11 shrink-0 items-center gap-2 border-b border-zinc-800 px-3">
          <FileIcon id="quick-look-icon" iconKey={iconKey(entry)} isDir={entry.isDir} className="size-4 shrink-0" />
          <span id="quick-look-name" className="min-w-0 truncate text-sm font-medium text-zinc-100">
            {entry.name}
          </span>
          <span id="quick-look-meta" className="shrink-0 text-xs text-zinc-500 tabular-nums">
            {currentIndex >= 0 ? `${currentIndex + 1} / ${entries.length}` : ""}
            {!entry.isDir ? ` · ${formatBytes(entry.size)}` : ""}
            {dimensions ? ` · ${dimensions.width}×${dimensions.height}` : ""}
          </span>

          <div id="quick-look-actions" className="ml-auto flex shrink-0 items-center gap-1">
            {isImage ? (
              <>
                <Button id="quick-look-zoom-out" variant="ghost" size="sm" title="Zoom out (-)" onClick={() => setZoom((z) => Math.max(0.25, +(z / 1.25).toFixed(2)))}>
                  <ZoomOut id="quick-look-zoom-out-icon" className="size-3.5" />
                </Button>
                <span id="quick-look-zoom-val" className="w-11 text-center text-xs text-zinc-400 tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <Button id="quick-look-zoom-in" variant="ghost" size="sm" title="Zoom in (+)" onClick={() => setZoom((z) => Math.min(6, +(z * 1.25).toFixed(2)))}>
                  <ZoomIn id="quick-look-zoom-in-icon" className="size-3.5" />
                </Button>
                <Button id="quick-look-rotate" variant="ghost" size="sm" title="Rotate 90° (R)" onClick={() => setRotation((r) => (r + 90) % 360)}>
                  <RotateCw id="quick-look-rotate-icon" className="size-3.5" />
                </Button>
              </>
            ) : null}
            {isMarkdown ? (
              <Button id="quick-look-md-toggle" variant="outline" size="sm" title="Toggle Rendered/Raw (T)" onClick={() => setRawMd((v) => !v)}>
                {rawMd ? "Rendered" : "Raw"}
              </Button>
            ) : null}
            <Button id="quick-look-prev" variant="ghost" size="sm" title="Previous item (Left/Up)" onClick={() => step(-1)}>
              <ChevronLeft id="quick-look-prev-icon" className="size-4" />
            </Button>
            <Button id="quick-look-next" variant="ghost" size="sm" title="Next item (Right/Down)" onClick={() => step(1)}>
              <ChevronRight id="quick-look-next-icon" className="size-4" />
            </Button>
            <Button id="quick-look-copy" variant="ghost" size="sm" title="Copy path" onClick={() => void actions.copyText(entry.path, "path")}>
              <ClipboardCopy id="quick-look-copy-icon" className="size-3.5" />
            </Button>
            <Button
              id="quick-look-open"
              variant="outline"
              size="sm"
              title="Open (Enter)"
              onClick={() => {
                close();
                void actions.openEntry(paneIndex, entry);
              }}
            >
              <ExternalLink id="quick-look-open-icon" className="size-3.5" />
              Open
            </Button>
            <Button id="quick-look-close" variant="ghost" size="sm" title="Close (Space / Esc)" onClick={close}>
              <X id="quick-look-close-icon" className="size-4" />
            </Button>
          </div>
        </header>

        <div id="quick-look-body" className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950">
          {entry.isDir ? (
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
          ) : isImage || isVideo || isAudio || isPdf ? (
            <QuickLookMedia
              entry={entry}
              isImage={isImage}
              isVideo={isVideo}
              isAudio={isAudio}
              isPdf={isPdf}
              zoom={zoom}
              rotation={rotation}
              pan={pan}
              onZoom={setZoom}
              onPan={setPan}
              onDimensions={setDimensions}
              dragRef={dragRef}
            />
          ) : (
            <QuickLookText entry={entry} rawMd={rawMd} />
          )}
        </div>
      </div>
    </div>
  );
}

function QuickLookMedia({
  entry,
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
  isImage: boolean;
  isVideo: boolean;
  isAudio: boolean;
  isPdf: boolean;
  zoom: number;
  rotation: number;
  pan: { x: number; y: number };
  onZoom: (updater: (z: number) => number) => void;
  onPan: (next: { x: number; y: number }) => void;
  onDimensions: (dims: { width: number; height: number }) => void;
  dragRef: { current: { x: number; y: number; ox: number; oy: number } | null };
}) {
  const [resolved, setResolved] = useState("");
  const virtual = splitArchivePath(entry.path);

  useEffect(() => {
    setResolved("");
    if (!virtual) {
      setResolved(entry.path);
      return;
    }
    let live = true;
    void extractArchiveTemp(virtual.archive, virtual.inner)
      .then((temp) => {
        if (live) {
          setResolved(temp);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [entry.path, virtual?.archive, virtual?.inner]);

  if (!resolved) {
    return <Loader2 id="quick-look-media-loading" className="size-6 animate-spin text-zinc-500" />;
  }

  const src = convertFileSrc(resolved);
  if (isImage) {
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
          src={src}
          alt={entry.name}
          draggable={false}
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

function QuickLookText({ entry, rawMd }: { entry: FsEntry; rawMd: boolean }) {
  const [preview, setPreview] = useState<TextPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const thumb = useThumbnail(splitArchivePath(entry.path) ? null : entry.path, 512, entry.modified);

  useEffect(() => {
    let live = true;
    setPreview(null);
    setError(null);
    const virtual = splitArchivePath(entry.path);
    const loader = virtual ? readArchiveText(virtual.archive, virtual.inner, QUICKLOOK_TEXT_LIMIT) : readText(entry.path, QUICKLOOK_TEXT_LIMIT);
    void loader
      .then((res) => {
        if (live) {
          setPreview(res);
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

  const isMd = entry.extension === "md" || entry.extension === "markdown";
  if (isMd && !rawMd) {
    return (
      <div id="quick-look-md-scroll" className="h-full w-full overflow-y-auto px-6 py-4">
        <MarkdownView idPrefix="quick-look" source={preview.text} />
      </div>
    );
  }

  const lines = preview.text.split(/\r?\n/);
  const highlight = supportsHighlight(entry.extension);

  return (
    <div id="quick-look-text-scroll" className="h-full w-full overflow-auto p-4">
      <pre id="quick-look-text-pre" className="m-0 font-mono text-xs leading-5 text-zinc-200 select-text">
        {lines.map((line, idx) => (
          <div id={`quick-look-line-${idx}`} key={idx} className="flex">
            <span id={`quick-look-line-${idx}-num`} className="mr-4 w-10 shrink-0 text-right text-zinc-600 select-none">
              {idx + 1}
            </span>
            <span id={`quick-look-line-${idx}-code`} className="whitespace-pre">
              {highlight
                ? tokenizeLine(line || " ", entry.extension).map((span, sIdx) =>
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
