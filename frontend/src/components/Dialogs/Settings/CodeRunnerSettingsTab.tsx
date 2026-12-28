import { Trash2 } from "lucide-react";
import type { CodeRunner, ExplorerSettings } from "../../../../../types/app";
import { DEFAULT_CODE_RUNNERS, normalizeCodeRunners } from "../../../lib/code-runner";
import { Button } from "../../Button";
import { SETTING_INPUT, SettingGroup, SettingRow } from "../../SettingRow";

const MAX_RUNNERS = 40;

type Props = {
  busy: boolean;
  settings: ExplorerSettings;
  onChange: (settings: ExplorerSettings) => void;
};

export function CodeRunnerSettingsTab({ busy, settings, onChange }: Props) {
  const runners = normalizeCodeRunners(settings.codeRunners);

  const setRunners = (codeRunners: CodeRunner[]) => onChange({ ...settings, codeRunners });
  const update = (id: string, patch: Partial<CodeRunner>) => {
    setRunners(runners.map((runner) => (runner.id === id ? { ...runner, ...patch } : runner)));
  };

  return (
    <div id="settings-panel-code-runner" className="flex flex-col gap-4">
      <SettingGroup id="code-runner-settings" title="Code Runner">
        <SettingRow
          id="code-runner-settings-intro"
          title="Run files from Quick Look or the File menu"
          description="Each row maps extensions to a command. Quick Look shows output inline. Run and Run as Administrator open a separate command terminal. Use {path}, {folder}, and {name} without adding quotes."
        >
          <div id="code-runner-settings-actions" className="flex items-center gap-2">
            <Button
              id="code-runner-settings-defaults"
              size="sm"
              disabled={busy}
              onClick={() => setRunners(DEFAULT_CODE_RUNNERS.map((runner) => ({ ...runner })))}
            >
              <span id="code-runner-settings-defaults-label">Restore defaults</span>
            </Button>
            <Button
              id="code-runner-settings-add"
              size="sm"
              disabled={busy || runners.length >= MAX_RUNNERS}
              onClick={() => setRunners([...runners, { id: crypto.randomUUID(), extensions: "", command: "" }])}
            >
              <span id="code-runner-settings-add-label">Add</span>
            </Button>
          </div>
        </SettingRow>
        {runners.length === 0 ? (
          <p id="code-runner-settings-empty" className="px-3 py-3 text-sm text-zinc-400">
            No runners yet. Add a row to run a file type from Quick Look.
          </p>
        ) : (
          runners.map((runner) => {
            const base = `code-runner-${runner.id}`;
            return (
              <div id={`${base}-row`} key={runner.id} className="flex flex-col gap-2 px-3 py-2.5">
                <div id={`${base}-fields`} className="flex flex-wrap items-center gap-2">
                  <input
                    id={`${base}-extensions`}
                    className={`${SETTING_INPUT} w-40`}
                    value={runner.extensions}
                    disabled={busy}
                    spellCheck={false}
                    placeholder="py, pyw"
                    aria-label="File extensions"
                    onChange={(event) => update(runner.id, { extensions: event.target.value })}
                  />
                  <input
                    id={`${base}-command`}
                    className={`${SETTING_INPUT} min-w-0 flex-1`}
                    value={runner.command}
                    disabled={busy}
                    spellCheck={false}
                    placeholder="python {path}"
                    aria-label="Command line"
                    onChange={(event) => update(runner.id, { command: event.target.value })}
                  />
                  <Button
                    id={`${base}-remove`}
                    variant="ghost"
                    size="xs"
                    aria-label="Remove runner"
                    title="Remove"
                    disabled={busy}
                    onClick={() => setRunners(runners.filter((item) => item.id !== runner.id))}
                  >
                    <Trash2 id={`${base}-remove-icon`} className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </SettingGroup>
    </div>
  );
}
