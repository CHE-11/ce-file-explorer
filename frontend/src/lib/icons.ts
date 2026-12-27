import { useEffect, useState, useSyncExternalStore } from "react";
import type { FsEntry } from "../../../types/explorer";
import { loadIcons, loadThumbnail } from "./fs-client";

/** File types whose icon lives in the file itself, so the key is the full path. */
const OWN_ICON = new Set(["exe", "ico", "lnk", "url", "cpl", "msc", "scr", "appref-ms"]);

/** True when this extension's icon is the file itself, such as an exe or a shortcut. */
export function iconFollowsFile(extension: string) {
  return OWN_ICON.has(extension.toLowerCase());
}
/** Explorer sets this on a folder that has its own icon (desktop.ini). */
const READONLY = 0x1;
/** Enough private icons (executables, custom folders) to warm a normal directory without a storm of shell calls. */
const PRIVATE_PRELOAD = 40;

type IconEntry = Pick<FsEntry, "isDir" | "extension" | "path"> & Partial<Pick<FsEntry, "attributes" | "system" | "link">>;

/**
 * Shell-icon cache key.
 * Ordinary files share one key per extension, and ordinary folders share `<folder>`,
 * so a directory open does not extract an icon per row. A listing entry (it carries
 * `attributes`) uses its path only for a shortcut, a system folder, or a customized
 * folder. Callers that omit `attributes` (sidebar, breadcrumbs) still use the path
 * so a place like MEGA keeps its own icon.
 */
export function iconKey(entry: IconEntry) {
  if (entry.isDir) {
    if (entry.path.includes("::")) {
      return "<folder>";
    }
    if (entry.attributes !== undefined && !folderOwnsIcon(entry)) {
      return "<folder>";
    }
    return entry.path || "<folder>";
  }
  if (entry.path.includes("::") || !OWN_ICON.has(entry.extension)) {
    return `.${entry.extension}`;
  }
  return entry.path;
}

/** The shared icon shown on the first paint, before a per-file icon (an exe, a custom folder) arrives. */
export function instantIconKey(entry: IconEntry) {
  return entry.isDir ? "<folder>" : `.${entry.extension}`;
}

/** A shared icon to draw while `iconKey` (a path) is still loading. Null when `iconKey` is already shared. */
export function shellFallback(iconKey: string, isDir: boolean, extension?: string, drive?: boolean) {
  if (drive || !iconKey || iconKey === "<folder>" || iconKey.startsWith(".")) {
    return null;
  }
  if (isDir) {
    return "<folder>";
  }
  if (extension === undefined) {
    return null;
  }
  const shared = `.${extension}`;
  return shared === iconKey ? null : shared;
}

function folderOwnsIcon(entry: IconEntry) {
  return entry.link === true || entry.system === true || ((entry.attributes ?? 0) & READONLY) !== 0;
}

const icons = new Map<string, string | null>();
const pending = new Map<string, Promise<void>>();
const batch: string[] = [];
const batchLower = new Set<string>();
const listeners = new Set<() => void>();
let flushTimer: number | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function flushBatch(): Promise<void> {
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  const keys = batch.splice(0, batch.length);
  batchLower.clear();
  if (keys.length === 0) {
    return Promise.resolve();
  }
  const chunks: Promise<void>[] = [];
  for (let start = 0; start < keys.length; start += 64) {
    const slice = keys.slice(start, start + 64);
    let resolveChunk: () => void = () => undefined;
    const chunk = new Promise<void>((resolve) => {
      resolveChunk = () => resolve();
    });
    for (const key of slice) {
      pending.set(key.toLowerCase(), chunk);
    }
    void loadIcons(slice)
      .then((results) => {
        let changed = false;
        for (const result of results) {
          icons.set(result.key.toLowerCase(), result.data);
          changed = true;
        }
        if (changed) {
          emit();
        }
      })
      .catch(() => {
        // Leave the keys uncached so the next directory open can try again.
      })
      .finally(() => {
        for (const key of slice) {
          pending.delete(key.toLowerCase());
        }
        resolveChunk();
      });
    chunks.push(chunk);
  }
  return Promise.all(chunks).then(() => undefined);
}

