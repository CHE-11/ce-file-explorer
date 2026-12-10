import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minimize, Minus, Square, X } from "lucide-react";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

type WindowTitleBarProps = {
  id: string;
  title: string;
  icon?: ReactNode;
};

function onTitleMouseDown(event: MouseEvent<HTMLElement>) {
  if (event.button !== 0) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element) || target.closest("button, a, input, textarea, select")) {
    return;
  }
  event.preventDefault();
  if (event.detail === 2) {
    void getCurrentWindow().toggleMaximize();
    return;
  }
  void getCurrentWindow().startDragging();
}

/** Title bar for a frameless tool window. Drag it to move the window. */
export function WindowTitleBar({ id, title, icon }: WindowTitleBarProps) {
  const [maximized, setMaximized] = useState(false);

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
      id={id}
      className="flex h-9 shrink-0 cursor-default items-stretch border-b border-zinc-800 bg-zinc-900 select-none"
      onMouseDown={onTitleMouseDown}
    >
      <div id={`${id}-brand`} className="flex min-w-0 flex-1 items-center gap-2 pl-3">
        {icon}
        <span id={`${id}-title`} className="truncate text-sm font-medium text-zinc-200">
          {title}
        </span>
        {import.meta.env.DEV ? (
          <span id={`${id}-dev-chip`} className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-300">
            DEV
          </span>
        ) : null}
      </div>
      <div id={`${id}-buttons`} className="flex h-full items-stretch">
        <button
          id={`${id}-minimize`}
          type="button"
          title="Minimize"
          aria-label="Minimize"
          onClick={() => void getCurrentWindow().minimize()}
          className="flex w-11 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <Minus id={`${id}-minimize-icon`} className="size-4" aria-hidden="true" />
        </button>
        <button
          id={`${id}-maximize`}
          type="button"
          title={maximized ? "Restore" : "Maximize"}
          aria-label={maximized ? "Restore" : "Maximize"}
          onClick={() => void getCurrentWindow().toggleMaximize()}
          className="flex w-11 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          {maximized ? (
            <Minimize id={`${id}-maximize-icon`} className="size-3.5" aria-hidden="true" />
          ) : (
            <Square id={`${id}-maximize-icon`} className="size-3.5" aria-hidden="true" />
          )}
        </button>
        <button
          id={`${id}-close`}
          type="button"
          title="Close"
          aria-label="Close"
          onClick={() => void getCurrentWindow().close()}
          className="flex w-11 items-center justify-center text-zinc-400 hover:bg-red-600 hover:text-white"
        >
          <X id={`${id}-close-icon`} className="size-4" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
