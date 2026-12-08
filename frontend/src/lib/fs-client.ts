import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { RemoveResult } from "../../../types/storage";
import type {
  ClipboardFiles,
  DirListing,
  FileDetails,
  FsEntry,
  IconResult,
  KnownFolder,
  OpResult,
  TextPreview,
  TransferProgress,
} from "../../../types/explorer";

export function listDir(path: string) {
  return invoke<DirListing>("fs_list_dir", { path });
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

export function copyPaths(paths: string[], dest: string) {
  return invoke<OpResult>("fs_copy", { paths, dest });
}

export function movePaths(paths: string[], dest: string) {
  return invoke<OpResult>("fs_move", { paths, dest });
}

export function cancelTransfer() {
  return invoke<void>("fs_transfer_cancel");
}

export function onTransferProgress(handler: (progress: TransferProgress) => void) {
  return listen<TransferProgress>("transfer-progress", (event) => handler(event.payload));
}

export function renamePath(path: string, name: string) {
  return invoke<string>("fs_rename", { path, name });
}

export function deletePaths(paths: string[], permanent: boolean) {
  return invoke<RemoveResult>("fs_delete", { paths, permanent });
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

export function loadThumbnail(path: string, size: number) {
  return invoke<string | null>("fs_thumbnail", { path, size });
}

export function readText(path: string, maxBytes?: number) {
  return invoke<TextPreview>("fs_read_text", { path, maxBytes });
}

export function fileDetails(path: string) {
  return invoke<FileDetails>("fs_file_details", { path });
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
