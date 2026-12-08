import { AlertCircle, Archive, CheckCircle2, Copy, FolderOpen, History, Image as ImageIcon, Pencil, Redo2, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../../lib/cn";
import { useExplorerActions } from "../../lib/explorer-actions";
import { useExplorer } from "../../lib/explorer-store";
import { formatRelativeTime } from "../../lib/operation-history";
import { Button } from "../Button";

function iconForKind(kind: string) {
  switch (kind) {
    case "rename":
      return Pencil;
    case "copy":
    case "move":
      return Copy;
    case "delete":
      return Trash2;
    case "extract":
    case "compress":
      return Archive;
    case "image":
      return ImageIcon;
    default:
      return History;
  }
}

export function ActivityLog() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!state.activityLogOpen) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [state.activityLogOpen]);

  if (!state.activityLogOpen) {
    return null;
  }

  const nextUndo = state.undoStack[state.undoStack.length - 1] ?? null;
  const nextRedo = state.redoStack[state.redoStack.length - 1] ?? null;

  return (
    <aside
      id="activity-log"
      aria-label="Activity Log"
      className="fixed top-11 right-3 z-30 flex max-h-[72vh] w-96 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border border-zinc-700/90 bg-zinc-900/95 shadow-2xl shadow-black/50 backdrop-blur-md select-none"
    >
      <header id="activity-log-header" className="flex h-10 shrink-0 items-center gap-2 border-b border-zinc-800 px-3">
        <History id="activity-log-icon" className="size-4 text-sky-400" aria-hidden="true" />
        <span id="activity-log-title" className="text-xs font-semibold text-zinc-100">
          Activity &amp; Undo History
        </span>
        <span id="activity-log-count" className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400 tabular-nums">
          {state.activityLog.length}
        </span>
        {state.activityLog.length > 0 ? (
          <button
            id="activity-log-clear"
            type="button"
            onClick={() => dispatch({ type: "clearActivityLog" })}
            className="ml-auto rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            Clear
          </button>
        ) : (
          <span id="activity-log-spacer" className="ml-auto" />
        )}
        <button
          id="activity-log-close"
          type="button"
          title="Close (Ctrl+Shift+H)"
          aria-label="Close Activity Log"
          onClick={() => dispatch({ type: "activityLogOpen", open: false })}
          className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X id="activity-log-close-icon" className="size-3.5" aria-hidden="true" />
        </button>
      </header>

      <div id="activity-log-undo-bar" className="grid grid-cols-2 gap-1.5 border-b border-zinc-800 bg-zinc-950/60 p-2">
        <Button
          id="activity-log-undo"
          variant="outline"
          size="sm"
          disabled={!nextUndo}
          title={nextUndo ? `Undo ${nextUndo.label} (Ctrl+Z)` : "Nothing to undo"}
          onClick={() => void actions.undo()}
          className="justify-start truncate"
        >
          <Undo2 id="activity-log-undo-icon" className="size-3.5 shrink-0" />
          <span id="activity-log-undo-label" className="truncate text-xs">
            {nextUndo ? `Undo: ${nextUndo.label}` : "Nothing to undo"}
          </span>
        </Button>
        <Button
          id="activity-log-redo"
          variant="outline"
          size="sm"
          disabled={!nextRedo}
          title={nextRedo ? `Redo ${nextRedo.label} (Ctrl+Y)` : "Nothing to redo"}
          onClick={() => void actions.redo()}
          className="justify-start truncate"
        >
          <Redo2 id="activity-log-redo-icon" className="size-3.5 shrink-0" />
          <span id="activity-log-redo-label" className="truncate text-xs">
            {nextRedo ? `Redo: ${nextRedo.label}` : "Nothing to redo"}
          </span>
        </Button>
      </div>

      <div id="activity-log-list" className="min-h-24 flex-1 divide-y divide-zinc-800/70 overflow-y-auto">
        {state.activityLog.length === 0 ? (
          <p id="activity-log-empty" className="px-4 py-8 text-center text-xs text-zinc-500">
            Recent file operations, transfers, renames, and archive tasks will appear here.
          </p>
        ) : (
          state.activityLog.map((item, idx) => {
            const Icon = iconForKind(item.kind);
            const isTopUndo = nextUndo && item.undoId && nextUndo.id === item.undoId;
            return (
              <div id={`activity-item-${idx}`} key={item.id} className="flex items-start gap-2.5 px-3 py-2 text-xs hover:bg-zinc-800/40">
                <Icon
                  id={`activity-item-${idx}-icon`}
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0",
                    item.status === "error" ? "text-red-400" : item.status === "cancelled" ? "text-amber-300" : "text-sky-400",
                  )}
                  aria-hidden="true"
                />
                <div id={`activity-item-${idx}-body`} className="min-w-0 flex-1">
                  <div id={`activity-item-${idx}-head`} className="flex items-center gap-1.5">
                    <span id={`activity-item-${idx}-title`} className="min-w-0 flex-1 truncate font-medium text-zinc-100">
                      {item.title}
                    </span>
                    {item.status === "success" ? (
                      <CheckCircle2 id={`activity-item-${idx}-status`} className="size-3 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertCircle id={`activity-item-${idx}-status`} className="size-3 shrink-0 text-amber-300" />
                    )}
                  </div>
                  {item.detail ? (
                    <p id={`activity-item-${idx}-detail`} title={item.detail} className="truncate text-[11px] text-zinc-400">
                      {item.detail}
                    </p>
                  ) : null}
                  <div id={`activity-item-${idx}-meta`} className="mt-1 flex items-center gap-2 text-[10px] text-zinc-500">
                    <span id={`activity-item-${idx}-time`}>{formatRelativeTime(item.timestamp, now)}</span>
                    {item.folder ? (
                      <button
                        id={`activity-item-${idx}-open`}
                        type="button"
                        onClick={() => actions.openFolder(state.session.activePane, item.folder!)}
                        className="flex items-center gap-1 text-sky-400 hover:underline"
                      >
                        <FolderOpen id={`activity-item-${idx}-open-icon`} className="size-2.5" />
                        Open folder
                      </button>
                    ) : null}
                    {isTopUndo ? (
                      <button
                        id={`activity-item-${idx}-undo`}
                        type="button"
                        onClick={() => void actions.undo()}
                        className="ml-auto rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800"
                      >
                        Undo
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
