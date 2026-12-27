import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Window, getCurrentWindow } from "@tauri-apps/api/window";
import type { AppSettings, DeepSearchNavigate, DeepSearchWindowSeed, DefaultExplorerStatus, ExplorerSettings, LaunchRequest } from "../../../types/app";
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

/** `color` is `#rrggbb`. The next launch opens its window in it, before the page loads. */
export function rememberWindowColor(color: string) {
  return invoke<void>("remember_window_color", { color });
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

const DEEP_SEARCH_NAVIGATE = "deep-search-navigate";

export function isDeepSearchWindow() {
  return getCurrentWindow().label.startsWith("deep-search-");
}

/** Opens Deep Search in its own window, starting with `query` in the search box. */
export function openDeepSearchWindow(query: string) {
  return invoke<void>("open_deep_search_window", { query });
}

/** The query and opener a Deep Search window was opened with. */
export function deepSearchWindowSeed() {
  return invoke<DeepSearchWindowSeed | null>("window_session");
}

/**
 * Asks an explorer window to show `folder` and brings it forward. Uses the
 * opener if it is still open, then the main window. False when neither is.
 */
export async function showInExplorerWindow(opener: string, navigate: DeepSearchNavigate) {
  const target = (await Window.getByLabel(opener)) ?? (await Window.getByLabel("main"));
  if (!target) {
    return false;
  }
  await emitTo(target.label, DEEP_SEARCH_NAVIGATE, navigate);
  return true;
}

/** Fires in this window when a Deep Search window shows a result here. */
export function onDeepSearchNavigate(handler: (navigate: DeepSearchNavigate) => void) {
  return getCurrentWebviewWindow().listen<DeepSearchNavigate>(DEEP_SEARCH_NAVIGATE, (event) => handler(event.payload));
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
