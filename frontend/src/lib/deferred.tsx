import { lazy, Suspense, useRef, type ComponentType, type ReactNode } from "react";

const loaders: (() => Promise<unknown>)[] = [];

/** A component whose code stays out of the startup bundle. `preloadDeferred` fetches it once the window is idle. */
// `any` is the constraint React.lazy itself uses, so each component keeps its own prop types.
export function deferred<T extends ComponentType<any>>(load: () => Promise<T>) {
  loaders.push(load);
  return lazy(async () => ({ default: await load() }));
}

/** Mounts `children` the first time `when` is true, then leaves them mounted so they keep their state. */
export function Deferred({ when, children }: { when: boolean; children: ReactNode }) {
  const opened = useRef(false);
  opened.current ||= when;
  return opened.current ? <Suspense fallback={null}>{children}</Suspense> : null;
}

/** Loads the deferred code after the first folders are on screen, so opening a dialog does not wait for it. */
export function preloadDeferred() {
  const run = () => {
    for (const load of loaders) {
      void load().catch(() => undefined);
    }
  };
  const timer = window.setTimeout(() => window.requestIdleCallback(run, { timeout: 2000 }), 500);
  return () => window.clearTimeout(timer);
}
