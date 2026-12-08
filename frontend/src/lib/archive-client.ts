import { invoke } from "@tauri-apps/api/core";
import type { DirListing, OpResult, TextPreview } from "../../../types/explorer";

export function listArchive(archive: string, inner = "") {
  return invoke<DirListing>("fs_archive_list", { archive, inner });
}

export function readArchiveText(archive: string, inner: string, maxBytes?: number) {
  return invoke<TextPreview>("fs_archive_read_text", { archive, inner, maxBytes });
}

export function extractArchiveTemp(archive: string, inner: string) {
  return invoke<string>("fs_archive_extract_temp", { archive, inner });
}

export function extractArchiveSmart(archive: string, destDir: string, forceSubfolder = false) {
  return invoke<OpResult>("fs_archive_extract_smart", { archive, destDir, forceSubfolder });
}

export function extractArchiveEntries(archive: string, entries: string[], destDir: string) {
  return invoke<OpResult>("fs_archive_extract_entries", { archive, entries, destDir });
}

export function compressZip(paths: string[], outputZip: string) {
  return invoke<OpResult>("fs_archive_compress_zip", { paths, outputZip });
}
