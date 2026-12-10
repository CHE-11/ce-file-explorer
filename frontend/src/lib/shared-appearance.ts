import type { AppSettings } from "../../../types/app";
import { publishAppearance } from "./appearance";
import { publishDensity, publishExplorerDensity, publishExplorerRowHeight, publishGroupSpacing, publishSidebarDensity } from "./density";
import { publishFontFamily } from "./font-family";
import { publishFontWeights } from "./font-weight";
import { publishExplorerZoom, publishSidebarZoom, publishZoom } from "./zoom";

/** Applies the appearance stored in a shared settings folder. */
export function applySharedAppearance(settings: AppSettings) {
  if (!settings.shared) {
    return;
  }
  publishAppearance(settings.theme, settings.colorMode);
  publishZoom(settings.fontZoom);
  publishDensity(settings.density);
  publishExplorerDensity(settings.explorerDensity);
  publishExplorerZoom(settings.explorerZoom);
  publishExplorerRowHeight(settings.explorerRowHeight);
  publishFontFamily(settings.fontFamily);
  publishFontWeights(settings);
  publishSidebarZoom(settings.sidebarZoom);
  publishSidebarDensity(settings.sidebarDensity);
  publishGroupSpacing(settings.sidebarGroupSpacing);
}
