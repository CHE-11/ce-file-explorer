import { Fragment, useRef } from "react";
import { cn } from "../../lib/cn";
import { useExplorer } from "../../lib/explorer-store";
import { focusPane, Pane } from "./Pane";
import { PaneBar } from "./PaneBar";

const MIN_PANE_PX = 260;

/** The panes side by side, with a center bar between each pair. */
export function PaneGroup() {
  const { state, dispatch } = useExplorer();
  const container = useRef<HTMLDivElement>(null);
  const start = useRef<number[]>([]);
  const { panes, paneSizes, collapsedPane } = state.session;

  const visualSizes = (sizes: number[]) => {
    if (collapsedPane === null || collapsedPane >= sizes.length) {
      return sizes;
    }
    const next = sizes.slice();
    const share = next[collapsedPane] ?? 0;
    next[collapsedPane] = 0;
    const neighbor = collapsedPane === 0 ? 1 : collapsedPane - 1;
    if (neighbor < next.length) {
      next[neighbor] += share;
    }
    return next;
  };

  const resize = (left: number, delta: number) => {
    const width = container.current?.clientWidth ?? 0;
    if (width <= 0) {
      return;
    }
    const sizes = start.current.length === paneSizes.length ? start.current.slice() : visualSizes(paneSizes);
    const pair = sizes[left] + sizes[left + 1];
    const min = Math.min(pair / 2, MIN_PANE_PX / width);
    const nextLeft = Math.min(pair - min, Math.max(min, sizes[left] + delta / width));
    sizes[left] = nextLeft;
    sizes[left + 1] = pair - nextLeft;
    dispatch({ type: "layout", patch: { paneSizes: sizes, collapsedPane: null } });
  };

  const toggleCollapsed = (index: number) => {
    const next = collapsedPane === index ? null : index;
    dispatch({ type: "layout", patch: { collapsedPane: next } });
    if (next !== null && state.session.activePane === next) {
      const neighbor = next === 0 ? 1 : next - 1;
      dispatch({ type: "activatePane", pane: neighbor });
      focusPane(neighbor);
    }
  };

  return (
    <div id="pane-group" ref={container} className="flex min-h-0 min-w-0 flex-1">
      {panes.map((pane, index) => {
        const collapsed = collapsedPane === index;
        const size = paneSizes[index] ?? 1 / panes.length;
        const visible = paneSizes.reduce((sum, value, paneIndex) => sum + (paneIndex === collapsedPane ? 0 : value || 0), 0) || 1;
        return (
          <Fragment key={pane.id}>
            {index > 0 ? (
              <PaneBar
                id={`pane-splitter-${index}`}
                leftCollapsed={collapsedPane === index - 1}
                rightCollapsed={collapsedPane === index}
                onDragStart={() => {
                  start.current = visualSizes(paneSizes);
                }}
                onDrag={(delta) => resize(index - 1, delta)}
                onDragEnd={() => {
                  start.current = [];
                }}
                onReset={() => dispatch({ type: "layout", patch: { paneSizes: panes.map(() => 1 / panes.length), collapsedPane: null } })}
                onCollapseLeft={() => toggleCollapsed(index - 1)}
                onCollapseRight={() => toggleCollapsed(index)}
              />
            ) : null}
            <div
              id={`pane-slot-${index}`}
              aria-hidden={collapsed || undefined}
              inert={collapsed ? true : undefined}
              style={collapsed ? undefined : { flex: `${size / visible} 1 0%` }}
              className={cn("min-h-0 min-w-0", collapsed && "hidden")}
            >
              <Pane index={index} />
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
