import { useEffect, useState, useSyncExternalStore } from "react";
import type { FsEntry } from "../../../types/explorer";
import { loadIcons, loadThumbnail } from "./fs-client";

/** File types whose icon lives in the file itself, so the key is the full path. */
const OWN_ICON = new Set(["exe", "ico", "lnk", "url", "cpl", "msc", "scr", "appref-ms"]);

export function iconKey(entry: Pick<FsEntry, "isDir" | "extension" | "path">) {
  if (entry.isDir) {
    // The path lets Windows return a custom folder icon, such as MEGA or OneDrive.
    return entry.path || "<folder>";
  }
  if (OWN_ICON.has(entry.extension)) {
    return entry.path;
  }
  return `.${entry.extension}`;
}

const icons = new Map<string, string | null>();
const queued = new Set<string>();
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

function request(key: string) {
  const lower = key.toLowerCase();
  if (icons.has(lower) || queued.has(key)) {
    return;
  }
  queued.add(key);
  if (flushTimer === null) {
    flushTimer = window.setTimeout(flush, 16);
  }
}

function flush() {
  flushTimer = null;
  const keys = Array.from(queued);
  queued.clear();
  for (let start = 0; start < keys.length; start += 64) {
    const batch = keys.slice(start, start + 64);
    void loadIcons(batch)
      .then((results) => {
        for (const result of results) {
          icons.set(result.key.toLowerCase(), result.data);
        }
        emit();
      })
      .catch(() => {
        for (const key of batch) {
          icons.set(key.toLowerCase(), null);
        }
        emit();
      });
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
