import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { IconOverride } from "../../../types/app";
import { loadContentTypes } from "./fs-client";
import { iconFollowsFile, shellFallback } from "./icons";

const MAX_OVERRIDES = 40;

type IconIndex = {
  byExtension: Map<string, IconOverride>;
  byMime: Map<string, IconOverride>;
};

type FileIconChoice = {
  key: string;
  fallback: string | null;
  /** A data URL to draw instead of a Windows icon. */
  file: string | null;
  needsMime: boolean;
  mimeExtension: string;
};

let index: IconIndex = { byExtension: new Map(), byMime: new Map() };
let published: readonly IconOverride[] | undefined;
let version = 0;
const listeners = new Set<() => void>();
const contentTypes = new Map<string, string | null>();
const mimeWaiting = new Set<string>();
const mimeBatch: string[] = [];
let mimeTimer: number | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getVersion() {
  return version;
}

function emit() {
  version += 1;
  for (const listener of listeners) {
    listener();
  }
}

/** An extension token (`tsx`) or an empty string when the text is not one. */
export function cleanExtension(value: string) {
  const token = value.trim().toLowerCase().replace(/^\.+/, "");
  if (!token || token.length > 32 || !/^[a-z0-9_+-]+$/.test(token)) {
    return "";
  }
  return token;
}

/** A MIME type such as `image/png`, or an empty string when the text is not one. */
export function cleanMime(value: string) {
  const mime = value.trim().toLowerCase();
  const slash = mime.indexOf("/");
  if (slash <= 0 || slash !== mime.lastIndexOf("/") || mime.length > 127) {
    return "";
  }
  const left = mime.slice(0, slash);
  const right = mime.slice(slash + 1);
  if (!left || !right || !/^[a-z0-9.+_-]+$/.test(left) || !/^[a-z0-9.+_-]+$/.test(right)) {
    return "";
  }
  return mime;
}

export function cleanMatchValue(match: IconOverride["match"], value: string) {
  return match === "mime" ? cleanMime(value) : cleanExtension(value);
}

/** The Windows icon to store for a file the user picked. Programs keep their path; other files keep the extension. */
export function systemIconToken(path: string) {
  const trimmed = path.trim();
  const name = trimmed.split(/[\\/]/).pop() ?? trimmed;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (!ext) {
    return trimmed;
  }
  if (iconFollowsFile(ext)) {
    return trimmed;
  }
  return cleanExtension(ext);
}

function iconReady(override: IconOverride) {
  if (override.source === "upload") {
    return override.icon.startsWith("data:image/");
  }
  return override.icon.trim().length > 0;
}

function isPath(value: string) {
  return value.includes("\\") || value.includes("/") || /^[a-zA-Z]:/.test(value);
}

function indexOverrides(overrides: readonly IconOverride[] | undefined): IconIndex {
  const byExtension = new Map<string, IconOverride>();
  const byMime = new Map<string, IconOverride>();
  for (const override of (overrides ?? []).slice(0, MAX_OVERRIDES)) {
    const value = cleanMatchValue(override.match, override.value);
    if (!value || !iconReady(override)) {
      continue;
    }
    const bucket = override.match === "mime" ? byMime : byExtension;
    if (!bucket.has(value)) {
      bucket.set(value, override);
    }
  }
  return { byExtension, byMime };
}

function sameOverrides(left: readonly IconOverride[] | undefined, right: readonly IconOverride[] | undefined) {
  const a = left ?? [];
  const b = right ?? [];
  if (a.length !== b.length) {
    return false;
  }
  return a.every((item, position) => {
    const other = b[position];
    return item.id === other.id && item.match === other.match && item.value === other.value && item.source === other.source && item.icon === other.icon;
  });
}

/** Makes file icons follow the saved overrides. An older settings file omits the list. */
export function publishIconOverrides(overrides: readonly IconOverride[] | undefined) {
  if (sameOverrides(published, overrides)) {
    return;
  }
  published = overrides;
  index = indexOverrides(overrides);
  emit();
}

