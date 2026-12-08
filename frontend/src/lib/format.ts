import { useCallback, useState } from "react";

/** Used and total space for a drive row, like "1,010 / 2,030 GB". */
export function formatDriveSpace(used: number, total: number) {
  const gigabyte = 1024 ** 3;
  const megabyte = 1024 ** 2;
  const scale = total >= gigabyte ? gigabyte : total >= megabyte ? megabyte : 1024;
  const unit = total >= gigabyte ? "GB" : total >= megabyte ? "MB" : "KB";
  const amount = (bytes: number) => Math.round(bytes / scale).toLocaleString();
  return `${amount(Math.max(0, used))} / ${amount(total)} ${unit}`;
}

export function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${bytes} B` : `${value.toFixed(1)} ${units[unit]}`;
}

/** Size in decimal megabytes, like OneCommander's "Size in MB". */
export function formatMegabytes(bytes: number) {
  return `~${(bytes / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}

export function formatMebibytes(bytes: number) {
  return `~${(bytes / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MiB`;
}

export function formatCount(value: number) {
  return value.toLocaleString();
}

export function plural(count: number, word: string) {
  return `${formatCount(count)} ${word}${count === 1 ? "" : "s"}`;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

/** `2026-12-07`, or empty for an unknown time. */
export function formatDate(unixSeconds: number) {
  if (!unixSeconds) {
    return "";
  }
  const date = new Date(unixSeconds * 1000);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `2026-12-07 12:47`, or empty for an unknown time. */
export function formatDateTime(unixSeconds: number) {
  if (!unixSeconds) {
    return "";
  }
  const date = new Date(unixSeconds * 1000);
  return `${formatDate(unixSeconds)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type AgeBand = "minutes" | "hours" | "days" | "months" | "years";

/** OneCommander-style age: `2'`, `1 h 41'`, `4 d`, `9 M`, `3 y`. */
export function formatAge(unixSeconds: number, now = Date.now() / 1000): { text: string; band: AgeBand } {
  if (!unixSeconds) {
    return { text: "", band: "years" };
  }
  const seconds = Math.max(0, now - unixSeconds);
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return { text: `${minutes}'`, band: "minutes" };
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return { text: `${hours} h ${minutes % 60}'`, band: "hours" };
  }
  const days = Math.floor(hours / 24);
  if (days < 60) {
    return { text: `${days} d`, band: "days" };
  }
  const months = Math.floor(days / 30.44);
  if (months < 24) {
    return { text: `${months} M`, band: "months" };
  }
  return { text: `${Math.floor(days / 365.25)} y`, band: "years" };
}

/** A short stable id for a path, for element ids. */
export function pathId(path: string) {
  let hash = 2166136261;
  for (let index = 0; index < path.length; index += 1) {
    hash ^= path.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export const SELECT = "h-7 rounded-md border border-zinc-700 bg-zinc-950 px-1.5 text-xs text-zinc-100";

/** Checked rows, by key. */
export function useSelection() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const toggle = useCallback((key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const replace = useCallback((keys: Iterable<string>) => setSelected(new Set(keys)), []);
  const clear = useCallback(() => setSelected(new Set()), []);

  return { selected, toggle, replace, clear };
}
