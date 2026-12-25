import { normalizeFontWeight, publishFontWeights, readFontWeights, type FontWeights } from "../../../lib/font-weight";
import { open as openFolder } from "@tauri-apps/plugin-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AppSettings, ExplorerSettings } from "../../../../../types/app";
import {
  applyAppearance,
  normalizeColorMode,
  normalizeTheme,
  publishAppearance,
  readAppearance,
  type ColorMode,
  type ThemeId,
} from "../../../lib/appearance";
import { appExecutable, appSettings, appVersion, previewAppSettings, revealPath, saveAppSettings, saveExplorerSettings } from "../../../lib/app-client";
import { cn } from "../../../lib/cn";
import { messageOf, pickedFolderPath } from "../../../lib/message";
import { normalizeDensity, normalizeExplorerRowHeight, normalizeGroupSpacing, publishDensity, publishExplorerDensity, publishExplorerRowHeight, publishGroupSpacing, publishSidebarDensity, readDensity, readExplorerDensity, readExplorerRowHeight, readGroupSpacing, readSidebarDensity } from "../../../lib/density";
import { normalizeFontFamily, publishFontFamily, readFontFamily, type FontFamilyId } from "../../../lib/font-family";
import { useExplorer } from "../../../lib/explorer-store";
import { clampLayoutZoomOffset, layoutZoomAtOffset, layoutZoomBaseline, layoutZoomOffsetBounds } from "../../../lib/layout-zoom";
import { clampZoom, publishExplorerZoom, publishSidebarZoom, publishZoom, readExplorerZoom, readSidebarZoom, readZoom } from "../../../lib/zoom";
import { Button } from "../../Button";
import { Dialog } from "../Dialog";
import { AppearanceSettingsTab } from "./AppearanceSettingsTab";
import { CodeRunnerSettingsTab } from "./CodeRunnerSettingsTab";
import { ExplorerSettingsTab } from "./ExplorerSettingsTab";
import { GeneralSettingsTab } from "./GeneralSettingsTab";

type SettingsDialogProps = {
  open: boolean;
  onClose: () => void;
  onSaved: (settings: AppSettings) => void;
  lastCheck: import("../../../lib/use-app-update").UpdateCheck | null;
  updateChecking?: boolean;
  onCheckForUpdates?: () => void;
};

type SettingsTab = "explorer" | "appearance" | "general" | "code-runner";

type SettingsSnapshot = {
  folder: string;
  zoom: number;
  density: number;
  explorerDensity: number;
  explorerZoom: number;
  explorerRowHeight: number;
  fontFamily: FontFamilyId;
  fontWeights: FontWeights;
  sidebarZoom: number;
  sidebarDensity: number;
  sidebarGroupSpacing: number;
  theme: ThemeId;
  colorMode: ColorMode;
  explorer: ExplorerSettings;
};

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "explorer", label: "Explorer" },
  { id: "code-runner", label: "Code Runner" },
  { id: "appearance", label: "Appearance" },
];

function sameAppearance(left: SettingsSnapshot, right: SettingsSnapshot) {
  return (
    left.folder === right.folder &&
    left.zoom === right.zoom &&
    left.density === right.density &&
    left.explorerDensity === right.explorerDensity &&
    left.explorerZoom === right.explorerZoom &&
    left.explorerRowHeight === right.explorerRowHeight &&
    left.fontFamily === right.fontFamily &&
    JSON.stringify(left.fontWeights) === JSON.stringify(right.fontWeights) &&
    left.sidebarZoom === right.sidebarZoom &&
    left.sidebarDensity === right.sidebarDensity &&
    left.sidebarGroupSpacing === right.sidebarGroupSpacing &&
    left.theme === right.theme &&
    left.colorMode === right.colorMode
  );
}

