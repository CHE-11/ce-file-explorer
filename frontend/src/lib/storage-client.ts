import { invoke } from "@tauri-apps/api/core";
import type { DriveInfo, MeasuredPath, RemoveResult } from "../../../types/storage";

export function storageDrives() {
  return invoke<DriveInfo[]>("storage_drives");
}

export function storageSetDriveLabel(letter: string, serial: number, label: string) {
  return invoke<void>("storage_set_drive_label", { letter, serial, label });
}

/** Total size and file count under each path. Does not change anything. */
export function storageMeasure(paths: string[]) {
  return invoke<MeasuredPath[]>("storage_measure", { paths });
}

export function storageEmptyRecycleBin() {
  return invoke<RemoveResult>("storage_empty_recycle_bin");
}
