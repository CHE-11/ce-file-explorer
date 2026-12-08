import { useEffect, useState } from "react";
import { FolderSearch, Trash2 } from "lucide-react";
import type { DefaultExplorerStatus } from "../../../../../types/app";
import { defaultExplorerStatus, setDefaultExplorer } from "../../../lib/app-client";
import { messageOf, childPath } from "../../../lib/message";
import { Button } from "../../Button";
import { SettingGroup, SettingRow } from "../../SettingRow";
import { Switch } from "../../Switch";
import { SettingsSection } from "./AppearanceSettingsTab";

type GeneralSettingsTabProps = {
  busy: boolean;
  exePath: string;
  folder: string;
  warning: string | null;
  onFolderChange: (folder: string) => void;
  onFolderCommit: () => void;
  onBrowse: () => void;
  onClearFolder: () => void;
  onRevealExe: () => void;
  onSubmit: () => void;
};

export function GeneralSettingsTab({
  busy,
  exePath,
  folder,
  warning,
  onFolderChange,
  onFolderCommit,
  onBrowse,
  onClearFolder,
  onRevealExe,
  onSubmit,
}: GeneralSettingsTabProps) {
  const settingsFile = folder.trim() ? childPath(folder.trim(), "ce-file-explorer.json") : "";

  return (
    <form
      id="settings-panel-general"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <p id="general-settings-intro" className="text-sm leading-5 text-zinc-400">
        The settings folder holds ce-file-explorer.json with your folder aliases, explorer options, and appearance. Leave it blank to keep them on this computer only.
        Open tabs and pane sizes always stay on this computer.
      </p>

      <section id="general-settings-application" className="flex min-w-0 items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2">
        <span id="general-settings-exe-label" className="shrink-0 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
          Application
        </span>
        <p id="general-settings-exe" className="min-w-0 flex-1 truncate font-mono text-xs text-zinc-200 select-all" title={exePath}>
          {exePath || "Looking up this application…"}
        </p>
        <Button
          id="general-settings-exe-reveal"
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          title="Show in File Explorer"
          disabled={busy || exePath.length === 0}
          onClick={onRevealExe}
        >
          <FolderSearch id="general-settings-exe-reveal-icon" className="size-3.5" aria-hidden="true" />
        </Button>
      </section>

      <DefaultExplorerSetting busy={busy} exePath={exePath} />

      <SettingsSection
        id="general-settings-location"
        title="Settings folder"
        hint="Point several computers at the same synced folder to share folder aliases and options. Clearing the folder stops using the file without deleting it."
      >
        <label id="general-settings-folder-label" htmlFor="general-settings-folder-input" className="mb-1 block text-xs font-medium text-zinc-400">
          Folder
        </label>
        <div id="general-settings-folder-row" className="flex items-center gap-2">
          <div id="general-settings-folder-field" className="relative min-w-0 flex-1">
            <input
              id="general-settings-folder-input"
              value={folder}
              onChange={(event) => onFolderChange(event.target.value)}
              onBlur={(event) => {
                const next = event.relatedTarget;
                if (next instanceof HTMLElement && (next.id === "general-settings-browse" || next.id === "general-settings-clear")) {
                  return;
                }
                onFolderCommit();
              }}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              placeholder="\\\\server\\share\\ce-file-explorer"
              className="h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 pr-20 pl-3 font-mono text-sm text-zinc-100 outline-none focus:border-sky-500 disabled:opacity-50"
            />
            <Button
              id="general-settings-clear"
              type="button"
              variant="ghost"
              size="xs"
              className="absolute top-1/2 right-1 -translate-y-1/2"
              onClick={onClearFolder}
              disabled={busy || folder.trim().length === 0}
            >
              <Trash2 id="general-settings-clear-icon" className="size-3.5" aria-hidden="true" />
              <span id="general-settings-clear-label">Clear</span>
            </Button>
          </div>
          <Button id="general-settings-browse" type="button" onClick={onBrowse} disabled={busy}>
            <FolderSearch id="general-settings-browse-icon" className="size-3.5" aria-hidden="true" />
            <span id="general-settings-browse-label">Browse</span>
          </Button>
        </div>
        <p id="general-settings-folder-file" className="mt-2 truncate font-mono text-xs text-zinc-500" title={settingsFile || undefined}>
          {settingsFile ? `Settings file: ${settingsFile}` : "Settings file: on this computer"}
        </p>
      </SettingsSection>

      {warning ? (
        <p id="general-settings-warning" className="text-sm text-amber-300">
          {warning}
        </p>
      ) : null}
    </form>
  );
}

const DEFAULT_EXPLORER_DESCRIPTION =
  "Opening a folder or drive from the desktop, search, or another program opens it in this window. Win+E and the File Explorer taskbar button keep opening Windows Explorer. Turn this off before deleting a portable copy, so those folders keep opening. Uninstalling the installed copy removes this registration.";

function defaultExplorerDescription(status: DefaultExplorerStatus | null, exePath: string) {
  if (!status) {
    return DEFAULT_EXPLORER_DESCRIPTION;
  }
  if (status.owned && !status.registered) {
    return `${DEFAULT_EXPLORER_DESCRIPTION} Folders and drives are only partly registered. Turn this off and on again to finish.`;
  }
  if (!status.owned && status.command.length > 0) {
    const command = status.command.toLowerCase();
    const sameCopy = exePath.length > 0 && command.includes(exePath.toLowerCase());
    if (!sameCopy && command.includes("ce-file-explorer")) {
      return `${DEFAULT_EXPLORER_DESCRIPTION} A different copy of ce-file-explorer is registered. Turning this on switches to this copy.`;
    }
    if (!sameCopy) {
      return `${DEFAULT_EXPLORER_DESCRIPTION} Another program is registered for folders. Turning this on switches folders and drives to this copy.`;
    }
  }
  return DEFAULT_EXPLORER_DESCRIPTION;
}

function DefaultExplorerSetting({ busy, exePath }: { busy: boolean; exePath: string }) {
  const [status, setStatus] = useState<DefaultExplorerStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void defaultExplorerStatus()
      .then((next) => {
        if (!cancelled) {
          setStatus(next);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(messageOf(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = (enabled: boolean) => {
    setPending(true);
    setError(null);
    void setDefaultExplorer(enabled)
      .then(setStatus)
      .catch(async (caught) => {
        setError(messageOf(caught));
        const next = await defaultExplorerStatus().catch(() => null);
        if (next) {
          setStatus(next);
        }
      })
      .finally(() => setPending(false));
  };

  return (
    <div id="general-settings-default-explorer" className="flex flex-col gap-2">
      <SettingGroup id="general-settings-windows" title="Windows">
        <SettingRow id="general-settings-default-explorer-row" title="Default file explorer" description={defaultExplorerDescription(status, exePath)}>
          <Switch
            id="general-settings-default-explorer-switch"
            label="Default file explorer"
            checked={status?.owned ?? false}
            disabled={busy || pending || status === null}
            onChange={toggle}
          />
        </SettingRow>
      </SettingGroup>
      {error ? (
        <p id="general-settings-default-explorer-error" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