function sameExplorer(left: ExplorerSettings, right: ExplorerSettings) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function SettingsDialog({ open, onClose, onSaved, lastCheck, updateChecking = false, onCheckForUpdates }: SettingsDialogProps) {
  const { state: live, dispatch } = useExplorer();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<SettingsTab>("general");
  const [exePath, setExePath] = useState("");
  const [version, setVersion] = useState("");
  const [folder, setFolder] = useState("");
  const [zoom, setZoom] = useState(readZoom);
  const [density, setDensity] = useState(readDensity);
  const [explorerDensity, setExplorerDensity] = useState(readExplorerDensity);
  const [explorerZoom, setExplorerZoom] = useState(readExplorerZoom);
  const [explorerRowHeight, setExplorerRowHeight] = useState(readExplorerRowHeight);
  const [fontWeights, setFontWeights] = useState(readFontWeights);
  const [fontFamily, setFontFamily] = useState<FontFamilyId>(readFontFamily);
  const [sidebarZoom, setSidebarZoom] = useState(readSidebarZoom);
  const [sidebarDensity, setSidebarDensity] = useState(readSidebarDensity);
  const [sidebarGroupSpacing, setSidebarGroupSpacing] = useState(readGroupSpacing);
  const [layoutOffset, setLayoutOffset] = useState(0);
  const [theme, setTheme] = useState<ThemeId>(readAppearance().theme);
  const [colorMode, setColorMode] = useState<ColorMode>(readAppearance().colorMode);
  const [explorer, setExplorer] = useState<ExplorerSettings | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<SettingsSnapshot | null>(null);
  const opened = useRef({
    theme: readAppearance().theme,
    colorMode: readAppearance().colorMode,
    zoom: readZoom(),
    density: readDensity(),
    explorerDensity: readExplorerDensity(),
    explorerZoom: readExplorerZoom(),
    explorerRowHeight: readExplorerRowHeight(),
    fontFamily: readFontFamily(),
    fontWeights: readFontWeights(),
    sidebarZoom: readSidebarZoom(),
    sidebarDensity: readSidebarDensity(),
    sidebarGroupSpacing: readGroupSpacing(),
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoaded(null);
    setError(null);
    setTab("general");
    setLayoutOffset(0);
    const appearance = readAppearance();
    opened.current = {
      theme: appearance.theme,
      colorMode: appearance.colorMode,
      zoom: readZoom(),
      density: readDensity(),
      explorerDensity: readExplorerDensity(),
      explorerZoom: readExplorerZoom(),
      explorerRowHeight: readExplorerRowHeight(),
      fontFamily: readFontFamily(),
    fontWeights: readFontWeights(),
      sidebarZoom: readSidebarZoom(),
      sidebarDensity: readSidebarDensity(),
      sidebarGroupSpacing: readGroupSpacing(),
    };
    void (async () => {
      try {
        const [settings, executable, currentVersion] = await Promise.all([
          appSettings(),
          appExecutable().catch(() => ""),
          appVersion().catch(() => ""),
        ]);
        if (cancelled) {
          return;
        }
        const snapshot: SettingsSnapshot = settings.shared
          ? {
              folder: settings.settingsFolder,
              zoom: settings.fontZoom,
              density: normalizeDensity(settings.density),
              explorerDensity: normalizeDensity(settings.explorerDensity),
              explorerZoom: clampZoom(settings.explorerZoom),
              explorerRowHeight: normalizeExplorerRowHeight(settings.explorerRowHeight),
              fontFamily: normalizeFontFamily(settings.fontFamily),
              fontWeights: { fontWeight: normalizeFontWeight(settings.fontWeight), explorerFontWeight: normalizeFontWeight(settings.explorerFontWeight), sidebarFontWeight: normalizeFontWeight(settings.sidebarFontWeight) },
              sidebarZoom: clampZoom(settings.sidebarZoom),
              sidebarDensity: normalizeDensity(settings.sidebarDensity),
              sidebarGroupSpacing: normalizeGroupSpacing(settings.sidebarGroupSpacing),
              theme: normalizeTheme(settings.theme),
              colorMode: normalizeColorMode(settings.colorMode),
              explorer: settings.explorer,
            }
          : {
              folder: settings.settingsFolder,
              zoom: readZoom(),
              density: readDensity(),
              explorerDensity: readExplorerDensity(),
              explorerZoom: readExplorerZoom(),
              explorerRowHeight: readExplorerRowHeight(),
              fontFamily: readFontFamily(),
    fontWeights: readFontWeights(),
              sidebarZoom: readSidebarZoom(),
              sidebarDensity: readSidebarDensity(),
              sidebarGroupSpacing: readGroupSpacing(),
              theme: appearance.theme,
              colorMode: appearance.colorMode,
              explorer: settings.explorer,
            };
        setFolder(snapshot.folder);
        setWarning(settings.warning);
        setExePath(executable);
        setVersion(currentVersion);
        setTheme(snapshot.theme);
        setColorMode(snapshot.colorMode);
        setZoom(snapshot.zoom);
        setDensity(snapshot.density);
        setExplorerDensity(snapshot.explorerDensity);
        setExplorerZoom(snapshot.explorerZoom);
        setExplorerRowHeight(snapshot.explorerRowHeight);
        setFontFamily(snapshot.fontFamily);
        setFontWeights(snapshot.fontWeights);
        setSidebarZoom(snapshot.sidebarZoom);
        setSidebarDensity(snapshot.sidebarDensity);
        setSidebarGroupSpacing(snapshot.sidebarGroupSpacing);
        setExplorer(snapshot.explorer);
        setLoaded(snapshot);
        if (settings.shared) {
          publishAppearance(snapshot.theme, snapshot.colorMode);
          publishZoom(snapshot.zoom);
          publishDensity(snapshot.density);
          publishExplorerDensity(snapshot.explorerDensity);
          publishExplorerZoom(snapshot.explorerZoom);
          publishExplorerRowHeight(snapshot.explorerRowHeight);
          publishFontFamily(snapshot.fontFamily);
          publishFontWeights(snapshot.fontWeights);
          publishSidebarZoom(snapshot.sidebarZoom);
          publishSidebarDensity(snapshot.sidebarDensity);
          publishGroupSpacing(snapshot.sidebarGroupSpacing);
        }
      } catch (caught) {
        if (!cancelled) {
          setError(messageOf(caught));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    setExplorer((current) => {
      if (!current || (current.contextMenus === live.settings.contextMenus && current.contextMenuAppearance === live.settings.contextMenuAppearance)) {
        return current;
      }
      return { ...current, contextMenus: live.settings.contextMenus, contextMenuAppearance: live.settings.contextMenuAppearance };
    });
  }, [live.settings.contextMenus, live.settings.contextMenuAppearance]);

  const restore = () => {
    publishAppearance(opened.current.theme, opened.current.colorMode);
    publishZoom(opened.current.zoom);
    publishDensity(opened.current.density);
    publishExplorerDensity(opened.current.explorerDensity);
    publishExplorerZoom(opened.current.explorerZoom);
    publishExplorerRowHeight(opened.current.explorerRowHeight);
    publishFontFamily(opened.current.fontFamily);
    publishFontWeights(opened.current.fontWeights);
    publishSidebarZoom(opened.current.sidebarZoom);
    publishSidebarDensity(opened.current.sidebarDensity);
    publishGroupSpacing(opened.current.sidebarGroupSpacing);
    applyAppearance(opened.current.theme, opened.current.colorMode);
  };

  const requestClose = () => {
    if (saving || live.contextMenuEditor) {
      return;
    }
    restore();
    onClose();
  };

  const commitFolder = async (nextFolder: string) => {
    const trimmed = nextFolder.trim();
    if (!trimmed) {
      setWarning(null);
      return;
    }
    try {
      const preview = await previewAppSettings(trimmed);
      setWarning(preview.warning);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    }
  };

  const browse = async () => {
    const picked = await openFolder({ directory: true, multiple: false, title: "Choose the settings folder" });
    const next = pickedFolderPath(picked);
    if (!next) {
      return;
    }
    setFolder(next);
    await commitFolder(next);
  };

  const changeLayoutOffset = (requested: number) => {
    const scales = { zoom, density, explorerDensity, explorerZoom, sidebarZoom, sidebarDensity };
    const baseline = layoutZoomBaseline(scales, layoutOffset);
    const next = clampLayoutZoomOffset(requested, layoutZoomOffsetBounds(baseline));
    if (next === layoutOffset) {
      return;
    }
    const scaled = layoutZoomAtOffset(baseline, next);
    setLayoutOffset(next);
    setZoom(publishZoom(scaled.zoom));
    setDensity(publishDensity(scaled.density));
    setExplorerDensity(publishExplorerDensity(scaled.explorerDensity));
    setExplorerZoom(publishExplorerZoom(scaled.explorerZoom));
    setSidebarZoom(publishSidebarZoom(scaled.sidebarZoom));
    setSidebarDensity(publishSidebarDensity(scaled.sidebarDensity));
  };

  const current: SettingsSnapshot | null = explorer
    ? { folder, zoom, density, explorerDensity, explorerZoom, explorerRowHeight, fontFamily, fontWeights, sidebarZoom, sidebarDensity, sidebarGroupSpacing, theme, colorMode, explorer }
    : null;
  const appearanceDirty = loaded !== null && current !== null && !sameAppearance(loaded, current);
  const explorerDirty = loaded !== null && explorer !== null && !sameExplorer(loaded.explorer, explorer);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      let saved = await saveAppSettings({
        settingsFolder: folder.trim(),
        fontZoom: zoom,
        density: String(density),
        explorerDensity: String(explorerDensity),
        explorerZoom,
        explorerRowHeight,
        fontFamily,
        ...fontWeights,
        sidebarZoom,
        sidebarDensity: String(sidebarDensity),
        sidebarGroupSpacing,
        theme,
        colorMode,
      });
      if (explorerDirty && explorer) {
        saved = { ...saved, explorer: await saveExplorerSettings(explorer) };
      }
      publishAppearance(saved.theme, saved.colorMode);
      publishZoom(saved.fontZoom);
      publishDensity(saved.density);
      publishExplorerDensity(saved.explorerDensity);
      publishExplorerZoom(saved.explorerZoom);
      publishExplorerRowHeight(saved.explorerRowHeight);
      publishFontFamily(saved.fontFamily);
      publishFontWeights(saved);
      publishSidebarZoom(saved.sidebarZoom);
      publishSidebarDensity(saved.sidebarDensity);
      publishGroupSpacing(saved.sidebarGroupSpacing);
      onSaved(saved);
      onClose();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setSaving(false);
    }
  };

  const busy = loading || saving;
  const dirty = appearanceDirty || explorerDirty;

  const tabs = (
    <div id="settings-tabs" role="tablist" aria-label="Settings sections" className="flex flex-wrap gap-1">
      {TABS.map((entry) => {
        const selected = tab === entry.id;
        return (
          <button
            id={`settings-tab-${entry.id}`}
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`settings-panel-${entry.id}`}
            disabled={busy}
            onClick={() => setTab(entry.id)}
            className={cn(
              "-mb-px border-b-2 px-3 py-3 text-sm disabled:opacity-50",
              selected ? "border-sky-500 text-zinc-100" : "border-transparent text-zinc-400 hover:text-zinc-200",
            )}
          >
            <span id={`settings-tab-${entry.id}-label`}>{entry.label}</span>
          </button>
        );
      })}
      <button
        id="settings-tab-context-menu-editor"
        type="button"
        aria-haspopup="dialog"
        disabled={busy || live.contextMenuEditor}
        onClick={() => {
          requestClose();
          dispatch({ type: "contextMenuEditor", open: true });
        }}
        className="-mb-px border-b-2 border-transparent px-3 py-3 text-sm text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
      >
        Context Menu Editor
      </button>
    </div>
  );

  return (
    <Dialog
      id="settings-dialog"
      ariaLabel="Settings"
      open={open}
      onClose={requestClose}
      backdropClassName="items-start"
      panelClassName="max-h-[calc(100vh-3rem)] max-w-3xl"
      bodyClassName="flex-auto"
      header={tabs}
      headerActions={
        <>
          {dirty ? (
            <>
              <Button id="app-settings-cancel" variant="ghost" onClick={requestClose} disabled={saving}>
                <span id="app-settings-cancel-label">Cancel</span>
              </Button>
              <Button id="app-settings-save" variant="primary" onClick={() => void save()} disabled={busy}>
                <span id="app-settings-save-label">{saving ? "Saving…" : "Save"}</span>
              </Button>
            </>
          ) : null}
          <Button id="app-settings-close" variant="ghost" size="sm" aria-label="Close settings" title="Close" onClick={requestClose} disabled={saving}>
            <X id="app-settings-close-icon" className="size-4" aria-hidden="true" />
          </Button>
        </>
      }
    >
      {loading || !explorer ? (
        <p id="settings-loading" className="text-sm text-zinc-400">
          {error ?? "Loading settings…"}
        </p>
      ) : (
        <>
          {tab === "explorer" ? <ExplorerSettingsTab busy={busy} settings={explorer} onChange={setExplorer} /> : null}
          {tab === "code-runner" ? <CodeRunnerSettingsTab busy={busy} settings={explorer} onChange={setExplorer} /> : null}
          {tab === "general" ? (
            <GeneralSettingsTab
              busy={busy}
              exePath={exePath}
              version={version}
              lastCheck={lastCheck}
              checkingUpdates={updateChecking}
              onCheckForUpdates={onCheckForUpdates}
              folder={folder}
              warning={warning}
              onFolderChange={setFolder}
              onFolderCommit={() => void commitFolder(folder)}
              onBrowse={() => void browse()}
              onClearFolder={() => {
                setFolder("");
                setWarning(null);
              }}
              onRevealExe={() => void revealPath(exePath).catch((caught) => setError(messageOf(caught)))}
              onSubmit={() => void save()}
            />
          ) : null}
          {tab === "appearance" ? (
            <AppearanceSettingsTab
              busy={busy}
              folder={folder}
              zoom={zoom}
              density={density}
              explorerDensity={explorerDensity}
              explorerZoom={explorerZoom}
              explorerRowHeight={explorerRowHeight}
              fontFamily={fontFamily}
              fontWeights={fontWeights}
              onFontWeightChange={(key, value) => setFontWeights(publishFontWeights({ ...fontWeights, [key]: value }))}
              sidebarZoom={sidebarZoom}
              sidebarDensity={sidebarDensity}
              sidebarGroupSpacing={sidebarGroupSpacing}
              layoutOffset={layoutOffset}
              theme={theme}
              colorMode={colorMode}
              onZoomChange={(next) => setZoom(publishZoom(next))}
              onDensityChange={(next) => setDensity(publishDensity(next))}
              onExplorerDensityChange={(next) => setExplorerDensity(publishExplorerDensity(next))}
              onExplorerZoomChange={(next) => setExplorerZoom(publishExplorerZoom(next))}
              onExplorerRowHeightChange={(next) => setExplorerRowHeight(publishExplorerRowHeight(next))}
              onFontFamilyChange={(next) => setFontFamily(publishFontFamily(next))}
              onSidebarZoomChange={(next) => setSidebarZoom(publishSidebarZoom(next))}
              onSidebarDensityChange={(next) => setSidebarDensity(publishSidebarDensity(next))}
              onSidebarGroupSpacingChange={(next) => setSidebarGroupSpacing(publishGroupSpacing(next))}
              onLayoutOffsetChange={changeLayoutOffset}
              onThemeChange={(next) => {
                setTheme(next);
                publishAppearance(next, colorMode);
              }}
              onColorModeChange={(next) => {
                setColorMode(next);
                publishAppearance(theme, next);
              }}
              onSubmit={() => void save()}
            />
          ) : null}

          {error ? (
            <p id="settings-error" className="mt-3 text-sm text-red-400">
              {error}
            </p>
          ) : null}

        </>
      )}
    </Dialog>
  );
}
