import { useMemo, useRef, type Dispatch } from "react";
import type { ExplorerSettings, FavoriteGroup } from "../../../types/app";
import { groupIndex, withoutPlacesGroup } from "./places-group";
import type { FsEntry, TabLocation } from "../../../types/explorer";
import { activeTab, newId, useExplorer, type ExplorerAction, type ExplorerState } from "./explorer-store";
import {
  clearClipboard,
  clipboardFiles,
  clipboardSaveImage,
  expandPath,
  copyPaths,
  copyAs,
  createFile,
  templatesDir,
  createFolder,
  createShortcut,
  deletePaths,
  movePaths,
  renamePath,
  setClipboardFiles,
  writeNewFile,
} from "./fs-client";
import { messageOf } from "./message";
import { pastedUrl, screenshotName, textFileName } from "./paste-text";
import { freeName, isRecycleBinPath, isThisPcPath, nameOf, parentPath, pathKey, placeLabel, samePath } from "./paths";
import { sidebarIcon, withoutSidebarIcon } from "./sidebar-icons";
import { shellContextMenu, shellOpen, shellOpenTerminal, shellOpenWith, shellProperties, shellReveal } from "./shell-client";
import { plural } from "./format";

export type ExplorerActions = ReturnType<typeof createActions>;

export function useExplorerActions() {
  const { state, dispatch } = useExplorer();
  const ref = useRef(state);
  ref.current = state;
  return useMemo(() => createActions(() => ref.current, dispatch), [dispatch]);
}

/** `%ThisPC%` and `%RecycleBin%` open those places. Anything else is a folder path. */
function placeLocation(path: string): TabLocation | null {
  if (isThisPcPath(path)) {
    return { kind: "this-pc", path: "" };
  }
  if (isRecycleBinPath(path)) {
    return { kind: "recycle-bin", path: "" };
  }
  return null;
}

