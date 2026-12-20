import { Palette } from "lucide-react";
import type { KeyboardEvent } from "react";
import type { ContextMenuMode, ContextMenus } from "../../../../../types/app";
import { CONTEXT_MENU_MODES, isDefaultContextMenu } from "../../../lib/context-menu";
import { cn } from "../../../lib/cn";

export type EditorTab = ContextMenuMode | "appearance";
const tabs = [...CONTEXT_MENU_MODES, {
  id: "appearance" as const, label: "Appearance", description: "Style all right-click menus", icon: Palette,
}];

type ContextMenuModeTabsProps = {
  mode: EditorTab;
  drafts: ContextMenus;
  /** Tabs whose draft differs from what was saved. */
  changed: Set<EditorTab>;
  onMode: (mode: EditorTab) => void;
};

/** One tab per kind of right-click target, with its visible item count. */
export function ContextMenuModeTabs({ mode, drafts, changed, onMode }: ContextMenuModeTabsProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") {
      return;
    }
    event.preventDefault();
    const index = tabs.findIndex((each) => each.id === mode);
    const last = tabs.length - 1;
    const next =
      event.key === "Home" ? 0 : event.key === "End" ? last : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    const target = tabs[next].id;
    onMode(target);
    document.getElementById(`context-menu-editor-mode-${target}`)?.focus();
  };

  return (
    <div id="context-menu-editor-modes" role="tablist" aria-label="Right-click menu settings" onKeyDown={onKeyDown} className="flex flex-wrap gap-1.5">
      {tabs.map((info) => {
        const active = info.id === mode;
        const rows = info.id === "appearance" ? [] : drafts[info.id];
        const visible = rows.filter((entry) => entry.enabled && entry.kind !== "separator").length;
        const customized = info.id !== "appearance" && !isDefaultContextMenu(info.id, rows);
        const Icon = info.icon;
        return (
          <button
            id={`context-menu-editor-mode-${info.id}`}
            key={info.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls="context-menu-editor-columns"
            tabIndex={active ? 0 : -1}
            title={info.description}
            onClick={() => onMode(info.id)}
            className={cn(
              "group relative flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60",
              active ? "border-sky-500/60 bg-sky-500/10 text-zinc-100 ring-1 ring-sky-500/20" : "border-zinc-800 bg-zinc-950/40 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800/60",
            )}
          >
            <span
              id={`context-menu-editor-mode-${info.id}-icon-wrap`}
              className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", active ? "bg-sky-500/20 text-sky-300" : "bg-zinc-800 text-zinc-400 group-hover:text-zinc-200")}
            >
              <Icon id={`context-menu-editor-mode-${info.id}-icon`} className="size-4" aria-hidden="true" />
            </span>
            <span id={`context-menu-editor-mode-${info.id}-text`} className="flex flex-col leading-tight">
              <span id={`context-menu-editor-mode-${info.id}-label`} className="font-medium">
                {info.label}
              </span>
              <span id={`context-menu-editor-mode-${info.id}-meta`} className="text-[11px] text-zinc-500">
                {info.id === "appearance" ? "All menus" : `${visible} ${visible === 1 ? "item" : "items"} · ${customized ? "Custom" : "Built-in"}`}
              </span>
            </span>
            {changed.has(info.id) ? (
              <span
                id={`context-menu-editor-mode-${info.id}-dirty`}
                title="Unsaved changes"
                aria-label="Unsaved changes"
                className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-zinc-900 bg-amber-300"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
