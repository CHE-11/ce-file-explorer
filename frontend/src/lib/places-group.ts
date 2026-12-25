import type { ExplorerSettings, FavoriteGroup } from "../../../types/app";
import { normalizeCodeRunners } from "./code-runner";
import { normalizeContextMenus } from "./context-menu";
import { normalizeFavoriteIcons } from "./sidebar-icons";

const PLACES_GROUP_ID = "places";

/**
 * Drops the built-in Places group. Folders saved in it move into the first
 * remaining group, or into one group named Aliases when that was the only group.
 * A list that never had Places is returned unchanged.
 */
export function withoutPlacesGroup(groups: FavoriteGroup[]): FavoriteGroup[] {
  const placesIndex = groups.findIndex((group) => group.id === PLACES_GROUP_ID);
  if (placesIndex < 0) {
    return groups;
  }
  const places = groups[placesIndex];
  const rest = groups.filter((group) => group.id !== PLACES_GROUP_ID);
  if (places.items.length === 0) {
    return rest;
  }
  if (rest.length === 0) {
    const name = places.name.trim();
    return [{ ...places, id: "aliases", name: name && name !== "Places" ? name : "Aliases" }];
  }
  const [first, ...tail] = rest;
  return [{ ...first, items: [...places.items, ...first.items] }, ...tail];
}

/** The requested group, or the first group when none was chosen. */
export function groupIndex(groups: FavoriteGroup[], groupId?: string | null) {
  if (groupId) {
    const chosen = groups.findIndex((group) => group.id === groupId);
    if (chosen >= 0) {
      return chosen;
    }
  }
  return 0;
}

export function normalizeExplorerSettings(settings: ExplorerSettings): ExplorerSettings {
  const favoriteGroups = normalizeFavoriteIcons(withoutPlacesGroup(settings.favoriteGroups ?? []));
  const contextMenus = normalizeContextMenus(settings.contextMenus, settings.contextMenu);
  const closeTabOnDoubleClick = settings.closeTabOnDoubleClick ?? true;
  const inAppTransfers = settings.inAppTransfers ?? true;
  const renamePresets = Array.isArray(settings.renamePresets) ? settings.renamePresets : [];
  const codeRunners = normalizeCodeRunners(settings.codeRunners);
  if (
    favoriteGroups === settings.favoriteGroups &&
    contextMenus === settings.contextMenus &&
    settings.contextMenu === undefined &&
    closeTabOnDoubleClick === settings.closeTabOnDoubleClick &&
    inAppTransfers === settings.inAppTransfers &&
    Array.isArray(settings.renamePresets) &&
    Array.isArray(settings.codeRunners)
  ) {
    return settings;
  }
  const next: ExplorerSettings = { ...settings, favoriteGroups, contextMenus, closeTabOnDoubleClick, inAppTransfers, renamePresets, codeRunners };
  delete next.contextMenu;
  return next;
}
