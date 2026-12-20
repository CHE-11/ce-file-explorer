import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCcw, FolderSearch, Trash2 } from "lucide-react";
import type { DefaultExplorerStatus } from "../../../../../types/app";
import type { UpdateCheck } from "../../../lib/use-app-update";
import { openUrl, defaultExplorerStatus, setDefaultExplorer } from "../../../lib/app-client";
import { messageOf, childPath } from "../../../lib/message";
import { Button } from "../../Button";
import { SettingGroup, SettingRow } from "../../SettingRow";
import { Switch } from "../../Switch";
import { SettingsSection } from "./AppearanceSettingsTab";

type GeneralSettingsTabProps = {
  busy: boolean;
  exePath: string;
  lastCheck: UpdateCheck | null;
  version: string;
  checkingUpdates: boolean;
  onCheckForUpdates?: () => void;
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
  lastCheck,
  version,
  checkingUpdates,
  onCheckForUpdates,
  folder,
  warning,
  onFolderChange,
  onFolderCommit,
  onBrowse,
  onClearFolder,
  onRevealExe,
  onSubmit,
}: GeneralSettingsTabProps) {
  const [releaseNotesError, setReleaseNotesError] = useState("");
  const versionLabel = version.trim().replace(/^v/i, "");
  const openReleaseNotes = async () => {
    setReleaseNotesError("");
    try {
      await openUrl("https://github.com/CHE-11/ce-file-explorer/releases");
    } catch (error) {
      setReleaseNotesError(String(error));
    }
  };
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

      <SettingsSection id="general-settings-application" title="Application">
        <div id="general-settings-application-fields" className="mt-3 flex flex-col gap-4">
          <div id="general-settings-version-block" className="flex flex-wrap items-center justify-between gap-4">
            <div id="general-settings-version-copy" className="min-w-0 flex-1 basis-48">
              <p id="general-settings-version-label" className="text-xs font-medium text-zinc-400">
                App version
              </p>
              <div id="general-settings-version-row" className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <p id="general-settings-version" className="font-mono text-sm leading-5 text-zinc-200 tabular-nums">
                  {versionLabel ? `v${versionLabel}` : "Unavailable"}
                </p>
                <Button
                  id="general-settings-release-notes"
                  type="button"
                  variant="link"
                  size="xs"
                  className="shrink-0"
                  disabled={busy}
                  title="Open release notes on GitHub"
                  onClick={() => void openReleaseNotes()}
                >
                  <span id="general-settings-release-notes-label">Release notes</span>
                  <ExternalLink id="general-settings-release-notes-icon" className="size-3" aria-hidden="true" />
                </Button>
              </div>
              {releaseNotesError ? (
                <p id="general-settings-release-notes-error" className="mt-1 text-xs leading-5 text-amber-300">
                  {releaseNotesError}
                </p>
              ) : null}
              {lastCheck && (
                <p id="general-settings-update-status" role="status" className="mt-1 flex flex-wrap items-center gap-1.5 text-xs leading-5 text-zinc-500">
                  Last checked {lastCheck.at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                  <span aria-hidden="true">·</span>
                  <span title={lastCheck.error} className={lastCheck.error ? "text-amber-300" : lastCheck.available ? "text-sky-400" : "text-emerald-300"}>
                    {lastCheck.error ? "Check failed" : lastCheck.available ? "Update available" : "Up to date"}
                  </span>
                </p>
              )}
            </div>
            <Button
              id="general-settings-check-updates"
              type="button"
              size="sm"
              variant="outline"
              className={checkingUpdates ? "shrink-0 disabled:opacity-100" : "shrink-0"}
              disabled={busy || checkingUpdates || !onCheckForUpdates}
              aria-busy={checkingUpdates}
              onClick={onCheckForUpdates}
            >
              {checkingUpdates ? (
                <Loader2 id="general-settings-check-updates-spinner" className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCcw id="general-settings-check-updates-icon" className="size-3.5" aria-hidden="true" />
              )}
              <span id="general-settings-check-updates-label">{checkingUpdates ? "Checking…" : "Check for updates"}</span>
            </Button>
          </div>

          <div id="general-settings-exe-block">
            <p id="general-settings-exe-label" className="mb-1.5 text-xs font-medium text-zinc-400">
              Install location
            </p>
            <div id="general-settings-exe-row" className="flex min-w-0 items-center gap-2">
              <p
                id="general-settings-exe"
                className="min-w-0 flex-1 truncate rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-xs leading-5 text-zinc-200 select-all"
                title={exePath}
              >
                {exePath || "Looking up this application…"}
              </p>
              <Button
                id="general-settings-exe-reveal"
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0"
                aria-label="Show in File Explorer"
                title="Show in File Explorer"
                disabled={busy || exePath.length === 0}
                onClick={onRevealExe}
              >
                <FolderSearch id="general-settings-exe-reveal-icon" className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </SettingsSection>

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
