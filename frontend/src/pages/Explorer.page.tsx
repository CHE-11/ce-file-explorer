import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { AppSettings, ExplorerSettings, LaunchRequest, PreviewPlacement } from "../../../types/app";
import type { FsEntry } from "../../../types/explorer";
import { AliasDialog } from "../components/Dialogs/AliasDialog";
import { DriveLetterDialog } from "../components/Dialogs/DriveLetterDialog";
import { DriveNameDialog } from "../components/Dialogs/DriveNameDialog";
import { CommandPalette } from "../components/Dialogs/CommandPalette";
import { ConflictDialog } from "../components/Dialogs/ConflictDialog";
import { ConfirmDialog } from "../components/Dialogs/ConfirmDialog";
import { NewItemDialog, NewItemHotkeys } from "../components/Dialogs/NewItemDialog";
import { ActivityLog } from "../components/Explorer/ActivityLog";
import { ContextMenu } from "../components/Explorer/ContextMenu";
import { DragLayer } from "../components/Explorer/DragLayer";
import { DropBasket } from "../components/Explorer/DropBasket";
import { ProgressPopup } from "../components/Explorer/ProgressPopup";
import { NavSidebar } from "../components/Explorer/NavSidebar";
import { focusPane, requestPaneFind } from "../components/Explorer/Pane";
import { PaneGroup } from "../components/Explorer/PaneGroup";
import { PreviewPanel } from "../components/Explorer/PreviewPanel";
import { Splitter } from "../components/Explorer/Splitter";
import { Toolbar } from "../components/Toolbar";
import { appSettings, isMainWindow, loadExplorerSession, onDeepSearchNavigate, onDefaultExplorerOpen, pendingLaunchPaths, rememberWindowColor, saveExplorerSession, saveExplorerSettings, themeCss, windowSession } from "../lib/app-client";
import { applyUserThemeCss, pageColor } from "../lib/appearance";
import { useDevFeedback } from "../lib/dev-feedback";
import { alreadyIn, dropCopies, dropTargetAt, highlightTarget, isDragging } from "../lib/drag";
import { useExplorerActions, type ExplorerActions } from "../lib/explorer-actions";
import {
  activeTab,
  ExplorerContext,
  explorerReducer,
  initialState,
  PREVIEW_WIDTH,
  previewBelow,
  restoreSession,
  SIDEBAR_WIDTH,
  tabLabel,
  useExplorer,
  type ExplorerAction,
  type ExplorerState,
} from "../lib/explorer-store";
import { expandPath, knownFolders, onFoldersChanged, statPath, watchFolders } from "../lib/fs-client";
import { Deferred, deferred, preloadDeferred } from "../lib/deferred";
import { publishIconOverrides } from "../lib/icon-overrides";
import { primeIcons } from "../lib/icons";
import { messageOf } from "../lib/message";
import { isArchiveVirtualPath, pathKey } from "../lib/paths";
import { modifierKeys } from "../lib/shell-client";
import { applySharedAppearance } from "../lib/shared-appearance";
import { useAppUpdate } from "../lib/use-app-update";

const ContextMenuDialog = deferred(() => import("../components/Dialogs/ContextMenuEditor/ContextMenuDialog").then((module) => module.ContextMenuDialog));
const DeepSearchDialog = deferred(() => import("../components/Dialogs/DeepSearchDialog").then((module) => module.DeepSearchDialog));
const BatchRenameDialog = deferred(() => import("../components/Dialogs/BatchRenameDialog").then((module) => module.BatchRenameDialog));
const BleachDialog = deferred(() => import("../components/Dialogs/BleachDialog").then((module) => module.BleachDialog));
const ImageConvertDialog = deferred(() => import("../components/Dialogs/ImageConvertDialog").then((module) => module.ImageConvertDialog));
const PasteUrlDialog = deferred(() => import("../components/Dialogs/PasteUrlDialog").then((module) => module.PasteUrlDialog));
const PatternSelectDialog = deferred(() => import("../components/Dialogs/PatternSelectDialog").then((module) => module.PatternSelectDialog));
const ShortcutDialog = deferred(() => import("../components/Dialogs/ShortcutDialog").then((module) => module.ShortcutDialog));
const SettingsDialog = deferred(() => import("../components/Dialogs/Settings/SettingsDialog").then((module) => module.SettingsDialog));
const UpdateDialog = deferred(() => import("../components/Dialogs/UpdateDialog").then((module) => module.UpdateDialog));
const QuickLookModal = deferred(() => import("../components/Explorer/QuickLookModal").then((module) => module.QuickLookModal));

