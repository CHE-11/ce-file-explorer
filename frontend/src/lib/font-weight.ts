export type FontWeights = { fontWeight: number; explorerFontWeight: number; sidebarFontWeight: number };
export const DEFAULT_FONT_WEIGHTS: FontWeights = { fontWeight: 400, explorerFontWeight: 400, sidebarFontWeight: 400 };
export function normalizeFontWeight(value: number) {
  return Number.isFinite(value) ? Math.min(900, Math.max(100, Math.round(value / 100) * 100)) : 400;
}
export function readFontWeights(): FontWeights {
  try {
    const raw = localStorage.getItem("ce-file-explorer.font-weights");
    const saved = raw ? JSON.parse(raw) : {};
    return { fontWeight: normalizeFontWeight(saved.fontWeight), explorerFontWeight: normalizeFontWeight(saved.explorerFontWeight), sidebarFontWeight: normalizeFontWeight(saved.sidebarFontWeight) };
  } catch { return { ...DEFAULT_FONT_WEIGHTS }; }
}
export function applyFontWeights(weights: FontWeights) {
  const root = document.documentElement;
  root.style.setProperty("--app-font-weight", String(normalizeFontWeight(weights.fontWeight)));
  root.style.setProperty("--explorer-font-weight", String(normalizeFontWeight(weights.explorerFontWeight)));
  root.style.setProperty("--sidebar-font-weight", String(normalizeFontWeight(weights.sidebarFontWeight)));
}
export function publishFontWeights(weights: FontWeights) {
  const next = { fontWeight: normalizeFontWeight(weights.fontWeight), explorerFontWeight: normalizeFontWeight(weights.explorerFontWeight), sidebarFontWeight: normalizeFontWeight(weights.sidebarFontWeight) };
  applyFontWeights(next);
  try { localStorage.setItem("ce-file-explorer.font-weights", JSON.stringify(next)); } catch { /* Session preview still applies. */ }
  return next;
}
