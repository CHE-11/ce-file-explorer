import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FolderRuleActivity, FolderRulesState, WatchedFolder } from "../../../types/folder-rules";

export function folderRulesState() {
  return invoke<FolderRulesState>("folder_rules_state");
}

export function folderRulesActivity() {
  return invoke<FolderRuleActivity[]>("folder_rules_activity");
}

export function folderRulesSave(enabled: boolean, folders: WatchedFolder[]) {
  return invoke<FolderRulesState>("folder_rules_save", { enabled, folders });
}

export function folderRulesRun(folderId: string, dryRun: boolean) {
  return invoke<FolderRuleActivity[]>("folder_rules_run", { folderId, dryRun });
}

export function onFolderRulesActivity(handler: (entry: FolderRuleActivity) => void) {
  return listen<FolderRuleActivity>("folder-rules-activity", (event) => handler(event.payload));
}
