import type { FontWeights } from "../../../lib/font-weight";
import type { ReactNode } from "react";
import { Button } from "../../Button";
import { useExplorer } from "../../../lib/explorer-store";
import {
  COLOR_MODE_OPTIONS,
  resolveMode,
  THEME_STYLESHEET_NAME,
  THEMES,
  type ColorMode,
  type ThemeId,
} from "../../../lib/appearance";
import { cn } from "../../../lib/cn";
import { childPath } from "../../../lib/message";
import { DENSITY_OPTIONS, DENSITY_STEP, EXPLORER_ROW_HEIGHT_STEP, GROUP_SPACING_STEP, MAX_DENSITY, MAX_EXPLORER_ROW_HEIGHT, MAX_GROUP_SPACING, MIN_DENSITY, MIN_EXPLORER_ROW_HEIGHT, MIN_GROUP_SPACING } from "../../../lib/density";
import { FONT_FAMILY_OPTIONS, type FontFamilyId } from "../../../lib/font-family";
import { OVERALL_ZOOM_STEP, layoutZoomBaseline, layoutZoomOffsetBounds } from "../../../lib/layout-zoom";
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from "../../../lib/zoom";

function formatLayoutOffset(offset: number) {
  return `${offset > 0 ? "+" : ""}${offset}%`;
}

type AppearanceSettingsTabProps = {
  busy: boolean;
  folder: string;
  zoom: number;
  density: number;
  explorerDensity: number;
  explorerZoom: number;
  explorerRowHeight: number;
  fontFamily: FontFamilyId;
  fontWeights: FontWeights;
  onFontWeightChange: (key: keyof FontWeights, value: number) => void;
  sidebarZoom: number;
  sidebarDensity: number;
  sidebarGroupSpacing: number;
  layoutOffset: number;
  theme: ThemeId;
  colorMode: ColorMode;
  onZoomChange: (zoom: number) => void;
  onDensityChange: (density: number) => void;
  onExplorerDensityChange: (density: number) => void;
  onExplorerZoomChange: (zoom: number) => void;
  onExplorerRowHeightChange: (height: number) => void;
  onFontFamilyChange: (fontFamily: FontFamilyId) => void;
  onSidebarZoomChange: (zoom: number) => void;
  onSidebarDensityChange: (density: number) => void;
  onSidebarGroupSpacingChange: (spacing: number) => void;
  onLayoutOffsetChange: (offset: number) => void;
  onThemeChange: (theme: ThemeId) => void;
  onColorModeChange: (colorMode: ColorMode) => void;
  onSubmit: () => void;
};

