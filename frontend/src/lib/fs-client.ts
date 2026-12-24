import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { RemoveResult } from "../../../types/storage";
import type {
  ClipboardFiles,
  ContentTypeResult,
  DirListing,
  DragOutResult,
  FileDetails,
  FsEntry,
  HardLinkPaths,
  IconResult,
  ImageTransformRequest,
  ImageTransformResult,
  KnownFolder,
  OpResult,
  TextPreview,
  TextSave,
  PngCopy,
  TransferConflict,
  TransferProgress,
} from "../../../types/explorer";

export function hardLinks(paths: string[]) {
  return invoke<HardLinkPaths>("fs_hard_links", { paths });
}

export function listDir(path: string) {
  return invoke<DirListing>("fs_list_dir", { path });
}

export function listDirFlat(path: string, maxEntries?: number) {
  return invoke<DirListing>("fs_list_dir_flat", { path, maxEntries });
}

export function statPath(path: string) {
  return invoke<FsEntry>("fs_stat", { path });
}

export function knownFolders() {
  return invoke<KnownFolder[]>("fs_known_folders");
}

export function expandPath(path: string) {
  return invoke<string>("fs_expand_path", { path });
}

export function pathsExist(paths: string[]) {
  return invoke<boolean[]>("fs_exists", { paths });
}

export function copyPaths(paths: string[], dest: string, inApp = true) {
  return invoke<OpResult>("fs_copy", { paths, dest, inApp });
}

export function movePaths(paths: string[], dest: string, inApp = true) {
  return invoke<OpResult>("fs_move", { paths, dest, inApp });
}

/** Hands files to Windows so they can be dropped on the desktop or another program. */
export function dragFilesOut(paths: string[], iconPng?: string | null) {
  return invoke<DragOutResult>("fs_drag_out", { paths, iconPng: iconPng ?? null });
}

export function cancelTransfer() {
  return invoke<void>("fs_transfer_cancel");
}

export function pauseTransfer(id: number) {
  return invoke<void>("fs_transfer_pause", { id });
}

export function resumeTransfer(id: number) {
  return invoke<void>("fs_transfer_resume", { id });
}

export function cancelTransferJob(id: number) {
  return invoke<void>("fs_transfer_cancel_job", { id });
}

export function setTransferParallel(parallel: boolean) {
  return invoke<void>("fs_transfer_set_parallel", { parallel });
}

export function resolveTransferConflict(jobId: number, resolution: string, applyAll: boolean) {
  return invoke<void>("fs_transfer_resolve_conflict", { jobId, resolution, applyAll });
}

export function onTransferProgress(handler: (progress: TransferProgress) => void) {
  return listen<TransferProgress>("transfer-progress", (event) => handler(event.payload));
}

export function onTransferConflict(handler: (conflict: TransferConflict) => void) {
  return listen<TransferConflict>("transfer-conflict", (event) => handler(event.payload));
}

export function renamePath(path: string, name: string) {
  return invoke<string>("fs_rename", { path, name });
}

export function deletePaths(paths: string[], permanent: boolean) {
  return invoke<RemoveResult>("fs_delete", { paths, permanent });
}

export function deleteCancellationMessage(result: RemoveResult) {
  if (!result.failedCount) return "Delete cancelled";
  const first = result.failed[0];
  return `Delete cancelled. Could not restore ${result.failedCount} item(s). ${first ? `${first.path}: ${first.reason}` : "Check the Recycle Bin."}`;
}

export function createFolder(parent: string, name: string) {
  return invoke<string>("fs_create_folder", { parent, name });
}

export function createFile(parent: string, name: string) {
  return invoke<string>("fs_create_file", { parent, name });
}

export function writeNewFile(parent: string, name: string, text: string) {
  return invoke<string>("fs_write_text", { parent, name, text });
}

export function downloadUrl(parent: string, name: string, url: string) {
  return invoke<string>("fs_download_url", { parent, name, url });
}

export function extractMedia(parent: string, url: string, audio: boolean) {
  return invoke<string>("fs_extract_media", { parent, url, audio });
}

export function copyAs(source: string, parent: string, name: string) {
  return invoke<string>("fs_copy_as", { source, parent, name });
}

export function shortcutTarget(path: string) {
  return invoke<FsEntry>("fs_shortcut_target", { path });
}

export function createShortcut(parent: string, name: string, target: string) {
  return invoke<string>("fs_create_shortcut", { parent, name, target });
}

export function templatesDir() {
  return invoke<string>("fs_templates_dir");
}

export function watchFolders(paths: string[]) {
  return invoke<void>("fs_watch", { paths });
}

/** Folders whose contents changed, at most every 150 ms. */
export function onFoldersChanged(handler: (folders: string[]) => void) {
  return listen<string[]>("fs-changed", (event) => handler(event.payload));
}

export function loadIcons(keys: string[]) {
  return invoke<IconResult[]>("fs_icons", { keys });
}

/** MIME types Windows associates with these extensions. */
export function loadContentTypes(extensions: string[]) {
  return invoke<ContentTypeResult[]>("fs_content_types", { extensions });
}

/** A chosen image, resized to a PNG or SVG data URL that can be stored in settings. */
export function loadCustomIcon(path: string) {
  return invoke<string>("fs_icon_image", { path });
}

export function loadThumbnail(path: string, size: number) {
  return invoke<string | null>("fs_thumbnail", { path, size });
}

export function savePngCopy(request: PngCopy) {
  return invoke<void>("fs_save_png_copy", { ...request });
}

export function saveText(request: TextSave) {
  return invoke<number>("fs_save_text", { ...request });
}

export function readText(path: string, maxBytes?: number) {
  return invoke<TextPreview>("fs_read_text", { path, maxBytes });
}

export function fileDetails(path: string) {
  return invoke<FileDetails>("fs_file_details", { path });
}

export function transformImages(request: ImageTransformRequest) {
  return invoke<ImageTransformResult>("fs_image_transform", { request });
}

export function setClipboardFiles(paths: string[], cut: boolean) {
  return invoke<void>("clipboard_set_files", { paths, cut });
}

export function clipboardFiles() {
  return invoke<ClipboardFiles>("clipboard_get_files");
}

export function clipboardSaveImage(parent: string, name: string) {
  return invoke<string | null>("clipboard_save_image", { parent, name });
}

export function clearClipboard() {
  return invoke<void>("clipboard_clear");
}

export function clipboardHasFiles() {
  return invoke<boolean>("clipboard_has_files");
}