function extensionOf(iconKey: string, extension: string | undefined) {
  if (extension !== undefined) {
    return cleanExtension(extension);
  }
  const name = iconKey.startsWith(".") && !/[\\/]/.test(iconKey) ? iconKey : (iconKey.split(/[\\/]/).pop() ?? "");
  const dot = name.lastIndexOf(".");
  return cleanExtension(dot >= 0 ? name.slice(dot + 1) : name);
}

function shellChoice(iconKey: string, isDir: boolean, extension: string | undefined, drive: boolean | undefined): FileIconChoice {
  return {
    key: iconKey,
    fallback: shellFallback(iconKey, isDir, extension, drive),
    file: null,
    needsMime: false,
    mimeExtension: "",
  };
}

function applyOverride(override: IconOverride, iconKey: string, isDir: boolean, extension: string | undefined, drive: boolean | undefined): FileIconChoice | null {
  if (override.source === "upload") {
    if (!override.icon.startsWith("data:image/")) {
      return null;
    }
    return { key: iconKey, fallback: null, file: override.icon, needsMime: false, mimeExtension: "" };
  }
  const icon = override.icon.trim();
  if (!icon) {
    return null;
  }
  if (isPath(icon)) {
    return {
      key: icon,
      fallback: shellFallback(iconKey, isDir, extension, drive),
      file: null,
      needsMime: false,
      mimeExtension: "",
    };
  }
  const ext = cleanExtension(icon);
  if (!ext) {
    return null;
  }
  const key = `.${ext}`;
  return {
    key,
    fallback: key === iconKey ? null : shellFallback(iconKey, isDir, extension, drive),
    file: null,
    needsMime: false,
    mimeExtension: "",
  };
}

function resolveFileIcon(iconKey: string, isDir: boolean, extension: string | undefined, drive: boolean | undefined, plain: boolean): FileIconChoice {
  const shell = shellChoice(iconKey, isDir, extension, drive);
  if (plain || drive || isDir) {
    return shell;
  }
  const ext = extensionOf(iconKey, extension);
  if (!ext) {
    return shell;
  }
  const byExtension = index.byExtension.get(ext);
  if (byExtension) {
    return applyOverride(byExtension, iconKey, isDir, extension, drive) ?? shell;
  }
  if (index.byMime.size === 0) {
    return shell;
  }
  const mime = contentTypes.get(ext);
  if (mime === undefined) {
    return { ...shell, needsMime: true, mimeExtension: ext };
  }
  if (!mime) {
    return shell;
  }
  const byMime = index.byMime.get(mime);
  if (!byMime) {
    return shell;
  }
  return applyOverride(byMime, iconKey, isDir, extension, drive) ?? shell;
}

function requestContentType(extension: string) {
  if (!extension || contentTypes.has(extension) || mimeWaiting.has(extension)) {
    return;
  }
  mimeWaiting.add(extension);
  mimeBatch.push(extension);
  if (mimeTimer === null) {
    mimeTimer = window.setTimeout(() => {
      mimeTimer = null;
      const extensions = mimeBatch.splice(0, mimeBatch.length);
      void loadContentTypes(extensions)
        .then((results) => {
          const seen = new Set<string>();
          for (const result of results) {
            const ext = cleanExtension(result.extension);
            seen.add(ext);
            contentTypes.set(ext, result.mime ? cleanMime(result.mime.split(";")[0] ?? "") || null : null);
          }
          for (const ext of extensions) {
            if (!seen.has(ext)) {
              contentTypes.set(ext, null);
            }
          }
        })
        .catch(() => {
          for (const ext of extensions) {
            contentTypes.set(ext, null);
          }
        })
        .finally(() => {
          for (const ext of extensions) {
            mimeWaiting.delete(ext);
          }
          emit();
        });
    }, 16);
  }
}

/** The icon to draw for a file, after applying saved overrides. `plain` keeps the Windows icon. */
export function useFileIconChoice(iconKey: string, isDir: boolean, extension: string | undefined, drive: boolean | undefined, plain: boolean) {
  const current = useSyncExternalStore(subscribe, getVersion);
  const choice = useMemo(() => resolveFileIcon(iconKey, isDir, extension, drive, plain), [current, iconKey, isDir, extension, drive, plain]);
  useEffect(() => {
    if (choice.needsMime) {
      requestContentType(choice.mimeExtension);
    }
  }, [choice.needsMime, choice.mimeExtension]);
  return choice;
}
