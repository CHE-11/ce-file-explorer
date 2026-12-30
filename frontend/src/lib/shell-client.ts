import { invoke } from "@tauri-apps/api/core";
import type { MenuResult, ModifierKeys, RunFileRequest, SevenZipAction } from "../../../types/explorer";

export function shellSevenZip(action: SevenZipAction, paths: string[]) {
  return invoke<void>("shell_seven_zip", { action, paths });
}

export function shellOpen(path: string) {
  return invoke<void>("shell_open", { path });
}

export function shellEject(path: string, serial: number | null) {
  return invoke<void>("shell_eject", { path, serial });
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

export function shellRunFile(request: RunFileRequest) {
  return invoke<void>("shell_run_file", request);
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

/** Split only the user's options. Selected paths are already separate arguments. */
export async function shellRunProgram(program: string, paths: string[], options = "") {
  const args: string[] = [];
  let quoted = false;
  let value = "";
  let started = false;
  for (const [token] of options.matchAll(/\\*"|[ \t]+|[^"\\ \t]+|\\+/g)) {
    if (!quoted && /^[ \t]/.test(token)) {
      if (started) args.push(value);
      value = "";
      started = false;
      continue;
    }
    started = true;
    if (token.endsWith('"')) {
      // Windows treats pairs of backslashes before a quote as literal slashes.
      const slashes = token.length - 1;
      value += "\\".repeat(Math.floor(slashes / 2));
      if (slashes % 2) value += '"';
      else quoted = !quoted;
    } else {
      value += token;
    }
  }
  if (quoted) throw new Error("Close the double quote in the program arguments.");
  if (started) args.push(value);
  args.push(...paths);
  return invoke<void>("shell_run_program", { program, args });
}

/** Runs a command line. Placeholders are already filled in. */
export function shellRunScript(command: string) {
  return invoke<void>("shell_run_script", { command });
}
