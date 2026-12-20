import { invoke } from "@tauri-apps/api/core";
import type { MenuResult, ModifierKeys, SevenZipAction } from "../../../types/explorer";

export function shellSevenZip(action: SevenZipAction, paths: string[]) {
  return invoke<void>("shell_seven_zip", { action, paths });
}

export function shellOpen(path: string) {
  return invoke<void>("shell_open", { path });
}

export function shellEject(path: string) {
  return invoke<void>("shell_eject", { path });
}

export function shellOpenWith(path: string) {
  return invoke<void>("shell_open_with", { path });
}

export function shellProperties(paths: string[]) {
  return invoke<void>("shell_properties", { paths });
}

export function shellReveal(path: string) {
  return invoke<void>("shell_reveal", { path });
}

export function shellOpenTerminal(path: string) {
  return invoke<void>("shell_open_terminal", { path });
}

/** The Windows context menu at the cursor. Empty `paths` shows the folder background menu. */
export function shellContextMenu(folder: string, paths: string[]) {
  return invoke<MenuResult>("shell_context_menu", { folder, paths });
}

export function modifierKeys() {
  return invoke<ModifierKeys>("shell_modifier_keys");
}

/** Starts a program with the selected paths. Used by Open in rows. */
export function shellRunProgram(program: string, args: string[]) {
  return invoke<void>("shell_run_program", { program, args });
}

/** Runs a command line. Placeholders are already filled in. */
export function shellRunScript(command: string) {
  return invoke<void>("shell_run_script", { command });
}