/** Resolves once every key is in the cache. Cached and in-flight keys are not requested again. */
export function ensureIcons(keys: string[]) {
  const wait: Promise<void>[] = [];
  const seen = new Set<string>();
  let queued = false;
  for (const key of keys) {
    if (!key) {
      continue;
    }
    const lower = key.toLowerCase();
    if (seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    if (icons.has(lower)) {
      continue;
    }
    const inflight = pending.get(lower);
    if (inflight) {
      wait.push(inflight);
      continue;
    }
    if (batchLower.has(lower)) {
      queued = true;
      continue;
    }
    batch.push(key);
    batchLower.add(lower);
    queued = true;
  }
  if (queued) {
    wait.push(flushBatch());
  }
  return Promise.all(wait).then(() => undefined);
}

/**
 * Blocks on the shared icons for this listing (one per extension, plus the folder icon)
 * and starts per-file icons without holding the directory open on them.
 */
export function prepareListingIcons(entries: readonly IconEntry[]) {
  const instant: string[] = [];
  const exact: string[] = [];
  const seen = new Set<string>();
  const push = (bucket: string[], key: string) => {
    const lower = key.toLowerCase();
    if (seen.has(lower)) {
      return;
    }
    seen.add(lower);
    bucket.push(key);
  };
  for (const entry of entries) {
    const fast = instantIconKey(entry);
    const specific = iconKey(entry);
    push(instant, fast);
    if (specific !== fast) {
      push(exact, specific);
    }
  }
  const ready = ensureIcons(instant);
  if (exact.length > 0 && exact.length <= PRIVATE_PRELOAD) {
    void ensureIcons(exact);
  }
  // A stuck shell call must not freeze navigation. The folder still opens, and icons fill in when they arrive.
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => resolve(), 400);
    void ready.finally(() => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

/** The app loads these before the page exists. Keep in step with `FIRST_ICONS` in `src-tauri/src/fs/icons.rs`. */
const PRIMED = [
  "<folder>",
  ".txt",
  ".md",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".bmp",
  ".ico",
  ".mp3",
  ".wav",
  ".mp4",
  ".mkv",
  ".mov",
  ".zip",
  ".7z",
  ".rar",
  ".json",
  ".xml",
  ".csv",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".log",
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".css",
  ".html",
  ".rs",
  ".py",
  ".exe",
  ".dll",
  ".lnk",
  ".url",
  ".docx",
  ".xlsx",
  ".pptx",
];

/** Starts the common file-type icons while the app is still booting, so the first folder does not wait on them. */
export function primeIcons() {
  void ensureIcons(PRIMED);
}

function request(key: string) {
  const lower = key.toLowerCase();
  if (icons.has(lower) || pending.has(lower) || batchLower.has(lower)) {
    return;
  }
  batch.push(key);
  batchLower.add(lower);
  if (flushTimer === null) {
    flushTimer = window.setTimeout(() => {
      void flushBatch();
    }, 16);
  }
}

/** The shell icon for `key` as a data URL, or null while it loads or when there is none. */
export function useIcon(key: string | null) {
  const data = useSyncExternalStore(subscribe, () => (key ? (icons.get(key.toLowerCase()) ?? null) : null));
  useEffect(() => {
    if (key) {
      request(key);
    }
  }, [key]);
  return data;
}

export function cachedIcon(key: string) {
  return icons.get(key.toLowerCase()) ?? null;
}

const thumbnails = new Map<string, string | null>();
const waiting: { key: string; path: string; size: number; resolve: (data: string | null) => void }[] = [];
let running = 0;
const THUMBNAIL_WORKERS = 3;

function pump() {
  while (running < THUMBNAIL_WORKERS && waiting.length > 0) {
    const job = waiting.shift();
    if (!job) {
      return;
    }
    running += 1;
    void loadThumbnail(job.path, job.size)
      .catch(() => null)
      .then((data) => {
        thumbnails.set(job.key, data);
        job.resolve(data);
      })
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

/** A shell thumbnail, loaded a few at a time. `stamp` invalidates it when the file changes. */
export function useThumbnail(path: string | null, size: number, stamp = 0) {
  const key = path ? `${path.toLowerCase()}|${size}|${stamp}` : "";
  const [data, setData] = useState<string | null>(() => (key ? (thumbnails.get(key) ?? null) : null));
  useEffect(() => {
    if (!path) {
      setData(null);
      return;
    }
    if (thumbnails.has(key)) {
      setData(thumbnails.get(key) ?? null);
      return;
    }
    let live = true;
    setData(null);
    const job = {
      key,
      path,
      size,
      resolve: (next: string | null) => {
        if (live) {
          setData(next);
        }
      },
    };
    waiting.unshift(job);
    pump();
    return () => {
      live = false;
      const index = waiting.indexOf(job);
      if (index >= 0) {
        waiting.splice(index, 1);
      }
    };
  }, [key, path, size]);
  return data;
}