function createActions(read: () => ExplorerState, dispatch: Dispatch<ExplorerAction>) {
  const notify = (text: string, tone: "info" | "error" = "info") => dispatch({ type: "notice", text, tone });
  const fail = (error: unknown) => notify(messageOf(error), "error");

  const paneAt = (index?: number) => {
    const state = read();
    const paneIndex = index ?? state.session.activePane;
    const pane = state.session.panes[paneIndex] ?? state.session.panes[0];
    const tab = activeTab(pane);
    return { paneIndex, pane, tab, data: state.tabs[tab.id] };
  };

  /** The folder a pane shows, or null for This PC, searches and the Recycle Bin. */
  const folderOf = (index?: number) => {
    const { tab } = paneAt(index);
    return tab.kind === "folder" ? tab.path : null;
  };

  const selection = (index?: number) => paneAt(index).data?.selected ?? [];

  const navigate = (pane: number, location: TabLocation, select?: string | null) => dispatch({ type: "navigate", pane, location, select });

  /** A typed name that is not a path opens the one alias with that name. */
  const folderTarget = (path: string) => {
    const trimmed = path.trim();
    if (!trimmed || /^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\") || trimmed.startsWith("//")) {
      return trimmed;
    }
    const key = trimmed.toLowerCase();
    const matches = read()
      .settings.favoriteGroups.flatMap((group) => group.items)
      .filter((item) => item.label.toLowerCase() === key);
    return matches.length === 1 ? matches[0].path : trimmed;
  };

  const locationFor = async (path: string): Promise<TabLocation> => {
    const trimmed = path.trim();
    const direct = placeLocation(trimmed);
    if (direct) {
      return direct;
    }
    const target = folderTarget(trimmed);
    const aliased = placeLocation(target);
    if (aliased) {
      return aliased;
    }
    if (!target.includes("%")) {
      return { kind: "folder", path: target };
    }
    try {
      const expanded = await expandPath(target);
      return placeLocation(expanded) ?? { kind: "folder", path: expanded };
    } catch (error) {
      fail(error);
      return { kind: "folder", path: target };
    }
  };

  const openFolder = (pane: number, path: string, select?: string | null) => {
    void locationFor(path).then((location) => navigate(pane, location, select));
  };

  const refreshFolders = (folders: (string | null)[]) => {
    const list = folders.filter((folder): folder is string => !!folder);
    if (list.length > 0) {
      dispatch({ type: "refresh", folders: list });
    }
  };

  const parentsOf = (paths: string[]) => paths.map((path) => parentPath(path));

  const saveSettings = (update: (settings: ExplorerSettings) => ExplorerSettings) => {
    dispatch({ type: "settings", settings: update(read().settings) });
  };

  const updateGroups = (update: (groups: FavoriteGroup[]) => FavoriteGroup[]) =>
    saveSettings((settings) => ({ ...settings, favoriteGroups: withoutPlacesGroup(update(settings.favoriteGroups)) }));

  const actions = {
    notify,
    fail,
    paneAt,
    folderOf,
    selection,
    navigate,
    openFolder,

    activatePane(pane: number) {
      dispatch({ type: "activatePane", pane });
    },

    async openEntry(pane: number, entry: Pick<FsEntry, "path" | "isDir">) {
      if (entry.isDir) {
        openFolder(pane, entry.path);
        return;
      }
      try {
        await shellOpen(entry.path);
      } catch (error) {
        fail(error);
      }
    },

    async openPaths(pane: number, entries: Pick<FsEntry, "path" | "isDir">[]) {
      const folders = entries.filter((entry) => entry.isDir);
      const files = entries.filter((entry) => !entry.isDir);
      if (folders.length === 1 && files.length === 0) {
        openFolder(pane, folders[0].path);
        return;
      }
      for (const folder of folders) {
        dispatch({ type: "openTab", pane, location: { kind: "folder", path: folder.path }, activate: false });
      }
      for (const file of files.slice(0, 20)) {
        try {
          await shellOpen(file.path);
        } catch (error) {
          fail(error);
        }
      }
    },

    openInNewTab(pane: number, path: string, activate = true) {
      void locationFor(path).then((location) => dispatch({ type: "openTab", pane, location, activate }));
    },

    otherPane(pane: number) {
      const count = read().session.panes.length;
      if (count < 2) {
        dispatch({ type: "setPaneCount", count: 2 });
        return 1;
      }
      return (pane + 1) % count;
    },

    openInOtherPane(pane: number, path: string) {
      const target = actions.otherPane(pane);
      openFolder(target, path);
    },

    goUp(pane: number) {
      const { tab } = paneAt(pane);
      if (tab.kind !== "folder") {
        return;
      }
      const parent = parentPath(tab.path);
      if (parent) {
        openFolder(pane, parent, tab.path);
      } else {
        navigate(pane, { kind: "this-pc", path: "" });
      }
    },

    back(pane: number) {
      dispatch({ type: "history", pane, delta: -1 });
    },

    forward(pane: number) {
      dispatch({ type: "history", pane, delta: 1 });
    },

    refresh(pane: number) {
      const folder = folderOf(pane);
      if (folder) {
        refreshFolders([folder]);
      }
    },

    async copyToClipboard(paths: string[], cut: boolean) {
      if (paths.length === 0) {
        return;
      }
      try {
        await setClipboardFiles(paths, cut);
        dispatch({ type: "cut", paths: cut ? paths : [] });
        notify(`${cut ? "Cut" : "Copied"} ${plural(paths.length, "item")}`);
      } catch (error) {
        fail(error);
      }
    },

    async paste(pane: number, into?: string | null) {
      const destination = into ?? folderOf(pane);
      if (!destination) {
        notify("Open a folder to paste into.", "error");
        return;
      }
      try {
        const files = await clipboardFiles();
        if (files.paths.length === 0) {
          const image = await clipboardSaveImage(destination, screenshotName());
          if (image) {
            actions.selectCreated(pane, destination, [image]);
            refreshFolders([destination]);
            notify(`Saved ${nameOf(image)}`);
            return;
          }
          const text = await navigator.clipboard.readText().catch(() => "");
          if (!text.trim()) {
            notify("The clipboard has nothing to paste.");
            return;
          }
          const url = pastedUrl(text);
          if (url) {
            dispatch({ type: "pasteUrl", request: { pane, folder: destination, url } });
            return;
          }
          const preview = text.replace(/\s+/g, " ").trim();
          const shown = preview.length > 180 ? `${preview.slice(0, 180)}…` : preview;
          dispatch({
            type: "confirm",
            request: {
              title: "Paste text",
              message: "Add this text as a .txt file?",
              detail: [shown],
              confirmLabel: "Add",
              destructive: false,
              onConfirm: () => {
                void (async () => {
                  try {
                    const created = await writeNewFile(destination, textFileName(text), text);
                    actions.selectCreated(pane, destination, [created]);
                    refreshFolders([destination]);
                    notify(`Saved ${nameOf(created)}`);
                  } catch (error) {
                    fail(error);
                  }
                })();
              },
            },
          });
          return;
        }
        const result = files.cut ? await movePaths(files.paths, destination) : await copyPaths(files.paths, destination);
        if (files.cut) {
          await clearClipboard().catch(() => undefined);
          dispatch({ type: "cut", paths: [] });
        }
        actions.selectCreated(pane, destination, result.created);
        refreshFolders([destination, ...(files.cut ? parentsOf(files.paths) : [])]);
        if (result.aborted) {
          notify("Some items were not pasted.");
        }
      } catch (error) {
        fail(error);
      }
    },

    selectCreated(pane: number, folder: string, created: string[]) {
      const { tab } = paneAt(pane);
      if (created.length === 0 || tab.kind !== "folder" || !samePath(tab.path, folder)) {
        return;
      }
      dispatch({ type: "select", tabId: tab.id, selected: created, focused: created[0], anchor: created[0] });
    },

    async transfer(paths: string[], destination: string, copy: boolean, pane?: number) {
      if (paths.length === 0) {
        return;
      }
      try {
        const result = copy ? await copyPaths(paths, destination) : await movePaths(paths, destination);
        refreshFolders([destination, ...(copy ? [] : parentsOf(paths))]);
        if (pane !== undefined) {
          actions.selectCreated(pane, destination, result.created);
        }
        if (result.aborted) {
          notify(copy ? "Some items were not copied." : "Some items were not moved.");
        }
      } catch (error) {
        fail(error);
      }
    },

    copyToOtherPane(pane: number, move: boolean, paths = selection(pane)) {
      const target = actions.otherPane(pane);
      const destination = folderOf(target);
      if (paths.length === 0) {
        return;
      }
      if (!destination || samePath(destination, folderOf(pane) ?? "")) {
        notify("Open a different folder in the other pane first.", "error");
        return;
      }
      void actions.transfer(paths, destination, !move, target);
    },

    remove(paths: string[], permanent: boolean) {
      if (paths.length === 0) {
        return;
      }
      const run = async () => {
        try {
          const result = await deletePaths(paths, permanent);
          refreshFolders(parentsOf(paths));
          if (result.failedCount > 0) {
            const first = result.failed[0];
            notify(
              `${plural(result.failedCount, "item")} could not be deleted${first ? `: ${nameOf(first.path)}: ${first.reason}` : ""}`,
              "error",
            );
          } else {
            notify(`${result.recycled ? "Moved to the Recycle Bin" : "Deleted"}: ${plural(result.removed, "item")}`);
          }
        } catch (error) {
          fail(error);
        }
      };
      if (!permanent && !read().settings.confirmDelete) {
        void run();
        return;
      }
      const label = paths.length === 1 ? `"${nameOf(paths[0])}"` : plural(paths.length, "item");
      dispatch({
        type: "confirm",
        request: {
          title: permanent ? "Delete permanently" : "Move to Recycle Bin",
          message: permanent ? `Permanently delete ${label}? This cannot be undone.` : `Move ${label} to the Recycle Bin?`,
          detail: paths.slice(0, 8),
          confirmLabel: permanent ? "Delete" : "Recycle",
          destructive: true,
          onConfirm: () => void run(),
        },
      });
    },

    startRename(pane: number) {
      const { tab, data } = paneAt(pane);
      const target = data?.focused && data.selected.includes(data.focused) ? data.focused : data?.selected[0];
      if (!target || tab.kind !== "folder") {
        return;
      }
      if ((data?.selected.length ?? 0) > 1) {
        dispatch({ type: "batchRename", paths: data?.selected ?? [] });
        return;
      }
      dispatch({ type: "rename", tabId: tab.id, path: target });
    },

    cancelRename(tabId: string) {
      dispatch({ type: "rename", tabId, path: null });
    },

    async commitRename(tabId: string, path: string, name: string) {
      const trimmed = name.trim();
      dispatch({ type: "rename", tabId, path: null });
      if (!trimmed || trimmed === nameOf(path)) {
        return;
      }
      try {
        const renamed = await renamePath(path, trimmed);
        dispatch({ type: "expectSelect", tabId, path: renamed });
      } catch (error) {
        fail(error);
      }
    },

    async createNew(pane: number, kind: "folder" | "file" | "note") {
      const { tab, data } = paneAt(pane);
      if (tab.kind !== "folder") {
        notify("Open a folder to create an item.", "error");
        return;
      }
      const taken = data?.listing?.entries.map((entry) => entry.name) ?? [];
      const base = kind === "folder" ? "New folder" : kind === "note" ? "New note.txt" : "New Text Document.txt";
      const name = freeName(base, taken);
      try {
        const created = kind === "folder" ? await createFolder(tab.path, name) : await createFile(tab.path, name);
        dispatch({ type: "expectSelect", tabId: tab.id, path: created, rename: true });
        refreshFolders([tab.path]);
      } catch (error) {
        fail(error);
      }
    },

    /** Creates a folder or empty file with the name typed in the New dialog. */
    async createFromNamed(pane: number, kind: "folder" | "file", name: string) {
      const { tab } = paneAt(pane);
      if (tab.kind !== "folder") {
        notify("Open a folder to create an item.", "error");
        return;
      }
      try {
        const created = kind === "folder" ? await createFolder(tab.path, name) : await createFile(tab.path, name);
        dispatch({ type: "expectSelect", tabId: tab.id, path: created, rename: false });
        refreshFolders([tab.path]);
      } catch (error) {
        fail(error);
      }
    },

    async openTemplates(pane: number) {
      try {
        const dir = await templatesDir();
        dispatch({ type: "templatesDir", path: dir });
        openFolder(pane, dir);
      } catch (error) {
        fail(error);
      }
    },

    openNewItem(pane: number) {
      const { tab } = paneAt(pane);
      if (tab.kind !== "folder") {
        notify("Open a folder to create an item.", "error");
        return;
      }
      dispatch({ type: "newItem", pane });
    },

    openShortcut(pane: number) {
      const { tab } = paneAt(pane);
      if (tab.kind !== "folder") {
        notify("Open a folder to create a shortcut.", "error");
        return;
      }
      dispatch({ type: "shortcut", pane });
    },

    /** Copies a template file into the pane's folder. `rename` selects it for a new name. */
    async createFromTemplate(pane: number, source: string, name: string, rename: boolean) {
      const { tab } = paneAt(pane);
      if (tab.kind !== "folder") {
        notify("Open a folder to create an item.", "error");
        return;
      }
      try {
        const created = await copyAs(source, tab.path, name);
        dispatch({ type: "expectSelect", tabId: tab.id, path: created, rename });
        refreshFolders([tab.path]);
      } catch (error) {
        fail(error);
      }
    },

    async createLink(pane: number, target: string, name: string) {
      const { tab } = paneAt(pane);
      if (tab.kind !== "folder") {
        notify("Open a folder to create a shortcut.", "error");
        return;
      }
      try {
        const created = await createShortcut(tab.path, name, target);
        dispatch({ type: "shortcut", pane: null });
        dispatch({ type: "expectSelect", tabId: tab.id, path: created, rename: false });
        refreshFolders([tab.path]);
      } catch (error) {
        fail(error);
      }
    },

    async copyText(text: string, what: string) {
      try {
        await navigator.clipboard.writeText(text);
        notify(`Copied ${what}`);
      } catch (error) {
        fail(error);
      }
    },

    async properties(paths: string[]) {
      try {
        await shellProperties(paths);
      } catch (error) {
        fail(error);
      }
    },

    async openWith(path: string) {
      try {
        await shellOpenWith(path);
      } catch (error) {
        fail(error);
      }
    },

    async terminal(folder: string) {
      try {
        await shellOpenTerminal(folder);
      } catch (error) {
        fail(error);
      }
    },

    async reveal(path: string) {
      try {
        await shellReveal(path);
      } catch (error) {
        fail(error);
      }
    },

    /** The full Windows menu. Rename comes back to the app so it can edit in place. */
    async nativeMenu(pane: number, folder: string, paths: string[]) {
      try {
        const result = await shellContextMenu(folder, paths);
        if (result.verb === "rename" && !result.invoked) {
          actions.startRename(pane);
          return;
        }
        if (result.invoked) {
          window.setTimeout(() => refreshFolders([folder]), 300);
        }
      } catch (error) {
        fail(error);
      }
    },

    bleach(paths: string[]) {
      if (paths.length > 0) {
        dispatch({ type: "bleach", paths });
      }
    },

    batchRename(paths: string[]) {
      if (paths.length > 0) {
        dispatch({ type: "batchRename", paths });
      }
    },

    openSearch(pane: number, scope: string | null) {
      dispatch({ type: "openTab", pane, location: { kind: "search", path: scope ?? "" } });
    },

    toggleSetting(key: "showHidden" | "showSystem" | "showExtensions" | "folderSizes" | "foldersOnTop" | "previewVisible" | "confirmDelete") {
      saveSettings((settings) => ({ ...settings, [key]: !settings[key] }));
    },

    setPaneCount(count: number) {
      dispatch({ type: "setPaneCount", count });
    },

    addFavorites(paths: string[], groupId?: string, at?: number) {
      updateGroups((groups) => {
        const next = groups.slice();
        let index = groupIndex(next, groupId);
        if (!next[index]) {
          next.push({ id: newId(), name: "Aliases", collapsed: false, items: [] });
          index = next.length - 1;
        }
        const group = next[index];
        const keys = new Set(paths.map((path) => pathKey(path)));
        const previous = new Map(group.items.map((item) => [pathKey(item.path), item.icon]));
        const kept = group.items.filter((item) => !keys.has(pathKey(item.path)));
        const removedBefore = group.items.slice(0, at ?? group.items.length).filter((item) => keys.has(pathKey(item.path))).length;
        const added = paths.map((path) => {
          const icon = previous.get(pathKey(path));
          return { id: newId(), label: placeLabel(path) || path, path, ...(icon ? { icon } : {}) };
        });
        const insertAt = at === undefined ? kept.length : Math.max(0, Math.min(at - removedBefore, kept.length));
        kept.splice(insertAt, 0, ...added);
        next[index] = { ...group, collapsed: false, items: kept };
        return next;
      });
    },

    removeFavorite(groupId: string, itemId: string) {
      updateGroups((groups) =>
        groups.map((group) => (group.id === groupId ? { ...group, items: group.items.filter((item) => item.id !== itemId) } : group)),
      );
    },

    setFavoriteIcon(groupId: string, itemId: string, icon: string) {
      const chosen = sidebarIcon(icon)?.id;
      updateGroups((groups) =>
        groups.map((group) =>
          group.id === groupId
            ? {
                ...group,
                items: group.items.map((item) => {
                  if (item.id !== itemId) {
                    return item;
                  }
                  if (!chosen) {
                    return withoutSidebarIcon(item);
                  }
                  return { ...item, icon: chosen };
                }),
              }
            : group,
        ),
      );
    },

    renameFavorite(groupId: string, itemId: string, label: string) {
      updateGroups((groups) =>
        groups.map((group) =>
          group.id === groupId
            ? { ...group, items: group.items.map((item) => (item.id === itemId ? { ...item, label: label.trim() || placeLabel(item.path) } : item)) }
            : group,
        ),
      );
    },

    moveFavorite(groupId: string, itemId: string, toGroupId: string, toIndex: number) {
      updateGroups((groups) => {
        const source = groups.find((group) => group.id === groupId);
        const item = source?.items.find((each) => each.id === itemId);
        if (!item) {
          return groups;
        }
        return groups.map((group) => {
          let items = group.items.filter((each) => each.id !== itemId);
          if (group.id === toGroupId) {
            items = items.slice();
            items.splice(Math.max(0, Math.min(toIndex, items.length)), 0, item);
            return { ...group, collapsed: false, items };
          }
          return { ...group, items };
        });
      });
    },

    addGroup(name: string) {
      updateGroups((groups) => [...groups, { id: newId(), name: name.trim() || "New group", collapsed: false, items: [] }]);
    },

    renameGroup(groupId: string, name: string) {
      updateGroups((groups) => groups.map((group) => (group.id === groupId ? { ...group, name: name.trim() || group.name } : group)));
    },

    removeGroup(groupId: string) {
      updateGroups((groups) => groups.filter((group) => group.id !== groupId));
    },

    moveGroup(groupId: string, toIndex: number) {
      updateGroups((groups) => {
        const from = groups.findIndex((group) => group.id === groupId);
        if (from < 0) {
          return groups;
        }
        const next = groups.slice();
        const [group] = next.splice(from, 1);
        next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, group);
        return next;
      });
    },

    toggleGroup(groupId: string) {
      updateGroups((groups) => groups.map((group) => (group.id === groupId ? { ...group, collapsed: !group.collapsed } : group)));
    },

    toggleDrives() {
      saveSettings((settings) => ({ ...settings, drivesCollapsed: !settings.drivesCollapsed }));
    },

    startAlias(path: string, groupId?: string | null) {
      dispatch({ type: "alias", request: { path, groupId: groupId ?? null } });
    },

    /** Adds the folder to a group under `label`. The same folder in that group keeps one row and takes the new name. */
    commitAlias(path: string, label: string, groupId: string | null) {
      const folder = path.trim();
      if (!folder) {
        return;
      }
      const alias = label.trim() || placeLabel(folder) || folder;
      updateGroups((groups) => {
        const next = groups.slice();
        let index = groupIndex(next, groupId);
        if (!next[index]) {
          next.push({ id: newId(), name: "Aliases", collapsed: false, items: [] });
          index = next.length - 1;
        }
        const group = next[index];
        const existing = group.items.findIndex((item) => pathKey(item.path) === pathKey(folder));
        const items = group.items.slice();
        if (existing >= 0) {
          items[existing] = { ...items[existing], label: alias };
        } else {
          items.push({ id: newId(), label: alias, path: folder });
        }
        next[index] = { ...group, collapsed: false, items };
        return next;
      });
      dispatch({ type: "alias", request: null });
      notify(`Alias "${alias}" saved`);
    },
  };

  return actions;
}
