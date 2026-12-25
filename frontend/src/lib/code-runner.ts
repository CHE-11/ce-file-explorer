import type { CodeRunner } from "../../../types/app";
import { expandScript } from "./context-menu";
import { parentPath } from "./paths";

export const DEFAULT_CODE_RUNNERS: CodeRunner[] = [
  { id: "runner-python", extensions: "py, pyw", command: "python {path}" },
  { id: "runner-node", extensions: "js, mjs, cjs", command: "node {path}" },
  { id: "runner-powershell", extensions: "ps1", command: "powershell.exe -NoProfile -ExecutionPolicy Bypass -File {path}" },
  { id: "runner-batch", extensions: "bat, cmd", command: "{path}" },
];

export function splitExtensions(value: string) {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const part of value.split(/[,\s]+/)) {
    const extension = part.trim().replace(/^\.+/, "").toLowerCase();
    if (!extension || seen.has(extension)) {
      continue;
    }
    seen.add(extension);
    next.push(extension);
  }
  return next;
}

export function normalizeCodeRunners(runners: CodeRunner[] | undefined): CodeRunner[] {
  if (!Array.isArray(runners)) {
    return DEFAULT_CODE_RUNNERS.map((runner) => ({ ...runner }));
  }
  return runners.map((runner, index) => ({
    id: runner.id?.trim() || `runner-${index}`,
    extensions: runner.extensions ?? "",
    command: runner.command ?? "",
  }));
}

export function runnerFor(extension: string, runners: CodeRunner[] | undefined) {
  const needle = extension.trim().replace(/^\.+/, "").toLowerCase();
  if (!needle) {
    return null;
  }
  return normalizeCodeRunners(runners).find((runner) => runner.command.trim() && splitExtensions(runner.extensions).includes(needle)) ?? null;
}

export function expandRunCommand(command: string, path: string) {
  const folder = parentPath(path) ?? path;
  return expandScript(command, [path], folder);
}