/** Applies the stylesheet from the settings folder, then keeps the resulting background for the next launch. */
async function loadUserTheme() {
  try {
    applyUserThemeCss(await themeCss());
  } catch {
    // The built-in theme stays.
  }
  const color = isMainWindow() ? pageColor() : null;
  if (color) {
    await rememberWindowColor(color).catch(() => undefined);
  }
}

async function openedFolder(folder: string) {
  if (!folder.includes("%")) {
    return folder;
  }
  try {
    return await expandPath(folder);
  } catch {
    return folder;
  }
}

const TITLE = "ce-file-explorer";
const SESSION_SAVE_MS = 500;
const SETTINGS_SAVE_MS = 400;

type Boot = { state: ExplorerState; settingsFolder: string };

export function ExplorerPage() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = TITLE;
    primeIcons();
    let cancelled = false;
    void (async () => {
      try {
        const main = isMainWindow();
        const [settings, saved, seeded, known, launched] = await Promise.all([
          appSettings(),
          loadExplorerSession().catch(() => null),
          main ? Promise.resolve(null) : windowSession().catch(() => null),
          knownFolders().catch(() => []),
          main ? pendingLaunchPaths().catch(() => [] as LaunchRequest[]) : Promise.resolve([] as LaunchRequest[]),
        ]);
        if (cancelled) {
          return;
        }
        applySharedAppearance(settings);
        void loadUserTheme();
        const home = known.find((folder) => folder.id === "home")?.path ?? "";
        const session = restoreSession(seeded ?? saved, settings.explorer, home);
        let explorer = settings.explorer;
        if (explorer.hiddenColumns == null && session.hiddenColumns.length > 0) {
          explorer = { ...explorer, hiddenColumns: session.hiddenColumns };
          void saveExplorerSettings(explorer).catch(() => undefined);
        }
        publishIconOverrides(explorer.iconOverrides);
        let state = initialState(session, explorer, home);
        for (const request of launched) {
          const folder = await openedFolder(request.folder);
          state = explorerReducer(state, { type: "openLaunched", folder, select: request.select });
        }
        setBoot({ state, settingsFolder: settings.settingsFolder });
      } catch (caught) {
        if (!cancelled) {
          setError(messageOf(caught));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!boot) {
    return (
      <main id="explorer-loading" className="flex h-full items-center justify-center gap-2 text-sm text-zinc-400">
        {error ? (
          <span id="explorer-loading-error" className="text-red-300">
            {error}
          </span>
        ) : (
          <>
            <Loader2 id="explorer-loading-icon" className="size-4 animate-spin" aria-hidden="true" />
            <span id="explorer-loading-text">Loading…</span>
          </>
        )}
      </main>
    );
  }
  return <ExplorerShell initial={boot.state} initialFolder={boot.settingsFolder} />;
}

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
}

function ExplorerShell({ initial, initialFolder }: { initial: ExplorerState; initialFolder: string }) {
  const [state, dispatch] = useReducer(explorerReducer, initial);
  const [settingsFolder, setSettingsFolder] = useState(initialFolder);
  const stateRef = useRef(state);
  stateRef.current = state;
  const savedSettings = useRef<ExplorerSettings>(initial.settings);
  const sidebarStart = useRef(state.session.sidebarWidth);
  const previewStart = useRef(state.session.previewWidth);
  const contextValue = useMemo(() => ({ state, dispatch }), [state]);
  const { session, settings } = state;

  useEffect(() => {
    publishIconOverrides(settings.iconOverrides);
  }, [settings.iconOverrides]);

  useEffect(() => {
    // Extra windows open a copy. Writing it back would replace the main window's tabs.
    if (!isMainWindow()) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveExplorerSession(session).catch(() => undefined);
    }, SESSION_SAVE_MS);
    return () => window.clearTimeout(timer);
  }, [session]);

  useEffect(() => {
    if (settings === savedSettings.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      savedSettings.current = settings;
      void saveExplorerSettings(settings).catch((caught) => dispatch({ type: "notice", text: messageOf(caught), tone: "error" }));
    }, SETTINGS_SAVE_MS);
    return () => window.clearTimeout(timer);
  }, [settings]);

  const templatesDir = state.templatesDir;
  const watched = useMemo(() => {
    const folders = new Map<string, string>();
    for (const pane of session.panes) {
      const tab = activeTab(pane);
      if (tab.kind === "folder" && tab.path && !isArchiveVirtualPath(tab.path)) {
        folders.set(pathKey(tab.path), tab.path);
      }
    }
    if (templatesDir) {
      folders.set(pathKey(templatesDir), templatesDir);
    }
    return Array.from(folders.values());
  }, [session.panes, templatesDir]);
  const watchedKey = watched.map(pathKey).sort().join("|");

  useEffect(() => {
    void watchFolders(watched).catch(() => undefined);
    // Keyed on the folder set, not the array, so tab switches to the same folders do not re-watch.
  }, [watchedKey]);

  useEffect(() => {
    const stop = onFoldersChanged((folders) => dispatch({ type: "refresh", folders }));
    return () => {
      void stop.then((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    if (!isMainWindow()) {
      return;
    }
    let stop = () => {};
    let cancelled = false;
    const open = (requests: LaunchRequest[]) => {
      if (requests.length === 0) {
        return;
      }
      void (async () => {
        for (const request of requests) {
          const folder = await openedFolder(request.folder);
          dispatch({ type: "openLaunched", folder, select: request.select });
        }
        window.setTimeout(() => focusPane(stateRef.current.session.activePane), 0);
      })();
    };
    void (async () => {
      const unlisten = await onDefaultExplorerOpen(() => {
        void pendingLaunchPaths().then(open).catch(() => undefined);
      });
      if (cancelled) {
        unlisten();
        return;
      }
      stop = unlisten;
      const pending = await pendingLaunchPaths().catch(() => [] as LaunchRequest[]);
      if (!cancelled) {
        open(pending);
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [dispatch]);

  useEffect(preloadDeferred, []);

  const activePane = session.panes[session.activePane] ?? session.panes[0];
  const currentTab = activeTab(activePane);

  useEffect(() => {
    document.title = `${tabLabel(currentTab)} - ${TITLE}`;
  }, [currentTab]);

  useDevFeedback({
    settingsFolder,
    activePane: session.activePane,
    panes: session.panes.map((pane) => {
      const tab = activeTab(pane);
      const data = state.tabs[tab.id];
      return {
        kind: tab.kind,
        path: tab.path,
        tabs: pane.tabs.length,
        entries: data?.listing?.entries.length ?? 0,
        selected: data?.selected.length ?? 0,
        view: tab.view,
        error: data?.error ?? null,
      };
    }),
    showHidden: settings.showHidden,
    previewVisible: settings.previewVisible,
    favoriteCount: settings.favoriteGroups.reduce((sum, group) => sum + group.items.length, 0),
    dialogs: {
      settings: state.settingsOpen,
      batchRename: state.batchRename !== null,
      renameDrive: state.driveDialog?.mode === "name",
      changeDriveLetter: state.driveDialog?.mode === "letter",
      bleach: state.bleach !== null,
      alias: state.alias !== null,
      confirm: state.confirm !== null,
      contextMenu: state.contextMenu !== null,
    },
  });

  const onSettingsSaved = useCallback(
    (saved: AppSettings) => {
      setSettingsFolder(saved.settingsFolder);
      savedSettings.current = saved.explorer;
      dispatch({ type: "settings", settings: saved.explorer });
      if (saved.explorer.paneCount !== stateRef.current.session.panes.length) {
        dispatch({ type: "setPaneCount", count: saved.explorer.paneCount });
      }
      void loadUserTheme();
    },
    [],
  );

  const toggle = (key: "previewVisible" | "showHidden") => dispatch({ type: "settings", settings: { ...stateRef.current.settings, [key]: !stateRef.current.settings[key] } });
  const placePreview = (placement: PreviewPlacement) => {
    if (stateRef.current.session.panes.length > 1) {
      return;
    }
    dispatch({ type: "settings", settings: { ...stateRef.current.settings, previewPlacement: placement } });
  };
  const previewOnSide = settings.previewVisible && !previewBelow(session.panes.length, settings.previewPlacement);
  const updates = useAppUpdate();
  const error = state.notice?.tone === "error" ? state.notice : null;
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => dispatch({ type: "notice", text: null }), 8000);
    return () => window.clearTimeout(timer);
  }, [error, dispatch]);

  return (
    <ExplorerContext.Provider value={contextValue}>
      <main id="explorer-page" className="flex h-full min-h-0 flex-col">
        <Toolbar
          paneCount={session.panes.length}
          previewVisible={settings.previewVisible}
          previewPlacement={settings.previewPlacement === "bottom" ? "bottom" : "side"}
          showHidden={settings.showHidden}
          onPaneCount={(count) => dispatch({ type: "setPaneCount", count })}
          onTogglePreview={() => toggle("previewVisible")}
          onPreviewPlacement={placePreview}
          onToggleHidden={() => toggle("showHidden")}
          onSettings={() => dispatch({ type: "settingsOpen", open: true })}
        />
        <div id="explorer-body" className="flex min-h-0 flex-1">
          <NavSidebar
            width={session.sidebarWidth}
            collapsed={session.sidebarCollapsed}
            onToggleCollapsed={() => dispatch({ type: "layout", patch: { sidebarCollapsed: !session.sidebarCollapsed } })}
          />
          {session.sidebarCollapsed ? null : (
            <Splitter
              id="sidebar-splitter"
              label="Resize sidebar"
              onDragStart={() => {
                sidebarStart.current = stateRef.current.session.sidebarWidth;
              }}
              onDrag={(delta) => dispatch({ type: "layout", patch: { sidebarWidth: sidebarStart.current + delta } })}
              onReset={() => dispatch({ type: "layout", patch: { sidebarWidth: SIDEBAR_WIDTH.initial } })}
            />
          )}
          <PaneGroup />
          {previewOnSide ? (
            <>
              <Splitter
                id="preview-splitter"
                label="Resize preview"
                onDragStart={() => {
                  previewStart.current = stateRef.current.session.previewWidth;
                }}
                onDrag={(delta) => dispatch({ type: "layout", patch: { previewWidth: previewStart.current - delta } })}
                onReset={() => dispatch({ type: "layout", patch: { previewWidth: PREVIEW_WIDTH.initial } })}
              />
              <PreviewPanel pane={0} placement="side" width={session.previewWidth} />
            </>
          ) : null}
        </div>
      </main>
      <ExplorerEffects />
      {error && (
        <div
          key={error.id}
          id="explorer-error"
          role="alert"
          className="fixed bottom-6 left-1/2 z-[200] flex w-max max-w-[min(32rem,90vw)] -translate-x-1/2 items-start gap-3 rounded-md border border-red-800 bg-red-950 px-3 py-2 text-sm text-red-100 shadow-lg"
        >
          <span className="max-h-[30vh] overflow-auto whitespace-pre-wrap wrap-anywhere">{error.text}</span>
          <button aria-label="Dismiss error" className="shrink-0 rounded p-0.5 hover:bg-red-800" onClick={() => dispatch({ type: "notice", text: null })}>
            <X size={16} />
          </button>
        </div>
      )}
      <ContextMenu />
      <DragLayer />
      <DropBasket />
      <ActivityLog />
      <ProgressPopup />
      <Deferred when={state.quickLook !== null}>
        <QuickLookModal />
      </Deferred>
      <ConfirmDialog />
      <ConflictDialog />
      <Deferred when={state.imageConvert !== null}>
        <ImageConvertDialog />
      </Deferred>
      <Deferred when={state.patternSelect !== null}>
        <PatternSelectDialog />
      </Deferred>
      <CommandPalette />
      <Deferred when={state.pasteUrl !== null}>
        <PasteUrlDialog />
      </Deferred>
      <NewItemHotkeys />
      <NewItemDialog />
      <Deferred when={state.shortcut !== null}>
        <ShortcutDialog />
      </Deferred>
      <Deferred when={state.batchRename !== null}>
        <BatchRenameDialog />
      </Deferred>
      <Deferred when={state.bleach !== null}>
        <BleachDialog />
      </Deferred>
      <AliasDialog />
      {state.driveDialog?.mode === "name" && (
        <DriveNameDialog drive={state.driveDialog.drive} onClose={() => dispatch({ type: "driveDialog", request: null })} />
      )}
      {state.driveDialog?.mode === "letter" && (
        <DriveLetterDialog drive={state.driveDialog.drive} />
      )}
      <Deferred when={state.deepSearchOpen}>
        <DeepSearchDialog />
      </Deferred>
      <Deferred when={state.contextMenuEditor}>
        <ContextMenuDialog />
      </Deferred>
      <Deferred when={state.settingsOpen}>
        <SettingsDialog
          open={state.settingsOpen}
          onClose={() => dispatch({ type: "settingsOpen", open: false })}
          onSaved={onSettingsSaved}
          lastCheck={updates.lastCheck}
          updateChecking={updates.checking}
          onCheckForUpdates={() => void updates.checkForUpdate()}
        />
      </Deferred>
      <Deferred when={updates.open}>
        <UpdateDialog
          open={updates.open}
          mode={updates.mode}
          version={updates.version}
          notes={updates.notes}
          progress={updates.progress}
          error={updates.error}
          onClose={updates.dismiss}
          onInstall={() => void updates.install()}
        />
      </Deferred>
    </ExplorerContext.Provider>
  );
}

type StateRef = { current: ExplorerState };

function dialogOpen(state: ExplorerState) {
  return (
    state.settingsOpen ||
    state.deepSearchOpen ||
    state.contextMenuEditor ||
    state.commandPaletteOpen ||
    state.quickLook !== null ||
    state.patternSelect !== null ||
    state.imageConvert !== null ||
    state.conflictOpen ||
    state.confirm !== null ||
    state.batchRename !== null ||
    state.driveDialog !== null ||
    state.bleach !== null ||
    state.alias !== null ||
    state.pasteUrl !== null ||
    state.newItem !== null ||
    state.shortcut !== null
  );
}

/** Shortcuts that work anywhere in the window, not only in a file list. */
function useGlobalShortcuts(stateRef: StateRef, dispatch: (action: ExplorerAction) => void, actions: ExplorerActions) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = stateRef.current;
      if (dialogOpen(state) || event.defaultPrevented) {
        return;
      }
      if (document.activeElement === document.body && !event.ctrlKey && !event.altKey && state.contextMenu === null) {
        focusPane(state.session.activePane);
      }
      const ctrl = event.ctrlKey || event.metaKey;
      const pane = state.session.activePane;
      const key = event.key.toLowerCase();
      const toggle = (name: "previewVisible" | "showHidden") =>
        dispatch({ type: "settings", settings: { ...state.settings, [name]: !state.settings[name] } });

      if (ctrl && event.altKey && ["1", "2", "3"].includes(event.key)) {
        event.preventDefault();
        dispatch({ type: "setPaneCount", count: Number(event.key) });
        return;
      }
      if (event.key === "F3" && !ctrl && !event.altKey) {
        event.preventDefault();
        toggle("previewVisible");
        return;
      }
      if (!ctrl || event.altKey) {
        return;
      }
      if ((key === "k" || key === "p") && !event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "commandPalette", open: true });
      } else if (key === "b" && event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "basketOpen", open: !state.basketOpen });
      } else if (key === "h" && event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "activityLogOpen", open: !state.activityLogOpen });
      } else if (!isTyping(event.target) && key === "z" && !event.shiftKey) {
        event.preventDefault();
        void actions.undo();
      } else if (!isTyping(event.target) && (key === "y" || (key === "z" && event.shiftKey))) {
        event.preventDefault();
        void actions.redo();
      } else if (key === "h" && !event.shiftKey) {
        event.preventDefault();
        toggle("showHidden");
      } else if (key === ",") {
        event.preventDefault();
        dispatch({ type: "settingsOpen", open: true });
      } else if (key === "t" && !event.shiftKey) {
        event.preventDefault();
        const tab = activeTab(state.session.panes[pane]);
        dispatch({
          type: "openTab",
          pane,
          location: tab.kind === "folder" ? { kind: "folder", path: tab.path } : { kind: "this-pc", path: "" },
        });
      } else if (key === "w" && !event.shiftKey) {
        event.preventDefault();
        const current = state.session.panes[pane];
        dispatch({ type: "closeTab", pane, tabId: current.activeTabId });
      } else if (event.key === "Tab") {
        event.preventDefault();
        dispatch({ type: "cycleTab", pane, delta: event.shiftKey ? -1 : 1 });
      } else if (key === "f" && event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "deepSearch", open: true });
      } else if (key === "f") {
        event.preventDefault();
        requestPaneFind(pane);
      } else if (!isTyping(event.target) && event.key === "F5") {
        event.preventDefault();
        dispatch({ type: "refresh" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stateRef, dispatch, actions]);
}

