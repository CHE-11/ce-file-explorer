import type { ExplorerSettings, ExplorerView, PreviewPlacement } from "../../../../../types/app";
import { SETTING_SELECT, SettingGroup, SettingRow } from "../../SettingRow";
import { Switch } from "../../Switch";
import { VIEW_CHOICES } from "../../../lib/views";
import { FileIconSettings } from "./FileIconSettings";

type ExplorerSettingsTabProps = {
  busy: boolean;
  settings: ExplorerSettings;
  onChange: (settings: ExplorerSettings) => void;
};

export function ExplorerSettingsTab({ busy, settings, onChange }: ExplorerSettingsTabProps) {
  const set = <K extends keyof ExplorerSettings>(key: K, value: ExplorerSettings[K]) => onChange({ ...settings, [key]: value });

  return (
    <div id="settings-panel-explorer" className="flex flex-col gap-4">
      <SettingGroup id="explorer-settings-layout" title="Layout">
        <SettingRow id="explorer-settings-panes" title="Panes" description="How many folders sit side by side. Ctrl+Alt+1, 2, or 3 changes this while you work.">
          <select
            id="explorer-settings-panes-select"
            className={SETTING_SELECT}
            value={settings.paneCount}
            disabled={busy}
            onChange={(event) => set("paneCount", Number(event.target.value))}
          >
            <option id="explorer-settings-panes-1" value={1}>
              One
            </option>
            <option id="explorer-settings-panes-2" value={2}>
              Two
            </option>
            <option id="explorer-settings-panes-3" value={3}>
              Three
            </option>
          </select>
        </SettingRow>
        <SettingRow id="explorer-settings-view" title="View for new tabs" description="Details is a list with columns. Grid shows thumbnails.">
          <select
            id="explorer-settings-view-select"
            className={SETTING_SELECT}
            value={settings.defaultView}
            disabled={busy}
            onChange={(event) => set("defaultView", event.target.value as ExplorerView)}
          >
            {VIEW_CHOICES.map((choice) => (
              <option id={`explorer-settings-view-${choice.view}`} key={choice.view} value={choice.view}>
                {choice.label}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow id="explorer-settings-preview" title="Preview panel" description="Shows the selected file. F3 toggles it.">
          <Switch id="explorer-settings-preview-switch" label="Preview panel" checked={settings.previewVisible} disabled={busy} onChange={(next) => set("previewVisible", next)} />
        </SettingRow>
        <SettingRow
          id="explorer-settings-preview-place"
          title="Preview position"
          description="With one pane, the preview can sit on the side or along the bottom. With two or three panes, each pane has its own preview along the bottom."
        >
          <select
            id="explorer-settings-preview-place-select"
            className={SETTING_SELECT}
            value={settings.previewPlacement === "bottom" ? "bottom" : "side"}
            disabled={busy}
            onChange={(event) => set("previewPlacement", event.target.value as PreviewPlacement)}
          >
            <option id="explorer-settings-preview-place-side" value="side">
              Side
            </option>
            <option id="explorer-settings-preview-place-bottom" value="bottom">
              Below
            </option>
          </select>
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="explorer-settings-files" title="Files">
        <SettingRow id="explorer-settings-hidden" title="Show hidden files" description="Ctrl+H toggles this while you work.">
          <Switch id="explorer-settings-hidden-switch" label="Show hidden files" checked={settings.showHidden} disabled={busy} onChange={(next) => set("showHidden", next)} />
        </SettingRow>
        <SettingRow id="explorer-settings-system" title="Show protected system files" description="Files Windows marks as system, such as desktop.ini.">
          <Switch id="explorer-settings-system-switch" label="Show protected system files" checked={settings.showSystem} disabled={busy} onChange={(next) => set("showSystem", next)} />
        </SettingRow>
        <SettingRow id="explorer-settings-extensions" title="Show file extensions in names" description="The Type column shows the extension either way.">
          <Switch id="explorer-settings-extensions-switch" label="Show file extensions" checked={settings.showExtensions} disabled={busy} onChange={(next) => set("showExtensions", next)} />
        </SettingRow>
        <SettingRow id="explorer-settings-folders-on-top" title="Folders on top" description="Keeps folders above files. Off, they follow the column you sort by.">
          <Switch
            id="explorer-settings-folders-on-top-switch"
            label="Folders on top"
            checked={settings.foldersOnTop}
            disabled={busy}
            onChange={(next) => set("foldersOnTop", next)}
          />
        </SettingRow>
        <SettingRow id="explorer-settings-downloads" title="Show download activity" description="Shows a spinner for incomplete browser downloads, including paused downloads.">
          <Switch id="explorer-settings-downloads-switch" label="Show download activity" checked={settings.showDownloadActivity} disabled={busy} onChange={(next) => set("showDownloadActivity", next)} />
        </SettingRow>
        <SettingRow id="explorer-settings-folder-sizes" title="Folder sizes" description="Measures each folder in view and shows its size. Large folders take a moment.">
          <Switch id="explorer-settings-folder-sizes-switch" label="Folder sizes" checked={settings.folderSizes} disabled={busy} onChange={(next) => set("folderSizes", next)} />
        </SettingRow>
        <SettingRow id="explorer-settings-confirm-delete" title="Confirm before deleting" description="Asks before moving items to the Recycle Bin. Shift+Delete always asks.">
          <Switch id="explorer-settings-confirm-delete-switch" label="Confirm before deleting" checked={settings.confirmDelete} disabled={busy} onChange={(next) => set("confirmDelete", next)} />
        </SettingRow>
        <SettingRow id="explorer-settings-in-app-transfers" title="In-app transfer queue & conflict resolver" description="Supports queuing, pause/resume, and side-by-side conflict comparisons. Turn off to use Windows shell dialogs.">
          <Switch
            id="explorer-settings-in-app-transfers-switch"
            label="In-app transfer queue & conflict resolver"
            checked={settings.inAppTransfers ?? true}
            disabled={busy}
            onChange={(next) => set("inAppTransfers", next)}
          />
        </SettingRow>
      </SettingGroup>

      <FileIconSettings busy={busy} overrides={settings.iconOverrides ?? []} onChange={(iconOverrides) => set("iconOverrides", iconOverrides)} />

      <SettingGroup id="explorer-settings-tabs" title="Tabs">
        <SettingRow id="explorer-settings-close-tab-double-click" title="Double-click a tab to close" description="Closes the tab. The last tab in a pane stays open. Middle-click and Ctrl+W still close a tab.">
          <Switch
            id="explorer-settings-close-tab-double-click-switch"
            label="Double-click a tab to close"
            checked={settings.closeTabOnDoubleClick}
            disabled={busy}
            onChange={(next) => set("closeTabOnDoubleClick", next)}
          />
        </SettingRow>
      </SettingGroup>
    </div>
  );
}
