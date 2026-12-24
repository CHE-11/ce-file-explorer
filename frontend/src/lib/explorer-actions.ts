import { useMemo, useRef, type Dispatch } from "react";
import type { ExplorerSettings, FavoriteGroup } from "../../../types/app";
import type { FsEntry, ImageFormat, ImageTransformRequest, PngCopy, TabLocation, TextSave } from "../../../types/explorer";
import { compressZip, extractArchiveEntries, extractArchiveSmart, extractArchiveTemp } from "./archive-client";
import { activeTab, newId, useExplorer, type ExplorerAction, type ExplorerState } from "./explorer-store";
import { plural } from "./format";
import {
  clearClipboard,
  clipboardFiles,
  clipboardSaveImage,
  copyAs,
  copyPaths,
  createFile,
  createFolder,
  createShortcut,
  deletePaths,
  deleteCancellationMessage,
  expandPath,
  knownFolders,
  movePaths,
  renamePath,
  setClipboardFiles,
  shortcutTarget,
  templatesDir,
  transformImages,
  writeNewFile,
  saveText,
  savePngCopy,
} from "./fs-client";
import { messageOf } from "./message";
import type { UndoEntry } from "./operation-history";
import { pastedUrl, screenshotName, textFileName } from "./paste-text";
import {
  freeName,
  isArchiveFile,
  isArchiveVirtualPath,
  isPlacePath,
  isRecycleBinPath,
  isThisPcPath,
  joinArchivePath,
  joinPath,
  nameOf,
  parentPath,
  pathKey,
  placeLabel,
  samePath,
  splitArchivePath,
} from "./paths";
import { groupIndex, withoutPlacesGroup } from "./places-group";
import { listRecycleBin, restoreRecycleItems } from "./recycle-bin-client";
import { applyRename } from "./rename-client";
import type { SevenZipAction } from "../../../types/explorer";
import { shellSevenZip, shellContextMenu, shellOpen, shellOpenTerminal, shellOpenWith, shellProperties, shellReveal } from "./shell-client";
import { sidebarIcon, withoutSidebarIcon } from "./sidebar-icons";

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