/**
 * Mouse back and forward. The side buttons are buttons 3 and 4. Tilting the
 * scroll wheel sends a horizontal wheel event: left goes back, right goes forward.
 */
function useMouseHistory(stateRef: StateRef, dispatch: (action: ExplorerAction) => void) {
  useEffect(() => {
    let pendingX = 0;
    let pendingAt = 0;
    let lastNav = 0;

    const paneAt = (target: EventTarget | null) => {
      const state = stateRef.current;
      if (target instanceof Element) {
        const section = target.closest("section[id^='pane-']");
        const match = section?.id.match(/^pane-(\d+)$/);
        if (match) {
          const index = Number(match[1]);
          if (index >= 0 && index < state.session.panes.length) {
            return index;
          }
        }
      }
      return state.session.activePane;
    };

    const go = (delta: number, target: EventTarget | null) => {
      const now = performance.now();
      if (now - lastNav < 300) {
        return;
      }
      const state = stateRef.current;
      if (dialogOpen(state) || isDragging()) {
        return;
      }
      const pane = paneAt(target);
      lastNav = now;
      if (pane !== state.session.activePane) {
        dispatch({ type: "activatePane", pane });
      }
      dispatch({ type: "history", pane, delta });
      focusPane(pane);
    };

    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 3 || event.button === 4) {
        event.preventDefault();
      }
    };

    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) {
        return;
      }
      event.preventDefault();
      go(event.button === 3 ? -1 : 1, event.target);
    };

    const onWheel = (event: WheelEvent) => {
      if (isTyping(event.target) || dialogOpen(stateRef.current) || isDragging()) {
        pendingX = 0;
        return;
      }
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 800 : 1;
      const deltaX = event.deltaX * scale;
      const deltaY = event.deltaY * scale;
      if (Math.abs(deltaX) < 4 || Math.abs(deltaX) <= Math.abs(deltaY)) {
        pendingX = 0;
        return;
      }
      if (canScrollHorizontally(event.target, deltaX)) {
        pendingX = 0;
        return;
      }
      const now = performance.now();
      if (now - pendingAt > 180) {
        pendingX = 0;
      }
      pendingAt = now;
      pendingX += deltaX;
      if (Math.abs(pendingX) < 60) {
        return;
      }
      event.preventDefault();
      const direction = pendingX > 0 ? 1 : -1;
      pendingX = 0;
      go(direction, event.target);
    };

    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("auxclick", onMouseUp, true);
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("auxclick", onMouseUp, true);
      window.removeEventListener("wheel", onWheel, true);
    };
  }, [stateRef, dispatch]);
}

