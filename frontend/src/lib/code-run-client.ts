import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { CodeRunExit, CodeRunOutput, CodeRunStarted } from "../../../types/explorer";

export function startCodeRun(path: string, command: string) {
  return invoke<CodeRunStarted>("code_run_start", { path, command });
}

export function stopCodeRun() {
  return invoke<void>("code_run_stop");
}

export function sendCodeRunInput(text: string) {
  return invoke<void>("code_run_input", { text });
}

export function onCodeRunOutput(handler: (output: CodeRunOutput) => void) {
  return listen<CodeRunOutput>("code-run-output", (event) => handler(event.payload));
}

export function onCodeRunExit(handler: (exit: CodeRunExit) => void) {
  return listen<CodeRunExit>("code-run-exit", (event) => handler(event.payload));
}
