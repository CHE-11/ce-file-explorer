import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppSettings, DefaultExplorerStatus, ExplorerSettings, LaunchRequest } from "../../../types/app";
import type { ExplorerSession } from "../../../types/explorer";

export function appVersion() {
  return getVersion();
}

export function appRelease() {
  return invoke<{ version: string; notes: string }>("app_release");
}

export function appSettings() {
  return invoke<AppSettings>("app_settings");
}

export function saveAppSettings(input: {
  settingsFolder: string;
  fontZoom: number;
  density: string;
  explorerDensity: string;
  explorerZoom: number;
  explorerRowHeight: number;
  fontFamily: string;
  fontWeight: number;
  explorerFontWeight: number;
  sidebarFontWeight: number;
  sidebarZoom: number;
  sidebarDensity: string;
  sidebarGroupSpacing: number;
  theme: string;
  colorMode: string;
}) {
  return invoke<AppSettings>("save_app_settings", input);
}

export function previewAppSettings(settingsFolder: string) {
  return invoke<AppSettings>("preview_app_settings", { settingsFolder });
}

export function patchAppSettings(patch: {
  fontZoom?: number;
  density?: string;
  explorerDensity?: string;
  explorerZoom?: number;
  explorerRowHeight?: number;
  fontFamily?: string;
  sidebarZoom?: number;
  sidebarDensity?: string;
  sidebarGroupSpacing?: number;
}) {
  return invoke<void>("patch_app_settings", { patch });
}

export function themeCss() {
  return invoke<string>("theme_css");
}

export function saveExplorerSettings(settings: ExplorerSettings) {
  return invoke<ExplorerSettings>("explorer_settings_save", { settings });
}

export function loadExplorerSession() {
  return invoke<ExplorerSession | null>("explorer_session_load");
}

export function saveExplorerSession(session: ExplorerSession) {
  return invoke<void>("explorer_session_save", { session });
}

/** The first window. Extra windows are copies and do not write the saved session. */
export function isMainWindow() {
  return getCurrentWindow().label === "main";
}

/** Opens another explorer window showing a copy of `session`. */
export function openExplorerWindow(session: ExplorerSession) {
  return invoke<void>("open_explorer_window", { session });
}

/** Tabs copied from the window that opened this one, or null for the main window. */
export function windowSession() {
  return invoke<ExplorerSession | null>("window_session");
}

export function appExecutable() {
  return invoke<string>("app_executable");
}

export function defaultExplorerStatus() {
  return invoke<DefaultExplorerStatus>("default_explorer_status");
}

export function setDefaultExplorer(enabled: boolean) {
  return invoke<DefaultExplorerStatus>("set_default_explorer", { enabled });
}

export function pendingLaunchPaths() {
  return invoke<LaunchRequest[]>("pending_launch_paths");
}

/** Fires when a second launch asks this window to open a folder. The paths stay queued until `pendingLaunchPaths`. */
export function onDefaultExplorerOpen(handler: () => void) {
  return listen("default-explorer-open", () => handler());
}

export function revealPath(path: string) {
  return invoke<void>("reveal_path", { path });
}

export function openUrl(url: string) {
  return invoke<void>("open_url", { url });
}
