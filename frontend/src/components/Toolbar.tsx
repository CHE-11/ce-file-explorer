import { getCurrentWindow } from "@tauri-apps/api/window";
import { AppWindow, Columns2, Columns3, Command, Ellipsis, Eye, EyeOff, Files, FolderCog, FolderOpen, FolderSearch, FolderUp, History, Inbox, Minimize, Minus, PanelBottom, PanelRight, RectangleHorizontal as SinglePane, Settings, SlidersHorizontal, Square, SquareMousePointer, X } from "lucide-react";
import { Fragment, useEffect, useState, type MouseEvent } from "react";
import type { PreviewPlacement } from "../../../types/app";
import { openExplorerWindow } from "../lib/app-client";
import { cn } from "../lib/cn";
import { messageOf } from "../lib/message";
import { useExplorerActions } from "../lib/explorer-actions";
import { useExplorer } from "../lib/explorer-store";
import { Button } from "./Button";
import { requestFileViewDesigner } from "./Explorer/Pane";
import { Kbd } from "./Kbd";
import { TabSearch } from "./TabSearch";

type ToolbarProps = {
  paneCount: number;
  previewVisible: boolean;
  previewPlacement: PreviewPlacement;
  showHidden: boolean;
  onPaneCount: (count: number) => void;
  onTogglePreview: () => void;
  onPreviewPlacement: (placement: PreviewPlacement) => void;
  onToggleHidden: () => void;
  onSettings: () => void;
};

function onToolbarMouseDown(event: MouseEvent<HTMLElement>) {
  if (event.button !== 0) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element) || target.closest("button, a, input, textarea, select, [role='menu']")) {
    return;
  }
  event.preventDefault();
  if (event.detail === 2) {
    void getCurrentWindow().toggleMaximize();
    return;
  }
  void getCurrentWindow().startDragging();
}

const PANE_CHOICES = [
  { count: 1, icon: SinglePane, label: "One pane (Ctrl+Alt+1)" },
  { count: 2, icon: Columns2, label: "Two panes (Ctrl+Alt+2)" },
  { count: 3, icon: Columns3, label: "Three panes (Ctrl+Alt+3)" },
];

