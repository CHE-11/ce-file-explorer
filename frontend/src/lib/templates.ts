import type { FsEntry } from "../../../types/explorer";
import { listDir, templatesDir } from "./fs-client";

/** Files in the templates folder, in name order. Hidden and system files stay out of the list. */
export async function loadTemplates(): Promise<{ dir: string; files: FsEntry[] }> {
  const dir = await templatesDir();
  const listing = await listDir(dir);
  const files = listing.entries
    .filter((entry) => !entry.isDir && !entry.hidden && !entry.system)
    .sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }));
  return { dir, files };
}

/** Keeps a template's extension when the typed name doesn't already end with it. */
export function templateName(typed: string, fileName: string) {
  const trimmed = typed.trim() || fileName;
  const dot = fileName.lastIndexOf(".");
  const extension = dot > 0 ? fileName.slice(dot) : "";
  if (!extension || trimmed.toLowerCase().endsWith(extension.toLowerCase())) {
    return trimmed;
  }
  return `${trimmed}${extension}`;
}
