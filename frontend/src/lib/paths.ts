export const ARCHIVE_EXTENSIONS = new Set(["zip", "tar", "tgz", "gz", "7z"]);

export function isArchiveVirtualPath(path: string) {
  return path.includes("::");
}

export function isArchiveFile(path: string) {
  if (!path || isArchiveVirtualPath(path)) {
    return false;
  }
  const lower = path.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) {
    return false;
  }
  return ARCHIVE_EXTENSIONS.has(lower.slice(dot + 1));
}

export function splitArchivePath(path: string): { archive: string; inner: string } | null {
  const index = path.indexOf("::");
  if (index < 0) {
    return null;
  }
  const archive = normalizeRealPath(path.slice(0, index));
  const inner = path
    .slice(index + 2)
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return { archive, inner };
}

export function joinArchivePath(archive: string, inner = "") {
  const cleanArchive = normalizeRealPath(archive);
  const cleanInner = inner.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return cleanInner ? `${cleanArchive}::${cleanInner}` : `${cleanArchive}::`;
}

export function archiveParentPath(virtualPath: string): string | null {
  const parsed = splitArchivePath(virtualPath);
  if (!parsed) {
    return parentPath(virtualPath);
  }
  if (!parsed.inner) {
    return parentPath(parsed.archive);
  }
  const slash = parsed.inner.lastIndexOf("/");
  if (slash < 0) {
    return joinArchivePath(parsed.archive, "");
  }
  return joinArchivePath(parsed.archive, parsed.inner.slice(0, slash));
}

/** Matches `normalize_path` in `src-tauri/src/fs/list.rs`, so the same folder always has the same string. */
export function normalizePath(path: string) {
  if (path.includes("::")) {
    const parsed = splitArchivePath(path);
    if (parsed) {
      return joinArchivePath(parsed.archive, parsed.inner);
    }
  }
  return normalizeRealPath(path);
}