/** The window's title bar: layout toggles, settings, and the window buttons. Drag empty space to move the window. */
export function Toolbar({ paneCount, previewVisible, previewPlacement, showHidden, onPaneCount, onTogglePreview, onPreviewPlacement, onToggleHidden, onSettings }: ToolbarProps) {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const foldersOnTop = state.settings.foldersOnTop;
  const [maximized, setMaximized] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  useEffect(() => {
    if (!toolsOpen) {
      return;
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("#toolbar-tools")) {
        return;
      }
      setToolsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolsOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [toolsOpen]);

  useEffect(() => {
    const appWindow = getCurrentWindow();
    let stop: (() => void) | undefined;
    let cancelled = false;
    void appWindow.isMaximized().then(setMaximized).catch(() => undefined);
    void appWindow
      .onResized(() => {
        void appWindow.isMaximized().then(setMaximized).catch(() => undefined);
      })
      .then((unlisten) => {
        if (cancelled) {
          unlisten();
        } else {
          stop = unlisten;
        }
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return (
    <header
      id="app-toolbar"
      className="relative flex h-9 shrink-0 cursor-default items-stretch border-b border-zinc-800 bg-zinc-900 select-none"
      onMouseDown={onToolbarMouseDown}
    >
      <div id="toolbar-brand" className="z-10 flex min-w-0 items-center gap-2 pl-3">
        <FolderOpen id="toolbar-brand-icon" className="size-4 text-amber-300" aria-hidden="true" />
        <span id="toolbar-brand-name" className="truncate text-sm font-medium text-zinc-200">
          ce-file-explorer
        </span>
        {import.meta.env.DEV ? (
          <span id="toolbar-dev-chip" className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-300">
            DEV
          </span>
        ) : null}
      </div>

      <div id="toolbar-customize-menu-group" className={cn("toolbar-action-group flex items-center gap-px px-1", toolsOpen ? "z-[1000]" : "z-10")}>
        <Button id="toolbar-context-menu" variant="ghost" size="sm" title="Right-click menu" onClick={() => dispatch({ type: "contextMenuEditor", open: true })}>
          <SquareMousePointer id="toolbar-context-menu-icon" className="size-4" aria-hidden="true" />
        </Button>
        <Button id="toolbar-view-designer" variant="ghost" size="sm" title="File view designer" onClick={() => requestFileViewDesigner(state.session.activePane)}>
          <SlidersHorizontal id="toolbar-view-designer-icon" className="size-4" aria-hidden="true" />
        </Button>
        <Button id="toolbar-folder-rules" variant="ghost" size="sm" title="Folder Rules" onClick={() => dispatch({ type: "folderRules", open: true })}>
          <FolderCog id="toolbar-folder-rules-icon" className="size-4" aria-hidden="true" />
        </Button>
        <Button id="toolbar-templates" variant="ghost" size="sm" title="File templates" onClick={() => void actions.openTemplates(state.session.activePane)}>
          <Files id="toolbar-templates-icon" className="size-4" aria-hidden="true" />
        </Button>
        <Button
          id="toolbar-basket"
          variant="ghost"
          size="sm"
          title="Drop Basket (Ctrl+Shift+B)"
          aria-pressed={state.basketOpen}
          onClick={() => dispatch({ type: "basketOpen", open: !state.basketOpen })}
          className={cn("relative", state.basketOpen && "text-sky-300")}
        >
          <Inbox id="toolbar-basket-icon" className="size-4" aria-hidden="true" />
          {state.basket.length > 0 ? (
            <span id="toolbar-basket-badge" className="ml-1 rounded-full bg-sky-500/20 px-1 text-[10px] font-semibold text-sky-300 tabular-nums">
              {state.basket.length}
            </span>
          ) : null}
        </Button>
        <Button
          id="toolbar-activity"
          variant="ghost"
          size="sm"
          title="Activity & Undo History (Ctrl+Shift+H)"
          aria-pressed={state.activityLogOpen}
          onClick={() => dispatch({ type: "activityLogOpen", open: !state.activityLogOpen })}
          className={state.activityLogOpen ? "text-sky-300" : undefined}
        >
          <History id="toolbar-activity-icon" className="size-4" aria-hidden="true" />
        </Button>
        <div id="toolbar-tools" className={cn("relative", toolsOpen && "z-[1000]")}>
          <Button
            id="toolbar-tools-button"
            variant="ghost"
            size="sm"
            title="More tools"
            aria-label="More tools"
            aria-expanded={toolsOpen}
            aria-haspopup="menu"
            onClick={() => setToolsOpen((open) => !open)}
            className={toolsOpen ? "text-sky-300" : undefined}
          >
            <Ellipsis id="toolbar-tools-icon" className="size-4" aria-hidden="true" />
          </Button>
          {toolsOpen ? (
            <div id="toolbar-tools-menu" role="menu" className="absolute top-full left-0 z-[1000] mt-1 w-64 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl">
              {(
                [
                  { id: "context-menu", label: "Right-click menu", Icon: SquareMousePointer, run: () => dispatch({ type: "contextMenuEditor", open: true }) },
                  { id: "view-designer", label: "File view designer", Icon: SlidersHorizontal, run: () => requestFileViewDesigner(state.session.activePane) },
                  { id: "folder-rules", label: "Folder Rules", Icon: FolderCog, run: () => dispatch({ type: "folderRules", open: true }) },
                  { id: "templates", label: "File templates", Icon: Files, run: () => void actions.openTemplates(state.session.activePane) },
                  {
                    id: "basket",
                    label: state.basket.length > 0 ? `Drop Basket (${state.basket.length})` : "Drop Basket",
                    Icon: Inbox,
                    pressed: state.basketOpen,
                    run: () => dispatch({ type: "basketOpen", open: !state.basketOpen }),
                  },
                  { id: "activity", label: "Activity & Undo History", Icon: History, pressed: state.activityLogOpen, run: () => dispatch({ type: "activityLogOpen", open: !state.activityLogOpen }) },
                  { id: "settings", label: "Settings", Icon: Settings, run: onSettings },
                ] as const
              ).map((item) => (
                <Fragment key={item.id}>
                  {item.id === "settings" ? <div id="toolbar-tools-settings-sep" role="separator" className="my-1 h-px bg-zinc-800" /> : null}
                  <button
                    id={`toolbar-tools-${item.id}`}
                    type="button"
                    role="menuitem"
                    aria-pressed={"pressed" in item ? item.pressed : undefined}
                    onClick={() => {
                      setToolsOpen(false);
                      item.run();
                    }}
                    className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800", "pressed" in item && item.pressed && "text-sky-300")}
                  >
                    <item.Icon id={`toolbar-tools-${item.id}-icon`} className="size-4 shrink-0" aria-hidden="true" />
                    <span id={`toolbar-tools-${item.id}-label`}>{item.label}</span>
                  </button>
                </Fragment>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div id="toolbar-settings-group" className="toolbar-action-group z-10 flex items-center gap-px px-1">
        <Button id="toolbar-settings" variant="ghost" size="sm" title="Settings (Ctrl+,)" onClick={onSettings}>
          <Settings id="toolbar-settings-icon" className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div id="toolbar-search-slot" className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div id="toolbar-search-frame" className="pointer-events-none relative flex h-full w-[min(30rem,46vw)] items-center justify-center gap-1">
          <div id="toolbar-search-field" className="w-48 max-w-[calc(100%-2.25rem)] min-w-0">
            <TabSearch />
          </div>
          <Button id="toolbar-deep-search" variant="ghost" size="sm" title="Deep Search (Ctrl+Shift+F)" onClick={() => dispatch({ type: "deepSearch", open: true })} className="pointer-events-auto">
            <FolderSearch id="toolbar-deep-search-icon" className="size-4" aria-hidden="true" />
          </Button>
          <Button id="toolbar-command-palette" variant="ghost" size="sm" title="Command Palette (Ctrl+K)" onClick={() => dispatch({ type: "commandPalette", open: true })} className="pointer-events-auto gap-1.5 px-2">
            <Command id="toolbar-command-palette-icon" className="size-4" aria-hidden="true" />
            <Kbd id="toolbar-command-palette-kbd" className="h-5 min-w-0 px-1 text-[10px]">
              Ctrl+K
            </Kbd>
          </Button>
        </div>
      </div>

      <div id="toolbar-actions" className="z-10 ml-auto flex h-full min-w-0 items-center justify-end gap-1">
        <div id="toolbar-layout-group" className="toolbar-action-group flex items-center gap-px px-1">
          <div id="toolbar-layout" role="group" aria-label="Panes" className="toolbar-action-group flex items-center gap-0.5 rounded-md border border-zinc-800 p-0.5">
            {PANE_CHOICES.map((choice) => {
              const Icon = choice.icon;
              return (
                <button
                  id={`toolbar-panes-${choice.count}`}
                  key={choice.count}
                  type="button"
                  title={choice.label}
                  aria-label={choice.label}
                  aria-pressed={paneCount === choice.count}
                  onClick={() => onPaneCount(choice.count)}
                  className={cn(
                    "flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100",
                    paneCount === choice.count && "bg-zinc-800 text-zinc-100",
                  )}
                >
                  <Icon id={`toolbar-panes-${choice.count}-icon`} className="size-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>


        <div id="toolbar-listing-group" role="group" aria-label="Listing" className="toolbar-action-group flex items-center gap-0.px px-1">
          <Button
            id="toolbar-hidden"
            variant="ghost"
            size="sm"
            title={showHidden ? "Hide hidden items (Ctrl+H)" : "Show hidden items (Ctrl+H)"}
            aria-pressed={showHidden}
            onClick={onToggleHidden}
            className={showHidden ? "text-sky-300" : undefined}
          >
            {showHidden ? <Eye id="toolbar-hidden-icon" className="size-4" aria-hidden="true" /> : <EyeOff id="toolbar-hidden-icon" className="size-4" aria-hidden="true" />}
          </Button>
          <Button
            id="toolbar-folders-on-top"
            variant="ghost"
            size="sm"
            title={foldersOnTop ? "Folders on top" : "Folders mixed with files"}
            aria-pressed={foldersOnTop}
            onClick={() => dispatch({ type: "settings", settings: { ...state.settings, foldersOnTop: !foldersOnTop } })}
            className={foldersOnTop ? "text-sky-300" : undefined}
          >
            <FolderUp id="toolbar-folders-on-top-icon" className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <div id="toolbar-preview-group" className="toolbar-action-group flex items-center gap-px px-1">
          <Button
            id="toolbar-preview"
            variant="ghost"
            size="sm"
            title={previewVisible ? "Hide preview (F3)" : "Show preview (F3)"}
            aria-pressed={previewVisible}
            onClick={onTogglePreview}
            className={previewVisible ? "text-sky-300" : undefined}
          >
            {paneCount > 1 || previewPlacement === "bottom" ? (
              <PanelBottom id="toolbar-preview-icon" className="size-4" aria-hidden="true" />
            ) : (
              <PanelRight id="toolbar-preview-icon" className="size-4" aria-hidden="true" />
            )}
          </Button>
          <Button
            id="toolbar-preview-place"
            variant="ghost"
            size="sm"
            disabled={paneCount > 1}
            title={
              paneCount > 1
                ? "With more than one pane, each pane has a preview along the bottom"
                : previewPlacement === "bottom"
                  ? "Move the preview to the side"
                  : "Move the preview below"
            }
            aria-pressed={paneCount > 1 || previewPlacement === "bottom"}
            onClick={() => onPreviewPlacement(previewPlacement === "bottom" ? "side" : "bottom")}
          >
            {paneCount > 1 || previewPlacement === "bottom" ? (
              <PanelRight id="toolbar-preview-place-icon" className="size-4" aria-hidden="true" />
            ) : (
              <PanelBottom id="toolbar-preview-place-icon" className="size-4" aria-hidden="true" />
            )}
          </Button>
        </div>

        <div id="toolbar-window-group" className="toolbar-action-group flex items-center gap-px px-1">
          <Button
            id="toolbar-new-window"
            variant="ghost"
            size="sm"
            title="New window"
            onClick={() => {
              void openExplorerWindow(state.session).catch((caught) => dispatch({ type: "notice", text: messageOf(caught), tone: "error" }));
            }}
          >
            <AppWindow id="toolbar-new-window-icon" className="size-4" aria-hidden="true" />
          </Button>
        </div>

      <div id="toolbar-window" className="flex h-full items-stretch">
        <button
          id="toolbar-minimize"
          type="button"
          title="Minimize"
          aria-label="Minimize"
          onClick={() => void getCurrentWindow().minimize()}
          className="flex w-11 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <Minus id="toolbar-minimize-icon" className="size-4" aria-hidden="true" />
        </button>
        <button
          id="toolbar-maximize"
          type="button"
          title={maximized ? "Restore" : "Maximize"}
          aria-label={maximized ? "Restore" : "Maximize"}
          onClick={() => void getCurrentWindow().toggleMaximize()}
          className="flex w-11 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          {maximized ? (
            <Minimize id="toolbar-maximize-icon" className="size-3.5" aria-hidden="true" />
          ) : (
            <Square id="toolbar-maximize-icon" className="size-3.5" aria-hidden="true" />
          )}
        </button>
        <button
          id="toolbar-close"
          type="button"
          title="Close"
          aria-label="Close"
          onClick={() => void getCurrentWindow().close()}
          className="flex w-11 items-center justify-center text-zinc-400 hover:bg-red-600 hover:text-white"
        >
          <X id="toolbar-close-icon" className="size-4" aria-hidden="true" />
        </button>
      </div>
      </div>
    </header>
  );
}
