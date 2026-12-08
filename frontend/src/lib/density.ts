import { useEffect, useState } from "react";

export const DENSITY_KEY = "ce-file-explorer.density";
export const DENSITY_EVENT = "ce-file-explorer-density";
export const EXPLORER_DENSITY_KEY = "ce-file-explorer.explorer-density";
export const EXPLORER_DENSITY_EVENT = "ce-file-explorer-explorer-density";
export const SIDEBAR_DENSITY_KEY = "ce-file-explorer.sidebar-density";
export const SIDEBAR_DENSITY_EVENT = "ce-file-explorer-sidebar-density";

export const GROUP_SPACING_KEY = "ce-file-explorer.sidebar-group-spacing";
export const GROUP_SPACING_EVENT = "ce-file-explorer-sidebar-group-spacing";
export const MIN_GROUP_SPACING = 0;
export const MAX_GROUP_SPACING = 32;
export const GROUP_SPACING_STEP = 1;
export const DEFAULT_GROUP_SPACING = 8;

export const EXPLORER_ROW_HEIGHT_KEY = "ce-file-explorer.explorer-row-height";
export const EXPLORER_ROW_HEIGHT_EVENT = "ce-file-explorer-explorer-row-height";
export const MIN_EXPLORER_ROW_HEIGHT = 16;
export const MAX_EXPLORER_ROW_HEIGHT = 72;
export const EXPLORER_ROW_HEIGHT_STEP = 1;
export const DEFAULT_EXPLORER_ROW_HEIGHT = 24;

export const MIN_DENSITY = 50;
export const MAX_DENSITY = 150;
export const DENSITY_STEP = 5;
export const DEFAULT_DENSITY = 100;

const LEGACY_DENSITY: Record<string, number> = {
  cozy: 125,
  default: DEFAULT_DENSITY,
  compact: 75,
};

/** Quick picks for the toolbar styles menu. */
export const DENSITY_OPTIONS: { id: number; label: string }[] = [
  { id: 125, label: "Cozy" },
  { id: DEFAULT_DENSITY, label: "Default" },
  { id: 75, label: "Compact" },
];

export function clampDensity(value: number) {
  const stepped = Math.round(value / DENSITY_STEP) * DENSITY_STEP;
  return Math.min(MAX_DENSITY, Math.max(MIN_DENSITY, stepped));
}

export function normalizeDensity(value: string | number | null | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return clampDensity(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (trimmed in LEGACY_DENSITY) {
      return LEGACY_DENSITY[trimmed];
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      return clampDensity(parsed);
    }
  }
  return DEFAULT_DENSITY;
}

function readStored() {
  try {
    return localStorage.getItem(DENSITY_KEY);
  } catch {
    return null;
  }
}

export function readDensity() {
  return normalizeDensity(readStored());
}

export function applyDensity(density: number) {
  const next = clampDensity(density);
  const root = document.documentElement;
  root.dataset.density = String(next);
  root.style.setProperty("--density", String(next / 100));
}

function rememberDensity(density: number) {
  try {
    localStorage.setItem(DENSITY_KEY, String(density));
  } catch {
    // Ignore quota and private-mode failures; the density still applies for this session.
  }
  window.dispatchEvent(new CustomEvent(DENSITY_EVENT, { detail: density }));
}

export function publishDensity(value: string | number) {
  const next = normalizeDensity(value);
  applyDensity(next);
  rememberDensity(next);
  return next;
}

function readExplorerStored() {
  try {
    return localStorage.getItem(EXPLORER_DENSITY_KEY);
  } catch {
    return null;
  }
}

export function readExplorerDensity() {
  const stored = readExplorerStored();
  if (stored === null || stored.trim() === "") {
    return readDensity();
  }
  return normalizeDensity(stored);
}

export function applyExplorerDensity(density: number) {
  const next = clampDensity(density);
  const root = document.documentElement;
  root.dataset.explorerDensity = String(next);
  root.style.setProperty("--explorer-density", String(next / 100));
}

function rememberExplorerDensity(density: number) {
  try {
    localStorage.setItem(EXPLORER_DENSITY_KEY, String(density));
  } catch {
    // Ignore quota and private-mode failures; the density still applies for this session.
  }
  window.dispatchEvent(new CustomEvent(EXPLORER_DENSITY_EVENT, { detail: density }));
}

export function publishExplorerDensity(value: string | number) {
  const next = normalizeDensity(value);
  applyExplorerDensity(next);
  rememberExplorerDensity(next);
  return next;
}

function readSidebarStored() {
  try {
    return localStorage.getItem(SIDEBAR_DENSITY_KEY);
  } catch {
    return null;
  }
}

