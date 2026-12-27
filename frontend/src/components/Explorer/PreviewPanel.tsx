import { convertFileSrc } from "@tauri-apps/api/core";
import { Archive, Calculator, ChevronDown, ChevronUp, File, Folder, Loader2, X } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import type { DirListing, FsEntry, TextPreview } from "../../../../types/explorer";
import { extractArchiveTemp, listArchive, readArchiveText } from "../../lib/archive-client";
import { cn } from "../../lib/cn";
import { deferred } from "../../lib/deferred";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, PDF_EXTENSIONS, VIDEO_EXTENSIONS, displayName } from "../../lib/entries";
import { activeTab, useExplorer } from "../../lib/explorer-store";
import { useExplorerActions } from "../../lib/explorer-actions";
import { formatBytes, plural } from "../../lib/format";
import { readText } from "../../lib/fs-client";
import { supportsHighlight, tokenizeLine } from "../../lib/highlight";
import { iconKey, useIcon, useThumbnail } from "../../lib/icons";
import { isArchiveFile, isArchiveVirtualPath, joinArchivePath, pathKey, splitArchivePath } from "../../lib/paths";
import { storageMeasure } from "../../lib/storage-client";
import { FileIcon } from "./FileIcon";
import { PropertiesTable } from "./PropertiesTable";

const MarkdownView = deferred(() => import("../../lib/markdown").then((module) => module.MarkdownView));

const TEXT_LIMIT = 256 * 1024;
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "log", "csv", "tsv", "json", "jsonc", "json5", "xml", "yaml", "yml", "toml", "ini", "cfg", "conf", "env",
  "js", "jsx", "mjs", "cjs", "ts", "tsx", "css", "scss", "less", "html", "htm", "vue", "svelte", "rs", "go", "py", "rb", "php",
  "java", "kt", "kts", "c", "h", "cpp", "hpp", "cc", "cs", "fs", "swift", "m", "sh", "bash", "zsh", "ps1", "psm1", "bat", "cmd",
  "sql", "lua", "r", "dart", "gradle", "properties", "gitignore", "gitattributes", "editorconfig", "dockerfile", "makefile", "lock",
  "srt", "vtt", "nfo", "reg", "inf", "kicad_sch", "kicad_pcb", "kicad_pro", "gcode",
]);

type Kind = "image" | "video" | "audio" | "pdf" | "text" | "archive" | "other";

