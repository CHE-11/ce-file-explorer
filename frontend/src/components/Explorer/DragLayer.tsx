import { useDragSession } from "../../lib/drag";
import { plural } from "../../lib/format";
import { nameOf } from "../../lib/paths";
import { FileIcon } from "./FileIcon";
import { SidebarGlyph } from "./SidebarGlyph";

/** The badge that follows the pointer while files are dragged inside the window. */
export function DragLayer() {
  const session = useDragSession();
  if (!session) {
    return null;
  }
  const target = session.target;
  const action = !target
    ? null
    : target.kind === "favorites"
      ? session.alias
        ? "Move"
        : "Add alias"
      : target.kind === "recycle"
        ? "Move to the Recycle Bin"
        : target.kind === "groupOrder"
          ? "Move"
          : target.kind === "basket"
            ? "Stage in Drop Basket"
            : `${session.copy ? "Copy" : "Move"} to ${nameOf(target.path)}`;
  return (
    <div
      id="drag-layer"
      style={{ transform: `translate(${session.x + 14}px, ${session.y + 10}px)` }}
      className="pointer-events-none fixed top-0 left-0 z-[60] flex max-w-72 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900/95 px-2 py-1 text-xs text-zinc-200 shadow-xl"
    >
      <SidebarGlyph id="drag-layer-icon" icon={session.glyph ?? undefined}>
        {session.iconKey ? <FileIcon id="drag-layer-icon" iconKey={session.iconKey} isDir={session.folders} /> : null}
      </SidebarGlyph>
      <span id="drag-layer-count" className="shrink-0 tabular-nums">
        {session.group ? session.group.name : session.paths.length === 1 ? nameOf(session.paths[0]) : plural(session.paths.length, "item")}
      </span>
      {action ? (
        <span id="drag-layer-action" className="truncate text-emerald-300">
          {action}
        </span>
      ) : (
        <span id="drag-layer-hint" className="truncate text-zinc-500">
          {session.group ? "Drop to reorder groups" : session.alias ? "Drop on a group to move it" : "Drag out of the window to drop in another app"}
        </span>
      )}
    </div>
  );
}
