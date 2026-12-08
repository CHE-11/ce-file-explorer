import { DENSITY_STEP, MAX_DENSITY, MIN_DENSITY } from "./density";
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from "./zoom";

/** Text size and spacing for the app, the folder view, and the sidebar. */
export type LayoutZoomScales = {
  zoom: number;
  density: number;
  explorerDensity: number;
  explorerZoom: number;
  sidebarZoom: number;
  sidebarDensity: number;
};

/** Shared step. Text size and spacing both move in 5% increments. */
export const OVERALL_ZOOM_STEP = Math.max(ZOOM_STEP, DENSITY_STEP);

const SCALE_LIMITS: { key: keyof LayoutZoomScales; min: number; max: number }[] = [
  { key: "zoom", min: MIN_ZOOM, max: MAX_ZOOM },
  { key: "density", min: MIN_DENSITY, max: MAX_DENSITY },
  { key: "explorerDensity", min: MIN_DENSITY, max: MAX_DENSITY },
  { key: "explorerZoom", min: MIN_ZOOM, max: MAX_ZOOM },
  { key: "sidebarZoom", min: MIN_ZOOM, max: MAX_ZOOM },
  { key: "sidebarDensity", min: MIN_DENSITY, max: MAX_DENSITY },
];

/** Sizes before the overall zoom was applied. Subtracting the same offset from each one keeps their gaps. */
export function layoutZoomBaseline(current: LayoutZoomScales, offset: number): LayoutZoomScales {
  return {
    zoom: current.zoom - offset,
    density: current.density - offset,
    explorerDensity: current.explorerDensity - offset,
    explorerZoom: current.explorerZoom - offset,
    sidebarZoom: current.sidebarZoom - offset,
    sidebarDensity: current.sidebarDensity - offset,
  };
}

/** How far the shared offset can move before one layout would pass its own limit. */
export function layoutZoomOffsetBounds(baseline: LayoutZoomScales) {
  let min = Number.NEGATIVE_INFINITY;
  let max = Number.POSITIVE_INFINITY;
  for (const scale of SCALE_LIMITS) {
    const value = baseline[scale.key];
    min = Math.max(min, scale.min - value);
    max = Math.min(max, scale.max - value);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    return { min: 0, max: 0 };
  }
  return { min, max };
}

export function clampLayoutZoomOffset(offset: number, bounds: { min: number; max: number }) {
  const stepped = Math.round(offset / OVERALL_ZOOM_STEP) * OVERALL_ZOOM_STEP;
  return Math.min(bounds.max, Math.max(bounds.min, stepped));
}

export function layoutZoomAtOffset(baseline: LayoutZoomScales, offset: number): LayoutZoomScales {
  return {
    zoom: baseline.zoom + offset,
    density: baseline.density + offset,
    explorerDensity: baseline.explorerDensity + offset,
    explorerZoom: baseline.explorerZoom + offset,
    sidebarZoom: baseline.sidebarZoom + offset,
    sidebarDensity: baseline.sidebarDensity + offset,
  };
}