function canScrollHorizontally(target: EventTarget | null, deltaX: number) {
  let node = target instanceof Element ? target : null;
  while (node) {
    if (node instanceof HTMLElement) {
      const overflow = getComputedStyle(node).overflowX;
      if ((overflow === "auto" || overflow === "scroll" || overflow === "overlay") && node.scrollWidth > node.clientWidth + 1) {
        if (deltaX < 0 && node.scrollLeft > 0) {
          return true;
        }
        if (deltaX > 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 1) {
          return true;
        }
      }
    }
    node = node.parentElement;
  }
  return false;
}

/** Runs inside the provider so the window-wide handlers can use the shared actions. */
function ExplorerEffects() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const stateRef = useRef(state);
  stateRef.current = state;
  useGlobalShortcuts(stateRef, dispatch, actions);
  useMouseHistory(stateRef, dispatch);
  useExternalDrops(stateRef, actions, dispatch);
  useDeepSearchWindowNavigate(stateRef, actions, dispatch);

  useEffect(() => {
    const timer = window.setTimeout(() => focusPane(stateRef.current.session.activePane), 50);
    return () => window.clearTimeout(timer);
  }, []);

  const hadDialog = useRef(false);
  const open = dialogOpen(state);
  useEffect(() => {
    if (hadDialog.current && !open) {
      window.setTimeout(() => focusPane(stateRef.current.session.activePane), 0);
    }
    hadDialog.current = open;
  }, [open]);
  return null;
}