export function AppearanceSettingsTab({
  busy,
  folder,
  zoom,
  density,
  explorerDensity,
  explorerZoom,
  explorerRowHeight,
  fontFamily,
  fontWeights,
  onFontWeightChange,
  sidebarZoom,
  sidebarDensity,
  sidebarGroupSpacing,
  layoutOffset,
  theme,
  colorMode,
  onZoomChange,
  onDensityChange,
  onExplorerDensityChange,
  onExplorerZoomChange,
  onExplorerRowHeightChange,
  onFontFamilyChange,
  onSidebarZoomChange,
  onSidebarDensityChange,
  onSidebarGroupSpacingChange,
  onLayoutOffsetChange,
  onThemeChange,
  onColorModeChange,
  onSubmit,
}: AppearanceSettingsTabProps) {
  const { dispatch } = useExplorer();
  const themeStylesheet = folder.trim() ? childPath(folder.trim(), THEME_STYLESHEET_NAME) : "";
  const layoutBounds = layoutZoomOffsetBounds(
    layoutZoomBaseline({ zoom, density, explorerDensity, explorerZoom, sidebarZoom, sidebarDensity }, layoutOffset),
  );
  const layoutPinned = layoutBounds.min === layoutBounds.max;

  return (
    <form
      id="settings-panel-appearance"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <p id="appearance-settings-intro" className="text-sm leading-5 text-zinc-400">
        Font, text size, spacing, and color mode apply as you change them. Save keeps the choice in the settings folder when one is set.
      </p>

      <SettingsSection id="appearance-settings-typography" title="Typography" hint="Font family applies across the app.">
        <label id="appearance-settings-font-label" htmlFor="appearance-settings-font" className="mb-1 block text-xs font-medium text-zinc-400">
          Font family
        </label>
        <select
          id="appearance-settings-font"
          value={fontFamily}
          disabled={busy}
          onChange={(event) => onFontFamilyChange(event.target.value as FontFamilyId)}
          className="h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 disabled:opacity-50"
        >
          {FONT_FAMILY_OPTIONS.map((option) => (
            <option id={`appearance-settings-font-option-${option.id.replace(/\s+/g, "-").toLowerCase()}`} key={option.id} value={option.id} style={{ fontFamily: option.id }}>
              {option.label}
            </option>
          ))}
        </select>
      </SettingsSection>

      <SettingsSection
        id="appearance-settings-overall"
        title="Overall zoom"
        hint="Moves text size and spacing for the app, the folder view, and the sidebar by the same amount. The gap between those layouts stays the same."
      >
        <label id="appearance-settings-overall-zoom-label" htmlFor="appearance-settings-overall-zoom" className="mb-1 block text-xs font-medium text-zinc-400">
          Zoom
        </label>
        <div id="appearance-settings-overall-zoom-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-overall-zoom"
            type="range"
            min={layoutBounds.min}
            max={layoutBounds.max}
            step={OVERALL_ZOOM_STEP}
            value={layoutOffset}
            disabled={busy || layoutPinned}
            aria-valuemin={layoutBounds.min}
            aria-valuemax={layoutBounds.max}
            aria-valuenow={layoutOffset}
            aria-valuetext={formatLayoutOffset(layoutOffset)}
            onChange={(event) => onLayoutOffsetChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-overall-zoom-value" className="w-14 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {formatLayoutOffset(layoutOffset)}
          </span>
        </div>
        <p id="appearance-settings-overall-zoom-hint" className="mt-1 text-xs text-zinc-500">
          {layoutPinned
            ? "These layouts are at opposite limits. Give one of them some room below, and they can move together again."
            : `0% keeps each layout where it is now. Range ${formatLayoutOffset(layoutBounds.min)} to ${formatLayoutOffset(layoutBounds.max)} in ${OVERALL_ZOOM_STEP}% steps. Group spacing and row height keep their own pixel sizes.`}
        </p>
      </SettingsSection>

      <SettingsSection id="appearance-settings-layout" title="App layout" hint="Text size and spacing for the toolbar, dialogs, and the rest of the window. The file list has its own text size and spacing.">
        <FontWeightControl id="layout" value={fontWeights.fontWeight} busy={busy} onChange={(value) => onFontWeightChange("fontWeight", value)} />
        <label id="appearance-settings-zoom-label" htmlFor="appearance-settings-zoom" className="mb-1 block text-xs font-medium text-zinc-400">
          Text size
        </label>
        <div id="appearance-settings-zoom-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-zoom"
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={ZOOM_STEP}
            value={zoom}
            disabled={busy}
            aria-valuemin={MIN_ZOOM}
            aria-valuemax={MAX_ZOOM}
            aria-valuenow={zoom}
            onChange={(event) => onZoomChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-zoom-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {zoom}%
          </span>
        </div>
        <p id="appearance-settings-zoom-hint" className="mt-1 text-xs text-zinc-500">
          Ctrl plus and Ctrl minus change this while you work. Range {MIN_ZOOM}%–{MAX_ZOOM}% in {ZOOM_STEP}% steps. The file list and thumbnails have their own text size.
        </p>

        <label
          id="appearance-settings-density-label"
          htmlFor="appearance-settings-density"
          className="mt-4 mb-1 block text-xs font-medium text-zinc-400"
        >
          Spacing
        </label>
        <div id="appearance-settings-density-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-density"
            type="range"
            min={MIN_DENSITY}
            max={MAX_DENSITY}
            step={DENSITY_STEP}
            value={density}
            disabled={busy}
            aria-valuemin={MIN_DENSITY}
            aria-valuemax={MAX_DENSITY}
            aria-valuenow={density}
            onChange={(event) => onDensityChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-density-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {density}%
          </span>
        </div>
        <div id="appearance-settings-density-presets" className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Spacing presets">
          {DENSITY_OPTIONS.map((option) => {
            const selected = density === option.id;
            return (
              <button
                id={`appearance-settings-density-preset-${option.id}`}
                key={option.id}
                type="button"
                disabled={busy}
                aria-pressed={selected}
                onClick={() => onDensityChange(option.id)}
                className={cn(
                  "inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-xs leading-none disabled:opacity-50",
                  selected
                    ? "border-sky-500 bg-sky-600/20 text-sky-200"
                    : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                )}
              >
                <span id={`appearance-settings-density-preset-${option.id}-label`}>{option.label}</span>
              </button>
            );
          })}
        </div>
        <p id="appearance-settings-density-hint" className="mt-1 text-xs text-zinc-500">
          Lower is tighter. Range {MIN_DENSITY}%–{MAX_DENSITY}% in {DENSITY_STEP}% steps. Does not change the file list or thumbnails.
        </p>
      </SettingsSection>

      <SettingsSection id="appearance-settings-explorer" title="Explorer layout" hint="Text size and spacing for the file list and thumbnail view. Row height sets how tall each file row is.">
        <FontWeightControl id="explorer" value={fontWeights.explorerFontWeight} busy={busy} onChange={(value) => onFontWeightChange("explorerFontWeight", value)} />
        <label
          id="appearance-settings-explorer-zoom-label"
          htmlFor="appearance-settings-explorer-zoom"
          className="mb-1 block text-xs font-medium text-zinc-400"
        >
          Text size
        </label>
        <div id="appearance-settings-explorer-zoom-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-explorer-zoom"
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={ZOOM_STEP}
            value={explorerZoom}
            disabled={busy}
            aria-valuemin={MIN_ZOOM}
            aria-valuemax={MAX_ZOOM}
            aria-valuenow={explorerZoom}
            onChange={(event) => onExplorerZoomChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-explorer-zoom-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {explorerZoom}%
          </span>
        </div>
        <p id="appearance-settings-explorer-zoom-hint" className="mt-1 text-xs text-zinc-500">
          File names in the list and the thumbnail grid. Range {MIN_ZOOM}%–{MAX_ZOOM}% in {ZOOM_STEP}% steps.
        </p>

        <label
          id="appearance-settings-explorer-density-label"
          htmlFor="appearance-settings-explorer-density"
          className="mt-4 mb-1 block text-xs font-medium text-zinc-400"
        >
          Spacing
        </label>
        <div id="appearance-settings-explorer-density-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-explorer-density"
            type="range"
            min={MIN_DENSITY}
            max={MAX_DENSITY}
            step={DENSITY_STEP}
            value={explorerDensity}
            disabled={busy}
            aria-valuemin={MIN_DENSITY}
            aria-valuemax={MAX_DENSITY}
            aria-valuenow={explorerDensity}
            onChange={(event) => onExplorerDensityChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-explorer-density-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {explorerDensity}%
          </span>
        </div>
        <div id="appearance-settings-explorer-density-presets" className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Explorer spacing presets">
          {DENSITY_OPTIONS.map((option) => {
            const selected = explorerDensity === option.id;
            return (
              <button
                id={`appearance-settings-explorer-density-preset-${option.id}`}
                key={option.id}
                type="button"
                disabled={busy}
                aria-pressed={selected}
                onClick={() => onExplorerDensityChange(option.id)}
                className={cn(
                  "inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-xs leading-none disabled:opacity-50",
                  selected
                    ? "border-sky-500 bg-sky-600/20 text-sky-200"
                    : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                )}
              >
                <span id={`appearance-settings-explorer-density-preset-${option.id}-label`}>{option.label}</span>
              </button>
            );
          })}
        </div>
        <p id="appearance-settings-explorer-density-hint" className="mt-1 text-xs text-zinc-500">
          Lower is tighter. Range {MIN_DENSITY}%–{MAX_DENSITY}% in {DENSITY_STEP}% steps.
        </p>

        <label
          id="appearance-settings-explorer-row-height-label"
          htmlFor="appearance-settings-explorer-row-height"
          className="mt-4 mb-1 block text-xs font-medium text-zinc-400"
        >
          Row height
        </label>
        <div id="appearance-settings-explorer-row-height-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-explorer-row-height"
            type="range"
            min={MIN_EXPLORER_ROW_HEIGHT}
            max={MAX_EXPLORER_ROW_HEIGHT}
            step={EXPLORER_ROW_HEIGHT_STEP}
            value={explorerRowHeight}
            disabled={busy}
            aria-valuemin={MIN_EXPLORER_ROW_HEIGHT}
            aria-valuemax={MAX_EXPLORER_ROW_HEIGHT}
            aria-valuenow={explorerRowHeight}
            aria-valuetext={`${explorerRowHeight} pixels`}
            onChange={(event) => onExplorerRowHeightChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-explorer-row-height-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {explorerRowHeight}px
          </span>
        </div>
        <p id="appearance-settings-explorer-row-height-hint" className="mt-1 text-xs text-zinc-500">
          Height of each file row. Range {MIN_EXPLORER_ROW_HEIGHT}–{MAX_EXPLORER_ROW_HEIGHT} px.
        </p>
      </SettingsSection>

      <SettingsSection id="appearance-settings-sidebar" title="Sidebar" hint="Text size and spacing for the navigation sidebar only.">
        <FontWeightControl id="sidebar" value={fontWeights.sidebarFontWeight} busy={busy} onChange={(value) => onFontWeightChange("sidebarFontWeight", value)} />
        <label
          id="appearance-settings-sidebar-zoom-label"
          htmlFor="appearance-settings-sidebar-zoom"
          className="mb-1 block text-xs font-medium text-zinc-400"
        >
          Text size
        </label>
        <div id="appearance-settings-sidebar-zoom-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-sidebar-zoom"
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={ZOOM_STEP}
            value={sidebarZoom}
            disabled={busy}
            aria-valuemin={MIN_ZOOM}
            aria-valuemax={MAX_ZOOM}
            aria-valuenow={sidebarZoom}
            onChange={(event) => onSidebarZoomChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-sidebar-zoom-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {sidebarZoom}%
          </span>
        </div>

        <label
          id="appearance-settings-sidebar-density-label"
          htmlFor="appearance-settings-sidebar-density"
          className="mt-4 mb-1 block text-xs font-medium text-zinc-400"
        >
          Spacing
        </label>
        <div id="appearance-settings-sidebar-density-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-sidebar-density"
            type="range"
            min={MIN_DENSITY}
            max={MAX_DENSITY}
            step={DENSITY_STEP}
            value={sidebarDensity}
            disabled={busy}
            aria-valuemin={MIN_DENSITY}
            aria-valuemax={MAX_DENSITY}
            aria-valuenow={sidebarDensity}
            onChange={(event) => onSidebarDensityChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-sidebar-density-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {sidebarDensity}%
          </span>
        </div>
        <div id="appearance-settings-sidebar-density-presets" className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Sidebar spacing presets">
          {DENSITY_OPTIONS.map((option) => {
            const selected = sidebarDensity === option.id;
            return (
              <button
                id={`appearance-settings-sidebar-density-preset-${option.id}`}
                key={option.id}
                type="button"
                disabled={busy}
                aria-pressed={selected}
                onClick={() => onSidebarDensityChange(option.id)}
                className={cn(
                  "inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-xs leading-none disabled:opacity-50",
                  selected
                    ? "border-sky-500 bg-sky-600/20 text-sky-200"
                    : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                )}
              >
                <span id={`appearance-settings-sidebar-density-preset-${option.id}-label`}>{option.label}</span>
              </button>
            );
          })}
        </div>
        <p id="appearance-settings-sidebar-density-hint" className="mt-1 text-xs text-zinc-500">
          Lower is tighter. Range {MIN_DENSITY}%–{MAX_DENSITY}% in {DENSITY_STEP}% steps.
        </p>

        <label
          id="appearance-settings-sidebar-group-spacing-label"
          htmlFor="appearance-settings-sidebar-group-spacing"
          className="mt-4 mb-1 block text-xs font-medium text-zinc-400"
        >
          Group spacing
        </label>
        <div id="appearance-settings-sidebar-group-spacing-row" className="flex items-center gap-3">
          <input
            id="appearance-settings-sidebar-group-spacing"
            type="range"
            min={MIN_GROUP_SPACING}
            max={MAX_GROUP_SPACING}
            step={GROUP_SPACING_STEP}
            value={sidebarGroupSpacing}
            disabled={busy}
            aria-valuemin={MIN_GROUP_SPACING}
            aria-valuemax={MAX_GROUP_SPACING}
            aria-valuenow={sidebarGroupSpacing}
            onChange={(event) => onSidebarGroupSpacingChange(Number(event.target.value))}
            className="w-full accent-sky-500 disabled:opacity-50"
          />
          <span id="appearance-settings-sidebar-group-spacing-value" className="w-12 shrink-0 text-right text-sm text-zinc-200 tabular-nums">
            {sidebarGroupSpacing}px
          </span>
        </div>
        <p id="appearance-settings-sidebar-group-spacing-hint" className="mt-1 text-xs text-zinc-500">
          Vertical space between Drives and the other groups. Range {MIN_GROUP_SPACING}–{MAX_GROUP_SPACING} px.
        </p>
      </SettingsSection>

      <SettingsSection id="appearance-settings-theme" title="Theme" hint="Color mode and palette apply immediately. Save keeps the choice.">
        <label id="appearance-settings-mode-label" className="mb-1 block text-xs font-medium text-zinc-400">
          Color mode
        </label>
        <div id="appearance-settings-modes" className="flex overflow-hidden rounded-md border border-zinc-700" role="group" aria-labelledby="appearance-settings-mode-label">
          {COLOR_MODE_OPTIONS.map((option) => {
            const selected = colorMode === option.id;
            return (
              <button
                id={`appearance-settings-mode-${option.id}`}
                key={option.id}
                type="button"
                aria-pressed={selected}
                disabled={busy}
                onClick={() => onColorModeChange(option.id)}
                className={cn(
                  "h-8 flex-1 text-sm disabled:opacity-50",
                  selected ? "bg-sky-600 text-white" : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                )}
              >
                <span id={`appearance-settings-mode-${option.id}-label`}>{option.label}</span>
              </button>
            );
          })}
        </div>

        <div id="appearance-settings-theme-block" className="mt-4">
          <label id="appearance-settings-theme-label" className="mb-1 block text-xs font-medium text-zinc-400">
            Theme
          </label>
          <div id="appearance-settings-themes" className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-labelledby="appearance-settings-theme-label">
            {THEMES.map((option) => {
              const selected = theme === option.id;
              const swatch = option.swatch[resolveMode(colorMode)];
              return (
                <button
                  id={`appearance-settings-theme-${option.id}`}
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={busy}
                  onClick={() => onThemeChange(option.id)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left text-sm disabled:opacity-50",
                    selected ? "border-sky-500 bg-zinc-800 text-zinc-100" : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
                  )}
                >
                  <span
                    id={`appearance-settings-theme-${option.id}-swatch`}
                    className="relative h-7 w-10 shrink-0 overflow-hidden rounded border border-zinc-600"
                    style={{ background: swatch.background }}
                    aria-hidden="true"
                  >
                    <span
                      id={`appearance-settings-theme-${option.id}-swatch-surface`}
                      className="absolute right-1 bottom-1 h-2.5 w-4 rounded-sm"
                      style={{ background: swatch.surface }}
                    />
                    <span
                      id={`appearance-settings-theme-${option.id}-swatch-accent`}
                      className="absolute top-1 left-1 size-1.5 rounded-full"
                      style={{ background: swatch.accent }}
                    />
                    <span
                      id={`appearance-settings-theme-${option.id}-swatch-text`}
                      className="absolute top-0.5 right-1 text-[8px] leading-none font-semibold"
                      style={{ color: swatch.text }}
                    >
                      A
                    </span>
                  </span>
                  <span id={`appearance-settings-theme-${option.id}-label`}>{option.label}</span>
                </button>
              );
            })}
          </div>
          <p id="appearance-settings-theme-css-hint" className="mt-2 text-xs leading-5 text-zinc-500">
            {themeStylesheet
              ? `${themeStylesheet} is created when it is missing. The sample rules are commented out.`
              : `Choose a settings folder and ce-file-explorer will add ${THEME_STYLESHEET_NAME} there.`}
          </p>
        </div>
      </SettingsSection>

      <SettingsSection id="appearance-settings-context-menu" title="Right Click Settings" hint="Choose the commands, Open in apps, and scripts on the right-click menu.">
        <Button id="appearance-settings-context-menu-open" type="button" disabled={busy} onClick={() => dispatch({ type: "contextMenuEditor", open: true })}>
          Edit right-click menu
        </Button>
      </SettingsSection>
    </form>
  );
}

export function SettingsSection({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section id={id} className="rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-3">
      <h3 id={`${id}-heading`} className="text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">
        {title}
      </h3>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 mb-3 text-xs leading-5 text-zinc-500">
          {hint}
        </p>
      ) : null}
      {children}
    </section>
  );
}

function FontWeightControl({ id, value, busy, onChange }: { id: string; value: number; busy: boolean; onChange: (value: number) => void }) {
  const inputId = `appearance-settings-${id}-font-weight`;
  return <div className="mb-4">
    <label htmlFor={inputId} className="mb-1 block text-xs font-medium text-zinc-400">Font weight</label>
    <select id={inputId} value={value} disabled={busy} onChange={(event) => onChange(Number(event.target.value))} className="h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 disabled:opacity-50">
      {[100, 200, 300, 400, 500, 600, 700, 800, 900].map((weight) => <option key={weight} value={weight}>{weight} {({400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold"} as Record<number, string>)[weight] ?? ""}</option>)}
    </select>
  </div>;
}