export function readSidebarDensity() {
  return normalizeDensity(readSidebarStored());
}

export function applySidebarDensity(density: number) {
  const next = clampDensity(density);
  const root = document.documentElement;
  root.dataset.sidebarDensity = String(next);
  root.style.setProperty("--sidebar-density", String(next / 100));
}

function rememberSidebarDensity(density: number) {
  try {
    localStorage.setItem(SIDEBAR_DENSITY_KEY, String(density));
  } catch {
    // Ignore quota and private-mode failures; the density still applies for this session.
  }
  window.dispatchEvent(new CustomEvent(SIDEBAR_DENSITY_EVENT, { detail: density }));
}

export function publishSidebarDensity(value: string | number) {
  const next = normalizeDensity(value);
  applySidebarDensity(next);
  rememberSidebarDensity(next);
  return next;
}

export function clampGroupSpacing(value: number) {
  if (!Number.isFinite(value)) {
    return DEFAULT_GROUP_SPACING;
  }
  const stepped = Math.round(value / GROUP_SPACING_STEP) * GROUP_SPACING_STEP;
  return Math.min(MAX_GROUP_SPACING, Math.max(MIN_GROUP_SPACING, stepped));
}

export function normalizeGroupSpacing(value: string | number | null | undefined) {
  if (typeof value === "number") {
    return clampGroupSpacing(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    return clampGroupSpacing(Number(value));
  }
  return DEFAULT_GROUP_SPACING;
}

function readGroupSpacingStored() {
  try {
    return localStorage.getItem(GROUP_SPACING_KEY);
  } catch {
    return null;
  }
}

export function readGroupSpacing() {
  return normalizeGroupSpacing(readGroupSpacingStored());
}

export function applyGroupSpacing(spacing: number) {
  const next = clampGroupSpacing(spacing);
  document.documentElement.style.setProperty("--sidebar-group-gap", `${next}px`);
}

function rememberGroupSpacing(spacing: number) {
  try {
    localStorage.setItem(GROUP_SPACING_KEY, String(spacing));
  } catch {
    // Ignore quota and private-mode failures; the spacing still applies for this session.
  }
  window.dispatchEvent(new CustomEvent(GROUP_SPACING_EVENT, { detail: spacing }));
}

export function publishGroupSpacing(value: string | number) {
  const next = normalizeGroupSpacing(value);
  applyGroupSpacing(next);
  rememberGroupSpacing(next);
  return next;
}

export function clampExplorerRowHeight(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return DEFAULT_EXPLORER_ROW_HEIGHT;
  }
  const stepped = Math.round(value / EXPLORER_ROW_HEIGHT_STEP) * EXPLORER_ROW_HEIGHT_STEP;
  return Math.min(MAX_EXPLORER_ROW_HEIGHT, Math.max(MIN_EXPLORER_ROW_HEIGHT, stepped));
}

export function normalizeExplorerRowHeight(value: string | number | null | undefined) {
  if (typeof value === "number") {
    return clampExplorerRowHeight(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    return clampExplorerRowHeight(Number(value));
  }
  return DEFAULT_EXPLORER_ROW_HEIGHT;
}

function readExplorerRowHeightStored() {
  try {
    return localStorage.getItem(EXPLORER_ROW_HEIGHT_KEY);
  } catch {
    return null;
  }
}

export function readExplorerRowHeight() {
  return normalizeExplorerRowHeight(readExplorerRowHeightStored());
}

export function applyExplorerRowHeight(height: number) {
  const next = clampExplorerRowHeight(height);
  document.documentElement.style.setProperty("--explorer-row-height", `${next}px`);
}

function rememberExplorerRowHeight(height: number) {
  try {
    localStorage.setItem(EXPLORER_ROW_HEIGHT_KEY, String(height));
  } catch {
    // Ignore quota and private-mode failures; the height still applies for this session.
  }
  window.dispatchEvent(new CustomEvent(EXPLORER_ROW_HEIGHT_EVENT, { detail: height }));
}

export function publishExplorerRowHeight(value: string | number) {
  const next = normalizeExplorerRowHeight(value);
  applyExplorerRowHeight(next);
  rememberExplorerRowHeight(next);
  return next;
}

/** The saved row height, updated while the appearance slider is moving. */
export function useExplorerRowHeight() {
  const [height, setHeight] = useState(readExplorerRowHeight);
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      setHeight(typeof detail === "number" ? normalizeExplorerRowHeight(detail) : readExplorerRowHeight());
    };
    window.addEventListener(EXPLORER_ROW_HEIGHT_EVENT, onChange);
    return () => window.removeEventListener(EXPLORER_ROW_HEIGHT_EVENT, onChange);
  }, []);
  return height;
}