/** A Deep Search window asks this window to show a result in the active pane. */
function useDeepSearchWindowNavigate(stateRef: StateRef, actions: ExplorerActions, dispatch: (action: ExplorerAction) => void) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void onDeepSearchNavigate(({ folder, select }) => {
      const state = stateRef.current;
      if (state.deepSearchOpen) {
        dispatch({ type: "deepSearch", open: false });
      }
      actions.openFolder(state.session.activePane, folder, select);
      const appWindow = getCurrentWindow();
      void appWindow
        .unminimize()
        .then(() => appWindow.setFocus())
        .catch(() => undefined);
    })
      .then((unlisten) => {
        if (cancelled) {
          unlisten();
        } else {
          stop = unlisten;
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [stateRef, actions, dispatch]);
}

/** Files dragged in from other apps land in the folder, favorite group, basket, or Recycle Bin under the cursor. */
function useExternalDrops(stateRef: StateRef, actions: ExplorerActions, dispatch: (action: ExplorerAction) => void) {
  useEffect(() => {
    let paths: string[] = [];
    let stop: (() => void) | undefined;
    let cancelled = false;

    const targetAt = (position: { x: number; y: number }) => {
      const scale = window.devicePixelRatio || 1;
      return dropTargetAt(position.x / scale, position.y / scale, paths.length > 0 ? paths : ["?"], true);
    };

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        const state = stateRef.current;
        if (state.batchRename !== null || state.driveDialog !== null || state.bleach !== null || state.alias !== null || state.settingsOpen || isDragging()) {
          highlightTarget(null);
          return;
        }
        if (payload.type === "leave") {
          highlightTarget(null);
          paths = [];
          return;
        }
        if (payload.type === "enter") {
          paths = payload.paths;
        }
        const target = targetAt(payload.position);
        if (payload.type !== "drop") {
          highlightTarget(target?.element ?? null);
          return;
        }
        highlightTarget(null);
        const dropped = payload.paths.length > 0 ? payload.paths : paths;
        paths = [];
        if (!target || dropped.length === 0) {
          return;
        }
        void (async () => {
          if (target.kind === "basket") {
            dispatch({ type: "basketAdd", paths: dropped });
            return;
          }
          if (target.kind === "recycle") {
            actions.remove(dropped, false);
            return;
          }
          if (target.kind === "favorites") {
            const stats = await Promise.all(dropped.map((path) => statPath(path).catch(() => null)));
            const folders = stats.filter((stat): stat is FsEntry => !!stat?.isDir).map((stat) => stat.path);
            if (folders.length === 0) {
              actions.notify("Only folders can be aliases.", "error");
              return;
            }
            actions.addFavorites(folders, target.groupId, target.index);
            return;
          }
          if (target.kind !== "folder" || alreadyIn(dropped, target.path)) {
            return;
          }
          const keys = await modifierKeys().catch(() => ({ ctrl: false, shift: false, alt: false }));
          await actions.transfer(dropped, target.path, dropCopies(dropped, target.path, keys.ctrl, keys.shift));
        })();
      })
      .then((unlisten) => {
        if (cancelled) {
          unlisten();
        } else {
          stop = unlisten;
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      stop?.();
      highlightTarget(null);
    };
  }, [stateRef, actions, dispatch]);
}