function normalizeRealPath(path: string) {
  const trimmed = path.trim().replace(/^"+|"+$/g, "").replace(/\//g, "\\");
  if (/^[A-Za-z]:/.test(trimmed)) {
    const drive = trimmed[0].toUpperCase();
    const rest = trimmed.slice(2).replace(/\\+$/, "").replace(/^\\+/, "");
    return rest ? `${drive}:\\${rest}` : `${drive}:\\`;
  }
  const stripped = trimmed.trim().replace(/\\+$/, "");
  return stripped || trimmed;
}

/** Windows paths ignore case. */
export function pathKey(path: string) {
  return normalizePath(path).toLowerCase();
}

export function samePath(left: string, right: string) {
  return pathKey(left) === pathKey(right);
}

export function isDriveRoot(path: string) {
  return /^[A-Za-z]:\\?$/.test(path);
}

/** Stored on an alias. Opens This PC instead of a folder on disk. */
export const THIS_PC_PATH = "%ThisPC%";

/** Stored on an alias. Opens the Recycle Bin instead of a folder on disk. */
export const RECYCLE_BIN_PATH = "%RecycleBin%";

/** `%ThisPC%` opens This PC instead of a folder on disk. */
export function isThisPcPath(path: string) {
  return placeToken(path) === "%thispc%";
}

/** `%RecycleBin%` opens the Recycle Bin instead of a folder on disk. */
export function isRecycleBinPath(path: string) {
  return placeToken(path) === "%recyclebin%";
}

/** This PC and the Recycle Bin are places, not folders that can be copied or deleted. */
export function isPlacePath(path: string) {
  return isThisPcPath(path) || isRecycleBinPath(path);
}

/** Sidebar name for a place, or the folder name for a normal path. */
export function placeLabel(path: string) {
  if (isThisPcPath(path)) {
    return "This PC";
  }
  if (isRecycleBinPath(path)) {
    return "Recycle Bin";
  }
  return nameOf(path);
}

function placeToken(path: string) {
  return path.trim().replace(/[\\/]+$/, "").toLowerCase();
}

/** The folder that holds `path`, or null for a drive root or a share root. */
export function parentPath(path: string) {
  if (isArchiveVirtualPath(path)) {
    return archiveParentPath(path);
  }
  const normalized = normalizePath(path);
  if (isDriveRoot(normalized)) {
    return null;
  }
  const index = normalized.lastIndexOf("\\");
  if (index < 0) {
    return null;
  }
  const parent = normalized.slice(0, index);
  if (/^[A-Za-z]:$/.test(parent)) {
    return `${parent}\\`;
  }
  if (parent.startsWith("\\\\") && !parent.slice(2).includes("\\")) {
    return null;
  }
  return parent || null;
}

export function joinPath(folder: string, name: string) {
  const base = normalizePath(folder);
  return base.endsWith("\\") ? `${base}${name}` : `${base}\\${name}`;
}

export function nameOf(path: string) {
  const virtual = splitArchivePath(path);
  if (virtual) {
    if (!virtual.inner) {
      return nameOf(virtual.archive);
    }
    const idx = virtual.inner.lastIndexOf("/");
    return idx < 0 ? virtual.inner : virtual.inner.slice(idx + 1);
  }
  const normalized = normalizePath(path);
  if (isDriveRoot(normalized)) {
    return normalized.slice(0, 2);
  }
  const index = normalized.lastIndexOf("\\");
  return index < 0 ? normalized : normalized.slice(index + 1);
}

/** `child` is `parent` or somewhere below it. */
export function isInside(child: string, parent: string) {
  const childKey = pathKey(child);
  const parentKey = pathKey(parent);
  if (childKey === parentKey) {
    return true;
  }
  const prefix = parentKey.endsWith("\\") ? parentKey : `${parentKey}\\`;
  return childKey.startsWith(prefix);
}

/** `C:` for `C:\Users`, or `\\server\share` for a share. */
export function volumeOf(path: string) {
  const normalized = normalizePath(path);
  if (/^[A-Za-z]:/.test(normalized)) {
    return normalized.slice(0, 2).toUpperCase();
  }
  if (normalized.startsWith("\\\\")) {
    const parts = normalized.slice(2).split("\\");
    return `\\\\${parts.slice(0, 2).join("\\")}`.toLowerCase();
  }
  return "";
}

export type PathSegment = {
  label: string;
  path: string;
};

/** Breadcrumb parts from the root down. */
export function pathSegments(path: string): PathSegment[] {
  const normalized = normalizePath(path);
  if (/^[A-Za-z]:/.test(normalized)) {
    const root = `${normalized.slice(0, 2)}\\`;
    const segments: PathSegment[] = [{ label: normalized.slice(0, 2), path: root }];
    let current = root;
    for (const part of normalized.slice(3).split("\\").filter(Boolean)) {
      current = joinPath(current, part);
      segments.push({ label: part, path: current });
    }
    return segments;
  }
  if (normalized.startsWith("\\\\")) {
    const parts = normalized.slice(2).split("\\").filter(Boolean);
    if (parts.length < 2) {
      return [{ label: normalized, path: normalized }];
    }
    let current = `\\\\${parts[0]}\\${parts[1]}`;
    const segments: PathSegment[] = [{ label: current, path: current }];
    for (const part of parts.slice(2)) {
      current = joinPath(current, part);
      segments.push({ label: part, path: current });
    }
    return segments;
  }
  return [{ label: normalized, path: normalized }];
}

/** A copy of `name` that is not in `taken`: `New folder`, `New folder (2)`, ... */
export function freeName(name: string, taken: Iterable<string>) {
  const used = new Set(Array.from(taken, (each) => each.toLowerCase()));
  if (!used.has(name.toLowerCase())) {
    return name;
  }
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let index = 2; index < 10_000; index += 1) {
    const candidate = `${stem} (${index})${ext}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return name;
}