function previewKind(entry: FsEntry): Kind {
  const ext = entry.extension;
  if (isArchiveFile(entry.path)) {
    return "archive";
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  if (VIDEO_EXTENSIONS.has(ext)) {
    return "video";
  }
  if (AUDIO_EXTENSIONS.has(ext)) {
    return "audio";
  }
  if (PDF_EXTENSIONS.has(ext)) {
    return "pdf";
  }
  if (TEXT_EXTENSIONS.has(ext) || !ext || entry.name.startsWith(".")) {
    return "text";
  }
  return "other";
}

type PreviewPanelProps = {
  pane: number;
  placement: "side" | "bottom";
  width?: number;
  height?: number;
  /** Bottom preview folded to the title bar. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
};

/** Preview of the focused item in one pane, either beside the panes or along the bottom of one. */
export function PreviewPanel({ pane, placement, width, height, collapsed = false, onToggleCollapsed }: PreviewPanelProps) {
  const { state } = useExplorer();
  const actions = useExplorerActions();
  const id = `pane-${pane}-preview`;
  const paneState = state.session.panes[pane] ?? state.session.panes[0];
  const tab = activeTab(paneState);
  const data = state.tabs[tab.id];
  const listing = data?.listing ?? null;
  const selected = data?.selected ?? [];
  const selectedEntries = listing ? listing.entries.filter((each) => selected.includes(each.path)) : [];
  const focusedPath = data?.focused && selected.includes(data.focused) ? data.focused : (selected[0] ?? null);
  const entry = focusedPath ? (listing?.entries.find((each) => each.path === focusedPath) ?? null) : null;
  const selectedCount = selected.length;
  const compact = placement === "bottom";

  return (
    <aside
      id={id}
      aria-label={`Preview for pane ${pane + 1}`}
      style={placement === "side" ? { width } : collapsed ? undefined : { height }}
      className={cn("flex min-h-0 min-w-0 shrink-0 flex-col bg-zinc-900/40", placement === "side" ? "h-full" : "w-full border-t border-zinc-800")}
    >
      <header
        id={`${id}-header`}
        className={cn(
          "flex h-6 shrink-0 items-center text-xs font-semibold tracking-wide text-zinc-500 uppercase",
          compact ? "" : "gap-2 px-3",
          collapsed ? "" : "border-b border-zinc-800",
        )}
      >
        {compact ? (
          <button
            id={`${id}-collapse`}
            type="button"
            title={collapsed ? "Expand preview" : "Collapse preview"}
            aria-label={collapsed ? "Expand preview" : "Collapse preview"}
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
            className="flex h-full w-full items-center gap-2 px-3 text-left hover:bg-zinc-800 hover:text-zinc-200"
          >
            <span id={`${id}-title`} className="flex-1">
              Preview
            </span>
            {collapsed ? (
              <ChevronUp id={`${id}-collapse-icon`} className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown id={`${id}-collapse-icon`} className="size-3.5" aria-hidden="true" />
            )}
          </button>
        ) : (
          <>
            <span id={`${id}-title`} className="flex-1">
              Preview
            </span>
            <button
              id={`${id}-close`}
              type="button"
              title="Hide preview (F3)"
              aria-label="Hide preview"
              onClick={() => actions.toggleSetting("previewVisible")}
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X id={`${id}-close-icon`} className="size-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </header>
      {collapsed ? null : (
      <div id={`${id}-body`} className="min-h-0 flex-1 overflow-y-auto">
        {selectedEntries.length > 1 ? (
          <SelectionSummary idPrefix={id} tabId={tab.id} entries={selectedEntries} sizes={data?.sizes ?? {}} />
        ) : entry ? (
          <EntryPreview
            key={entry.path}
            idPrefix={id}
            pane={pane}
            compact={compact}
            entry={entry}
            showExtensions={state.settings.showExtensions}
            measured={data?.sizes[pathKey(entry.path)] ?? null}
          />
        ) : tab.kind === "folder" && listing ? (
          <FolderSummary idPrefix={id} entries={listing.entries} selectedCount={selectedCount} path={tab.path} free={listing.free} total={listing.total} />
        ) : (
          <p id={`${id}-empty`} className="p-4 text-sm text-zinc-500">
            Select a file to preview it.
          </p>
        )}
      </div>
      )}
    </aside>
  );
}

function FolderSummary({
  idPrefix,
  entries,
  selectedCount,
  path,
  free,
  total,
}: {
  idPrefix: string;
  entries: FsEntry[];
  selectedCount: number;
  path: string;
  free: number | null;
  total: number | null;
}) {
  const folders = entries.filter((entry) => entry.isDir).length;
  const files = entries.length - folders;
  const bytes = entries.reduce((sum, entry) => sum + (entry.isDir ? 0 : entry.size), 0);
  const icon = useIcon(path || "<folder>");
  return (
    <div id={`${idPrefix}-folder`} className="flex flex-col items-center gap-3 p-4 text-center">
      {icon ? <img id={`${idPrefix}-folder-icon`} src={icon} alt="" className="size-16 object-contain" /> : null}
      <p id={`${idPrefix}-folder-path`} className="break-all text-sm text-zinc-200">
        {path}
      </p>
      <p id={`${idPrefix}-folder-counts`} className="text-xs text-zinc-400">
        {plural(folders, "folder")} · {plural(files, "file")} · {formatBytes(bytes)} in files
      </p>
      {selectedCount > 1 ? (
        <p id={`${idPrefix}-folder-selected`} className="text-xs text-sky-300">
          {selectedCount.toLocaleString()} items selected
        </p>
      ) : null}
      {free !== null && total ? (
        <p id={`${idPrefix}-folder-space`} className="text-xs text-zinc-500">
          {formatBytes(free)} free of {formatBytes(total)}
        </p>
      ) : null}
    </div>
  );
}

/** Counts and size for every selected item, instead of the one that was focused last. */
function SelectionSummary({
  idPrefix,
  tabId,
  entries,
  sizes,
}: {
  idPrefix: string;
  tabId: string;
  entries: FsEntry[];
  sizes: Record<string, number>;
}) {
  const { dispatch } = useExplorer();
  const [measuring, setMeasuring] = useState(false);
  const folders = entries.filter((entry) => entry.isDir);
  const files = entries.length - folders.length;
  const fileBytes = entries.reduce((sum, entry) => sum + (entry.isDir ? 0 : entry.size), 0);
  let folderBytes = 0;
  let measuredFolders = 0;
  for (const folder of folders) {
    const size = sizes[pathKey(folder.path)];
    if (size !== undefined) {
      folderBytes += size;
      measuredFolders += 1;
    }
  }
  const unmeasured = folders.length - measuredFolders;
  const known = fileBytes + folderBytes;
  const sizeValue =
    unmeasured === 0
      ? `${formatBytes(known)} (${known.toLocaleString()} bytes)`
      : known > 0
        ? `${formatBytes(known)} · ${plural(unmeasured, "folder")} not measured`
        : `${plural(unmeasured, "folder")} not measured`;
  const rows: [string, string][] = [
    ["Items", entries.length.toLocaleString()],
    ["Folders", folders.length.toLocaleString()],
    ["Files", files.toLocaleString()],
    ["Size", sizeValue],
  ];

  const measure = async () => {
    const pending = folders.filter((folder) => sizes[pathKey(folder.path)] === undefined);
    if (pending.length === 0) {
      return;
    }
    setMeasuring(true);
    try {
      const measured = await storageMeasure(pending.map((folder) => folder.path));
      const next: Record<string, number> = {};
      for (const item of measured) {
        next[pathKey(item.path)] = item.size;
      }
      dispatch({ type: "sizes", tabId, sizes: next });
    } catch {
      // Known file sizes stay on screen.
    } finally {
      setMeasuring(false);
    }
  };

  return (
    <div id={`${idPrefix}-selection`} className="flex flex-col gap-3 p-3">
      <p id={`${idPrefix}-selection-title`} className="text-sm font-medium text-zinc-100">
        {plural(entries.length, "item")} selected
      </p>
      <dl id={`${idPrefix}-selection-stats`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        {rows.map(([label, value]) => {
          const key = label.toLowerCase();
          return (
            <div id={`${idPrefix}-selection-${key}`} key={label} className="contents">
              <dt id={`${idPrefix}-selection-${key}-label`} className="text-zinc-500">
                {label}
              </dt>
              <dd id={`${idPrefix}-selection-${key}-value`} className="m-0 break-words text-zinc-200 select-text">
                {value}
              </dd>
            </div>
          );
        })}
      </dl>
      {unmeasured > 0 ? (
        <button
          id={`${idPrefix}-selection-measure`}
          type="button"
          disabled={measuring}
          onClick={() => void measure()}
          className="flex w-fit items-center gap-1.5 rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
        >
          {measuring ? (
            <Loader2 id={`${idPrefix}-selection-measure-icon`} className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Calculator id={`${idPrefix}-selection-measure-icon`} className="size-3.5" aria-hidden="true" />
          )}
          {measuring ? "Measuring…" : "Measure folder sizes"}
        </button>
      ) : null}
    </div>
  );
}

function EntryPreview({
  idPrefix,
  pane,
  compact,
  entry,
  showExtensions,
  measured,
}: {
  idPrefix: string;
  pane: number;
  compact: boolean;
  entry: FsEntry;
  showExtensions: boolean;
  measured: number | null;
}) {
  const actions = useExplorerActions();
  const kind = entry.isDir ? "folder" : previewKind(entry);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [folderSize, setFolderSize] = useState<{ size: number; files: number } | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [resolvedPath, setResolvedPath] = useState<string>("");
  const virtual = splitArchivePath(entry.path);
  const needsMediaFile = !entry.isDir && !entry.cloudOnly && (kind === "image" || kind === "video" || kind === "audio" || kind === "pdf");

  useEffect(() => {
    setResolvedPath("");
    if (!needsMediaFile) {
      return;
    }
    if (!virtual) {
      setResolvedPath(entry.path);
      return;
    }
    let live = true;
    void extractArchiveTemp(virtual.archive, virtual.inner)
      .then((tempPath) => {
        if (live) {
          setResolvedPath(tempPath);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [entry.path, needsMediaFile, virtual?.archive, virtual?.inner]);

  const source = resolvedPath ? convertFileSrc(resolvedPath) : "";

  const measure = async () => {
    setMeasuring(true);
    try {
      const [result] = await storageMeasure([entry.path]);
      if (result) {
        setFolderSize({ size: result.size, files: result.files });
      }
    } catch {
      setFolderSize(null);
    } finally {
      setMeasuring(false);
    }
  };

  return (
    <div id={`${idPrefix}-entry`} className="flex flex-col gap-3 p-3">
      <div id={`${idPrefix}-media`} className="flex min-h-16 items-center justify-center overflow-hidden rounded-md border border-zinc-800 bg-zinc-950">
        {entry.cloudOnly ? (
          <ShellPreview idPrefix={idPrefix} compact={compact} entry={entry} note="This file is online only. Open it to download a copy." />
        ) : kind === "archive" ? (
          <ArchivePreview
            idPrefix={idPrefix}
            compact={compact}
            archivePath={entry.path}
            onOpenArchive={() => actions.openFolder(pane, joinArchivePath(entry.path, ""))}
          />
        ) : needsMediaFile && !source ? (
          <Loader2 id={`${idPrefix}-media-loading`} className="m-4 size-4 animate-spin text-zinc-500" aria-label="Loading preview" />
        ) : kind === "image" ? (
          <div id={`${idPrefix}-image-wrap`} className="checker-bg flex w-full items-center justify-center">
            <img
              id={`${idPrefix}-image`}
              src={source}
              alt={entry.name}
              draggable={false}
              onLoad={(event) => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
              className={compact ? "max-h-36 max-w-full object-contain" : "max-h-[50vh] max-w-full object-contain"}
            />
          </div>
        ) : kind === "video" ? (
          <video
            id={`${idPrefix}-video`}
            src={source}
            controls
            preload="metadata"
            onLoadedMetadata={(event) => {
              setDimensions({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight });
              setDuration(event.currentTarget.duration);
            }}
            className={compact ? "max-h-36 w-full bg-black" : "max-h-[50vh] w-full bg-black"}
          />
        ) : kind === "audio" ? (
          <div id={`${idPrefix}-audio-wrap`} className="flex w-full flex-col items-center gap-3 p-4">
            <FileIcon id={`${idPrefix}-audio-icon`} iconKey={iconKey(entry)} isDir={false} className="size-12" />
            <audio id={`${idPrefix}-audio`} src={source} controls preload="metadata" onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} className="w-full" />
          </div>
        ) : kind === "pdf" ? (
          <iframe id={`${idPrefix}-pdf`} src={source} title={entry.name} className={compact ? "h-36 w-full border-0 bg-white" : "h-[60vh] w-full border-0 bg-white"} />
        ) : kind === "text" ? (
          <TextView idPrefix={idPrefix} compact={compact} entry={entry} />
        ) : (
          <ShellPreview idPrefix={idPrefix} compact={compact} entry={entry} />
        )}
      </div>
      <div id={`${idPrefix}-name-row`} className="min-w-0">
        <p id={`${idPrefix}-name`} className="break-words text-sm font-medium text-zinc-100 select-text">
          {displayName(entry, showExtensions)}
        </p>
      </div>
      {entry.isDir && !isArchiveVirtualPath(entry.path) && folderSize === null && measured === null ? (
        <button
          id={`${idPrefix}-measure`}
          type="button"
          disabled={measuring}
          onClick={() => void measure()}
          className="flex w-fit items-center gap-1.5 rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
        >
          {measuring ? (
            <Loader2 id={`${idPrefix}-measure-icon`} className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Calculator id={`${idPrefix}-measure-icon`} className="size-3.5" aria-hidden="true" />
          )}
          {measuring ? "Measuring…" : "Measure folder size"}
        </button>
      ) : null}
      <PropertiesTable
        idPrefix={idPrefix}
        entry={entry}
        folderSize={folderSize?.size ?? measured}
        folderFiles={folderSize?.files ?? null}
        dimensions={dimensions}
        duration={duration}
      />
    </div>
  );
}

function ArchivePreview({
  idPrefix,
  compact,
  archivePath,
  onOpenArchive,
}: {
  idPrefix: string;
  compact: boolean;
  archivePath: string;
  onOpenArchive: () => void;
}) {
  const [listing, setListing] = useState<DirListing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setListing(null);
    setError(null);
    void listArchive(archivePath, "")
      .then((res) => {
        if (live) {
          setListing(res);
        }
      })
      .catch((caught) => {
        if (live) {
          setError(String(caught));
        }
      });
    return () => {
      live = false;
    };
  }, [archivePath]);

  if (error) {
    return (
      <p id={`${idPrefix}-archive-error`} className="p-3 text-xs text-red-300">
        {error}
      </p>
    );
  }
  if (!listing) {
    return <Loader2 id={`${idPrefix}-archive-loading`} className="m-4 size-4 animate-spin text-zinc-500" aria-label="Loading archive" />;
  }

  return (
    <div id={`${idPrefix}-archive`} className="flex w-full flex-col">
      <div id={`${idPrefix}-archive-head`} className="flex items-center justify-between border-b border-zinc-800 px-2.5 py-1.5 text-xs">
        <span id={`${idPrefix}-archive-count`} className="flex items-center gap-1.5 text-zinc-400">
          <Archive id={`${idPrefix}-archive-icon`} className="size-3.5 text-amber-300" aria-hidden="true" />
          {plural(listing.entries.length, "top-level item")}
        </span>
        <button
          id={`${idPrefix}-archive-open`}
          type="button"
          onClick={onOpenArchive}
          className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-sky-300 hover:bg-zinc-800"
        >
          Browse archive
        </button>
      </div>
      <div id={`${idPrefix}-archive-list`} className={cn("divide-y divide-zinc-900 overflow-y-auto px-2 py-1 text-xs", compact ? "max-h-28" : "max-h-64")}>
        {listing.entries.slice(0, 40).map((item, idx) => (
          <div id={`${idPrefix}-archive-row-${idx}`} key={item.path} className="flex items-center gap-2 py-1 text-zinc-300">
            {item.isDir ? <Folder id={`${idPrefix}-archive-row-${idx}-icon`} className="size-3.5 shrink-0 text-amber-300/80" /> : <File id={`${idPrefix}-archive-row-${idx}-icon`} className="size-3.5 shrink-0 text-zinc-500" />}
            <span id={`${idPrefix}-archive-row-${idx}-name`} className="min-w-0 flex-1 truncate">
              {item.name}
            </span>
            {!item.isDir ? (
              <span id={`${idPrefix}-archive-row-${idx}-size`} className="shrink-0 text-[11px] text-zinc-500 tabular-nums">
                {formatBytes(item.size)}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function ShellPreview({ idPrefix, compact, entry, note }: { idPrefix: string; compact: boolean; entry: FsEntry; note?: string }) {
  const virtual = isArchiveVirtualPath(entry.path);
  const thumbnail = useThumbnail(entry.cloudOnly || virtual ? null : entry.path, entry.isDir ? 32 : 512, entry.modified);
  return (
    <div id={`${idPrefix}-shell`} className={cn("flex w-full flex-col items-center", entry.isDir ? "p-1.5" : "gap-2 p-4")}>
      {thumbnail ? (
        <img
          id={`${idPrefix}-shell-thumb`}
          src={thumbnail}
          alt=""
          draggable={false}
          className={entry.isDir ? "size-8 object-contain" : compact ? "max-h-32 max-w-full object-contain" : "max-h-[40vh] max-w-full object-contain"}
        />
      ) : (
        <FileIcon id={`${idPrefix}-shell-icon`} iconKey={iconKey(entry)} isDir={entry.isDir} className={entry.isDir ? "size-8" : "size-16"} />
      )}
      {note ? (
        <p id={`${idPrefix}-shell-note`} className="text-center text-xs text-zinc-500">
          {note}
        </p>
      ) : null}
    </div>
  );
}

function TextView({ idPrefix, compact, entry }: { idPrefix: string; compact: boolean; entry: FsEntry }) {
  const [preview, setPreview] = useState<TextPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isMarkdown = entry.extension === "md" || entry.extension === "markdown";
  const [renderedMd, setRenderedMd] = useState(isMarkdown);

  useEffect(() => {
    setRenderedMd(entry.extension === "md" || entry.extension === "markdown");
  }, [entry.path, entry.extension]);

  useEffect(() => {
    let live = true;
    setPreview(null);
    setError(null);
    const virtual = splitArchivePath(entry.path);
    const loader = virtual ? readArchiveText(virtual.archive, virtual.inner, TEXT_LIMIT) : readText(entry.path, TEXT_LIMIT);
    void loader
      .then((next) => {
        if (live) {
          setPreview(next);
        }
      })
      .catch((caught) => {
        if (live) {
          setError(String(caught));
        }
      });
    return () => {
      live = false;
    };
  }, [entry.path, entry.modified]);

  if (error) {
    return (
      <p id={`${idPrefix}-text-error`} className="p-3 text-xs text-red-300">
        {error}
      </p>
    );
  }
  if (!preview) {
    return <Loader2 id={`${idPrefix}-text-loading`} className="m-4 size-4 animate-spin text-zinc-500" aria-label="Loading" />;
  }
  if (preview.binary) {
    return <ShellPreview idPrefix={idPrefix} compact={compact} entry={entry} note="Binary file. No text preview." />;
  }
  const lines = preview.text.split(/\r?\n/);
  const highlight = supportsHighlight(entry.extension);

  return (
    <div id={`${idPrefix}-text-wrap`} className="flex w-full flex-col">
      {isMarkdown ? (
        <div id={`${idPrefix}-md-bar`} className="flex items-center justify-end gap-1 border-b border-zinc-800 px-2 py-1">
          <button
            id={`${idPrefix}-md-toggle`}
            type="button"
            onClick={() => setRenderedMd((v) => !v)}
            className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
          >
            {renderedMd ? "View raw" : "Render Markdown"}
          </button>
        </div>
      ) : null}
      <div id={`${idPrefix}-text`} className={cn("w-full overflow-auto", compact ? "max-h-36" : "max-h-[60vh]")}>
        {isMarkdown && renderedMd ? (
          <Suspense fallback={null}>
            <MarkdownView idPrefix={idPrefix} source={preview.text} />
          </Suspense>
        ) : (
          <pre id={`${idPrefix}-text-content`} className="m-0 p-2 font-mono text-[11px] leading-4 text-zinc-300 select-text">
            {lines.map((line, index) => (
              <div id={`${idPrefix}-text-line-${index}`} key={index} className="flex">
                <span id={`${idPrefix}-text-line-${index}-number`} className="mr-3 w-8 shrink-0 text-right text-zinc-600 select-none">
                  {index + 1}
                </span>
                <span id={`${idPrefix}-text-line-${index}-text`} className="whitespace-pre">
                  {highlight
                    ? tokenizeLine(line || " ", entry.extension).map((span, sIdx) =>
                        span.cls ? (
                          <span id={`${idPrefix}-text-line-${index}-s-${sIdx}`} key={sIdx} className={span.cls}>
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
        )}
        {preview.truncated ? (
          <p id={`${idPrefix}-text-truncated`} className="border-t border-zinc-800 px-2 py-1 text-xs text-zinc-500">
            Showing the first {formatBytes(TEXT_LIMIT)} of {formatBytes(preview.size)}.
          </p>
        ) : null}
      </div>
    </div>
  );
}