/** A `.lnk` name based on the item. Drive roots drop the colon Windows rejects in names. */
function shortcutFileName(path: string) {
  const base = nameOf(path)
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${base || "Shortcut"} - Shortcut`;
}

function createActions(read: () => ExplorerState, dispatch: Dispatch<ExplorerAction>) {
  const notify = (text: string, tone: "info" | "error" = "info") => dispatch({ type: "notice", text, tone });
  const reportCancellation = (result: Awaited<ReturnType<typeof deletePaths>>) => {
    notify(deleteCancellationMessage(result), result.failedCount ? "error" : "info");
  };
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

    doubleClickEntry(pane: number, entry: Pick<FsEntry, "path" | "isDir">) {
      const { path } = entry;
      if (entry.isDir || isArchiveVirtualPath(path) || !path.toLowerCase().endsWith(".zip")) {
        void actions.openEntry(pane, entry);
        return;
      }
      dispatch({
        type: "confirm",
        request: {
          title: "Open ZIP archive",
          message: `View "${nameOf(path)}" without extracting it, or extract it to a new folder beside the ZIP and open that folder.`,
          confirmLabel: "View",
          destructive: false,
          onConfirm: () => void actions.openEntry(pane, entry),
          secondaryAction: {
            label: "Extract Here",
            onClick: async () => {
              const { tab } = paneAt(pane);
              const folder = folderOf(pane);
              const result = await actions.extractSmart(pane, path, true);
              const current = read().session.panes[pane];
              const target = result && !result.aborted && result.created[0];
              if (target && current?.activeTabId === tab.id && folderOf(pane) === folder) {
                openFolder(pane, target);
              }
            },
          },
        },
      });
    },

    async openEntry(pane: number, entry: Pick<FsEntry, "path" | "isDir">) {
      if (entry.isDir) {
        openFolder(pane, entry.path);
        return;
      }
      if (isArchiveFile(entry.path)) {
        openFolder(pane, joinArchivePath(entry.path, ""));
        return;
      }
      const virtual = splitArchivePath(entry.path);
      if (virtual) {
        try {
          const tempPath = await extractArchiveTemp(virtual.archive, virtual.inner);
          await shellOpen(tempPath);
        } catch (error) {
          fail(error);
        }
        return;
      }
      try {
        await shellOpen(entry.path);
      } catch (error) {
        fail(error);
      }
    },

    async openPaths(pane: number, entries: Pick<FsEntry, "path" | "isDir">[]) {
      const folders = entries.filter((entry) => entry.isDir || isArchiveFile(entry.path));
      const files = entries.filter((entry) => !entry.isDir && !isArchiveFile(entry.path));
      if (folders.length === 1 && files.length === 0) {
        const target = folders[0];
        openFolder(pane, target.isDir ? target.path : joinArchivePath(target.path, ""));
        return;
      }
      for (const folder of folders) {
        const locPath = folder.isDir ? folder.path : joinArchivePath(folder.path, "");
        dispatch({ type: "openTab", pane, location: { kind: "folder", path: locPath }, activate: false });
      }
      for (const file of files.slice(0, 20)) {
        try {
          const virtual = splitArchivePath(file.path);
          const openTarget = virtual ? await extractArchiveTemp(virtual.archive, virtual.inner) : file.path;
          await shellOpen(openTarget);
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

    async saveImageCopy(request: PngCopy) {
      await savePngCopy(request);
      refreshFolders([parentPath(request.path)]);
    },

    async saveDocument(request: TextSave) {
      const size = await saveText(request);
      refreshFolders([parentPath(request.path)]);
      return size;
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
        const inApp = read().settings.inAppTransfers ?? true;
        const result = files.cut ? await movePaths(files.paths, destination, inApp) : await copyPaths(files.paths, destination, inApp);
        if (files.cut) {
          await clearClipboard().catch(() => undefined);
          dispatch({ type: "cut", paths: [] });
        }
        actions.selectCreated(pane, destination, result.created);
        refreshFolders([destination, ...(files.cut ? parentsOf(files.paths) : [])]);
        if (result.created.length > 0) {
          const opId = newId();
          const entry: UndoEntry = files.cut
            ? {
                id: opId,
                timestamp: Date.now(),
                label: `Move ${plural(result.created.length, "item")}`,
                kind: "move",
                pairs:
                  result.movedPairs && result.movedPairs.length > 0
                    ? result.movedPairs
                    : files.paths.slice(0, result.created.length).map((from, idx) => ({ from, to: result.created[idx] ?? joinPath(destination, nameOf(from)) })),
              }
            : {
                id: opId,
                timestamp: Date.now(),
                label: `Copy ${plural(result.created.length, "item")}`,
                kind: "copy",
                created: result.created,
              };
          dispatch({
            type: "recordOperation",
            entry,
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: files.cut ? "move" : "copy",
              title: `${files.cut ? "Moved" : "Copied"} ${plural(result.created.length, "item")}`,
              detail: destination,
              status: result.aborted ? "cancelled" : "success",
              folder: destination,
              undoId: opId,
            },
          });
        }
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
      if (isArchiveVirtualPath(destination)) {
        notify("Cannot transfer files into an archive folder directly.", "error");
        return;
      }
      const virtual = splitArchivePath(paths[0]);
      if (virtual && paths.every((p) => isArchiveVirtualPath(p))) {
        await actions.extractEntries(virtual.archive, paths, destination, pane);
        return;
      }
      try {
        const inApp = read().settings.inAppTransfers ?? true;
        const result = copy ? await copyPaths(paths, destination, inApp) : await movePaths(paths, destination, inApp);
        refreshFolders([destination, ...(copy ? [] : parentsOf(paths))]);
        if (pane !== undefined) {
          actions.selectCreated(pane, destination, result.created);
        }
        if (result.created.length > 0) {
          const opId = newId();
          const entry: UndoEntry = copy
            ? {
                id: opId,
                timestamp: Date.now(),
                label: `Copy ${plural(result.created.length, "item")}`,
                kind: "copy",
                created: result.created,
              }
            : {
                id: opId,
                timestamp: Date.now(),
                label: `Move ${plural(result.created.length, "item")}`,
                kind: "move",
                pairs:
                  result.movedPairs && result.movedPairs.length > 0
                    ? result.movedPairs
                    : paths.slice(0, result.created.length).map((from, idx) => ({ from, to: result.created[idx] ?? joinPath(destination, nameOf(from)) })),
              };
          dispatch({
            type: "recordOperation",
            entry,
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: copy ? "copy" : "move",
              title: `${copy ? "Copied" : "Moved"} ${plural(result.created.length, "item")}`,
              detail: destination,
              status: result.aborted ? "cancelled" : "success",
              folder: destination,
              undoId: opId,
            },
          });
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
          if (result.cancelled) return reportCancellation(result);
          if (!permanent && result.removed > 0) {
            const opId = newId();
            dispatch({
              type: "recordOperation",
              entry: {
                id: opId,
                timestamp: Date.now(),
                label: `Delete ${plural(result.removed, "item")}`,
                kind: "delete",
                paths,
              },
              activity: {
                id: newId(),
                timestamp: Date.now(),
                kind: "delete",
                title: `Recycled ${plural(result.removed, "item")}`,
                detail: parentsOf(paths)[0] ?? "",
                status: "success",
                folder: parentsOf(paths)[0] ?? undefined,
                undoId: opId,
              },
            });
          } else if (permanent && result.removed > 0) {
            dispatch({
              type: "logActivity",
              activity: {
                id: newId(),
                timestamp: Date.now(),
                kind: "delete",
                title: `Permanently deleted ${plural(result.removed, "item")}`,
                detail: parentsOf(paths)[0] ?? "",
                status: "success",
                folder: parentsOf(paths)[0] ?? undefined,
              },
            });
          }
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
      if (name === nameOf(path)) {
        return;
      }
      if (!trimmed) {
        notify("A name can't be empty.", "error");
        return;
      }
      if (trimmed.endsWith(".") || trimmed === nameOf(path)) {
        notify(trimmed.endsWith(".") ? "A name can't end with a dot." : "Leading and trailing spaces are ignored.", "error");
        return;
      }
      try {
        const renamed = await renamePath(path, trimmed);
        dispatch({ type: "expectSelect", tabId, path: renamed });
        const opId = newId();
        dispatch({
          type: "recordOperation",
          entry: {
            id: opId,
            timestamp: Date.now(),
            label: `Rename "${nameOf(path)}"`,
            kind: "rename",
            from: path,
            to: renamed,
          },
          activity: {
            id: newId(),
            timestamp: Date.now(),
            kind: "rename",
            title: `Renamed ${nameOf(path)} → ${nameOf(renamed)}`,
            detail: parentPath(renamed) ?? "",
            status: "success",
            folder: parentPath(renamed) ?? undefined,
            undoId: opId,
          },
        });
      } catch (error) {
        notify(`Couldn't rename "${nameOf(path)}". ${messageOf(error)}`, "error");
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
        const opId = newId();
        dispatch({
          type: "recordOperation",
          entry: {
            id: opId,
            timestamp: Date.now(),
            label: `Create ${nameOf(created)}`,
            kind: "create",
            paths: [created],
            isDir: kind === "folder",
          },
          activity: {
            id: newId(),
            timestamp: Date.now(),
            kind: "create",
            title: `Created ${nameOf(created)}`,
            detail: tab.path,
            status: "success",
            folder: tab.path,
            undoId: opId,
          },
        });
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
        const opId = newId();
        dispatch({
          type: "recordOperation",
          entry: {
            id: opId,
            timestamp: Date.now(),
            label: `Create ${nameOf(created)}`,
            kind: "create",
            paths: [created],
            isDir: kind === "folder",
          },
          activity: {
            id: newId(),
            timestamp: Date.now(),
            kind: "create",
            title: `Created ${nameOf(created)}`,
            detail: tab.path,
            status: "success",
            folder: tab.path,
            undoId: opId,
          },
        });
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

    async openShortcutLocation(pane: number, path: string) {
      try {
        const target = await shortcutTarget(path);
        const folder = target.isDir ? target.path : parentPath(target.path);
        if (!folder) {
          notify("The shortcut has no containing folder.", "error");
          return;
        }
        navigate(pane, { kind: "folder", path: folder }, target.isDir ? null : target.path);
      } catch (error) {
        fail(error);
      }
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

    /** Creates a `.lnk` for each path. `beside` puts it next to the item; otherwise it goes on the Desktop. `inside` puts it in that folder. */
    async createShortcutFor(pane: number, paths: string[], destination: "beside" | "desktop" | "inside") {
      const targets = paths.filter((path) => path && !isPlacePath(path) && !isArchiveVirtualPath(path));
      if (targets.length === 0) {
        notify("Select a file or folder to create a shortcut.", "error");
        return;
      }
      try {
        let desktop = "";
        if (destination === "desktop") {
          const folders = await knownFolders();
          desktop = folders.find((folder) => folder.id === "desktop")?.path ?? "";
          if (!desktop) {
            desktop = await expandPath("%Desktop%");
          }
          if (!desktop || desktop.includes("%")) {
            notify("Couldn't find the Desktop folder.", "error");
            return;
          }
        }
        const created: string[] = [];
        const refresh = new Set<string>();
        let lastDest = "";
        for (const target of targets) {
          const dest =
            destination === "desktop" ? desktop : destination === "inside" ? target : (parentPath(target) ?? target);
          lastDest = dest;
          const path = await createShortcut(dest, shortcutFileName(target), target);
          created.push(path);
          refresh.add(dest);
        }
        refreshFolders([...refresh]);
        const { tab } = paneAt(pane);
        const last = created[created.length - 1];
        if (last && tab.kind === "folder" && samePath(tab.path, lastDest)) {
          dispatch({ type: "expectSelect", tabId: tab.id, path: last, rename: false });
        }
        if (created.length === 1) {
          notify(destination === "desktop" ? "Created shortcut on Desktop" : "Created shortcut");
        } else if (created.length > 1) {
          notify(`Created ${created.length} shortcuts`);
        }
        if (created.length > 0) {
          const opId = newId();
          dispatch({
            type: "recordOperation",
            entry: {
              id: opId,
              timestamp: Date.now(),
              label: created.length === 1 ? `Create ${nameOf(created[0])}` : `Create ${created.length} shortcuts`,
              kind: "create",
              paths: created,
              isDir: false,
            },
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: "create",
              title: created.length === 1 ? `Created ${nameOf(created[0])}` : `Created ${created.length} shortcuts`,
              detail: lastDest,
              status: "success",
              folder: lastDest,
              undoId: opId,
            },
          });
        }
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

    toggleSetting(key: "showHidden" | "showSystem" | "showExtensions" | "folderSizes" | "showDownloadActivity" | "foldersOnTop" | "previewVisible" | "confirmDelete") {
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

    openImageConvert(paths: string[], initialFormat?: ImageFormat) {
      if (paths.length > 0) {
        dispatch({ type: "imageConvert", request: { paths, initialFormat } });
      }
    },

    async convertImages(request: ImageTransformRequest) {
      try {
        const result = await transformImages(request);
        const folders = Array.from(new Set(request.paths.map((p) => parentPath(p)).filter((p): p is string => !!p)));
        refreshFolders(folders);
        if (result.created.length > 0) {
          const opId = !request.overwrite ? newId() : undefined;
          dispatch({
            type: "recordOperation",
            entry: opId
              ? {
                  id: opId,
                  timestamp: Date.now(),
                  label: `Convert ${plural(result.created.length, "image")}`,
                  kind: "create",
                  paths: result.created,
                  isDir: false,
                }
              : undefined,
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: "image",
              title: `Converted ${plural(result.created.length, "image")} (${request.format.toUpperCase()})`,
              detail: folders[0] ?? "",
              status: result.failed.length > 0 ? "error" : "success",
              folder: folders[0],
              undoId: opId,
            },
          });
        }
        if (result.failed.length > 0) {
          notify(`${plural(result.created.length, "image")} converted; ${result.failed[0].reason}`, "error");
        } else {
          notify(`Converted ${plural(result.created.length, "image")}`);
        }
      } catch (error) {
        fail(error);
      }
    },

    async extractSmart(pane: number, archive: string, forceSubfolder = false) {
      const dest = parentPath(archive) ?? folderOf(pane);
      if (!dest) {
        notify("Cannot determine destination folder.", "error");
        return;
      }
      try {
        const result = await extractArchiveSmart(archive, dest, forceSubfolder);
        refreshFolders([dest]);
        actions.selectCreated(pane, dest, result.created);
        if (result.created.length > 0) {
          const opId = newId();
          dispatch({
            type: "recordOperation",
            entry: {
              id: opId,
              timestamp: Date.now(),
              label: `Extract ${nameOf(archive)}`,
              kind: "create",
              paths: result.created,
              isDir: false,
            },
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: "extract",
              title: `Extracted ${nameOf(archive)}`,
              detail: dest,
              status: result.aborted ? "cancelled" : "success",
              folder: dest,
              undoId: opId,
            },
          });
        }
        return result;
      } catch (error) {
        fail(error);
      }
    },

    async extractEntries(archive: string, entries: string[], destination: string, pane?: number) {
      try {
        const result = await extractArchiveEntries(archive, entries, destination);
        refreshFolders([destination]);
        if (pane !== undefined) {
          actions.selectCreated(pane, destination, result.created);
        }
        if (result.created.length > 0) {
          dispatch({
            type: "logActivity",
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: "extract",
              title: `Extracted ${plural(entries.length, "item")} from ${nameOf(archive)}`,
              detail: destination,
              status: result.aborted ? "cancelled" : "success",
              folder: destination,
            },
          });
        }
      } catch (error) {
        fail(error);
      }
    },

    async sevenZip(action: SevenZipAction, paths: string[]) {
      try {
        await shellSevenZip(action, paths);
      } catch (error) {
        actions.fail(error);
      } finally {
        if (action !== "open" && action !== "test") {
          refreshFolders(parentsOf(paths));
        }
      }
    },

    async compressToZip(pane: number, paths: string[]) {
      if (paths.length === 0) {
        return;
      }
      const realPaths = paths.filter((p) => !isArchiveVirtualPath(p));
      if (realPaths.length === 0) {
        notify("Cannot compress virtual archive items directly.", "error");
        return;
      }
      const folder = parentPath(realPaths[0]) ?? folderOf(pane);
      if (!folder) {
        return;
      }
      const base = realPaths.length === 1 ? nameOf(realPaths[0]).replace(/\.[^.]+$/, "") : `${nameOf(folder) || "Archive"}`;
      const outputZip = joinPath(folder, `${base}.zip`);
      try {
        const result = await compressZip(realPaths, outputZip);
        refreshFolders([folder]);
        actions.selectCreated(pane, folder, result.created);
        if (result.created.length > 0) {
          const opId = newId();
          dispatch({
            type: "recordOperation",
            entry: {
              id: opId,
              timestamp: Date.now(),
              label: `Compress ${nameOf(result.created[0])}`,
              kind: "create",
              paths: result.created,
              isDir: false,
            },
            activity: {
              id: newId(),
              timestamp: Date.now(),
              kind: "compress",
              title: `Compressed ${nameOf(result.created[0])}`,
              detail: folder,
              status: result.aborted ? "cancelled" : "success",
              folder,
              undoId: opId,
            },
          });
        }
      } catch (error) {
        fail(error);
      }
    },

    async undo() {
      const entry = read().undoStack[read().undoStack.length - 1];
      if (!entry) {
        notify("Nothing to undo.");
        return;
      }
      try {
        let redoEntry: UndoEntry | undefined;
        const folders = new Set<string>();
        if (entry.kind === "rename") {
          await renamePath(entry.to, nameOf(entry.from));
          const p = parentPath(entry.from);
          if (p) {
            folders.add(p);
          }
          redoEntry = { ...entry };
        } else if (entry.kind === "batch-rename") {
          const reversed = entry.pairs
            .slice()
            .reverse()
            .map((p) => ({ from: p.to, to: p.from, ok: true, message: "Ready" }));
          await applyRename(reversed);
          for (const p of entry.pairs) {
            const parent = parentPath(p.from);
            if (parent) {
              folders.add(parent);
            }
          }
          redoEntry = { ...entry };
        } else if (entry.kind === "create" || entry.kind === "copy") {
          const paths = entry.kind === "create" ? entry.paths : entry.created;
          const result = await deletePaths(paths, false);
          if (result.cancelled) {
            refreshFolders(parentsOf(paths));
            return reportCancellation(result);
          }
          for (const p of paths) {
            const parent = parentPath(p);
            if (parent) {
              folders.add(parent);
            }
          }
          redoEntry = { id: entry.id, timestamp: Date.now(), label: entry.label, kind: "delete", paths };
        } else if (entry.kind === "move") {
          const nextPairs: { from: string; to: string }[] = [];
          for (const pair of entry.pairs) {
            const origParent = parentPath(pair.from);
            if (!origParent) {
              continue;
            }
            const res = await movePaths([pair.to], origParent, true);
            const restored = res.created[0];
            if (restored && nameOf(restored) !== nameOf(pair.from)) {
              await renamePath(restored, nameOf(pair.from)).catch(() => undefined);
            }
            folders.add(origParent);
            const dstParent = parentPath(pair.to);
            if (dstParent) {
              folders.add(dstParent);
            }
            nextPairs.push(pair);
          }
          redoEntry = { ...entry, pairs: nextPairs };
        } else if (entry.kind === "delete") {
          const listing = await listRecycleBin();
          const wantedKeys = new Set(entry.paths.map(pathKey));
          const matchedIds: string[] = [];
          for (const item of listing.items) {
            const key = pathKey(item.originalPath);
            if (wantedKeys.has(key)) {
              matchedIds.push(item.id);
              wantedKeys.delete(key);
              const parent = parentPath(item.originalPath);
              if (parent) {
                folders.add(parent);
              }
            }
          }
          if (matchedIds.length === 0) {
            notify("Deleted items are no longer in the Recycle Bin.", "error");
            return;
          }
          await restoreRecycleItems(matchedIds);
          redoEntry = { id: entry.id, timestamp: Date.now(), label: entry.label, kind: "copy", created: entry.paths };
        }
        refreshFolders(Array.from(folders));
        dispatch({
          type: "undoApplied",
          id: entry.id,
          redoEntry,
          activity: {
            id: newId(),
            timestamp: Date.now(),
            kind: entry.kind,
            title: `Undid: ${entry.label}`,
            detail: Array.from(folders)[0] ?? "",
            status: "success",
            folder: Array.from(folders)[0],
          },
        });
        notify(`Undid ${entry.label}`);
      } catch (error) {
        fail(error);
      }
    },

    async redo() {
      const entry = read().redoStack[read().redoStack.length - 1];
      if (!entry) {
        notify("Nothing to redo.");
        return;
      }
      try {
        let undoEntry: UndoEntry | undefined;
        const folders = new Set<string>();
        if (entry.kind === "rename") {
          await renamePath(entry.from, nameOf(entry.to));
          const p = parentPath(entry.to);
          if (p) {
            folders.add(p);
          }
          undoEntry = { ...entry };
        } else if (entry.kind === "batch-rename") {
          const rows = entry.pairs.map((p) => ({ from: p.from, to: p.to, ok: true, message: "Ready" }));
          await applyRename(rows);
          for (const p of entry.pairs) {
            const parent = parentPath(p.to);
            if (parent) {
              folders.add(parent);
            }
          }
          undoEntry = { ...entry };
        } else if (entry.kind === "delete") {
          const listing = await listRecycleBin();
          const wantedKeys = new Set(entry.paths.map(pathKey));
          const matchedIds: string[] = [];
          for (const item of listing.items) {
            const key = pathKey(item.originalPath);
            if (wantedKeys.has(key)) {
              matchedIds.push(item.id);
              wantedKeys.delete(key);
              const parent = parentPath(item.originalPath);
              if (parent) {
                folders.add(parent);
              }
            }
          }
          if (matchedIds.length > 0) {
            await restoreRecycleItems(matchedIds);
          }
          undoEntry = { id: entry.id, timestamp: Date.now(), label: entry.label, kind: "copy", created: entry.paths };
        } else if (entry.kind === "copy") {
          const result = await deletePaths(entry.created, false);
          if (result.cancelled) {
            refreshFolders(parentsOf(entry.created));
            return reportCancellation(result);
          }
          for (const p of entry.created) {
            const parent = parentPath(p);
            if (parent) {
              folders.add(parent);
            }
          }
          undoEntry = { id: entry.id, timestamp: Date.now(), label: entry.label, kind: "delete", paths: entry.created };
        } else if (entry.kind === "move") {
          for (const pair of entry.pairs) {
            const dstParent = parentPath(pair.to);
            if (!dstParent) {
              continue;
            }
            await movePaths([pair.from], dstParent, true);
            folders.add(dstParent);
            const srcParent = parentPath(pair.from);
            if (srcParent) {
              folders.add(srcParent);
            }
          }
          undoEntry = { ...entry };
        }
        refreshFolders(Array.from(folders));
        dispatch({
          type: "redoApplied",
          id: entry.id,
          undoEntry,
          activity: {
            id: newId(),
            timestamp: Date.now(),
            kind: entry.kind,
            title: `Redid: ${entry.label}`,
            detail: Array.from(folders)[0] ?? "",
            status: "success",
            folder: Array.from(folders)[0],
          },
        });
        notify(`Redid ${entry.label}`);
      } catch (error) {
        fail(error);
      }
    },
  };

  return actions;
}
