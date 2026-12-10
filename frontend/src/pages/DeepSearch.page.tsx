import { FolderSearch, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { DeepSearchWindowSeed } from "../../../types/app";
import { DeepSearch } from "../components/Modules/DeepSearch/DeepSearch";
import { WindowTitleBar } from "../components/WindowTitleBar";
import { appSettings, deepSearchWindowSeed, revealPath, showInExplorerWindow, themeCss } from "../lib/app-client";
import { applyUserThemeCss } from "../lib/appearance";
import { messageOf } from "../lib/message";
import { applySharedAppearance } from "../lib/shared-appearance";

const TITLE = "Deep Search - ce-file-explorer";

/** Deep Search in its own window. Showing a result hands it to the explorer window that opened this one. */
export function DeepSearchPage() {
  const [seed, setSeed] = useState<DeepSearchWindowSeed | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = TITLE;
    let cancelled = false;
    void (async () => {
      try {
        const [settings, seeded] = await Promise.all([appSettings(), deepSearchWindowSeed().catch(() => null)]);
        if (cancelled) {
          return;
        }
        applySharedAppearance(settings);
        void themeCss()
          .then(applyUserThemeCss)
          .catch(() => undefined);
        setSeed({ query: seeded?.query ?? "", opener: seeded?.opener ?? "main" });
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

  async function navigate(folder: string, select?: string) {
    if (!seed) {
      return;
    }
    try {
      const shown = await showInExplorerWindow(seed.opener, { folder, select: select ?? null });
      if (!shown) {
        await revealPath(select ?? folder);
      }
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  return (
    <main id="deep-search-page" className="flex h-full min-h-0 flex-col bg-zinc-900">
      <WindowTitleBar
        id="deep-search-titlebar"
        title="Deep Search"
        icon={<FolderSearch id="deep-search-titlebar-icon" className="size-4 text-sky-300" aria-hidden="true" />}
      />
      {error ? (
        <p id="deep-search-page-error" className="border-b border-red-900 bg-red-950/40 px-4 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}
      {seed ? (
        <DeepSearch heading={false} autoFocusQuery initialQuery={seed.query} onNavigate={(folder, select) => void navigate(folder, select)} />
      ) : (
        <div id="deep-search-page-loading" className="flex flex-1 items-center justify-center gap-2 text-sm text-zinc-400">
          <Loader2 id="deep-search-page-loading-icon" className="size-4 animate-spin" aria-hidden="true" />
          <span id="deep-search-page-loading-text">Loading…</span>
        </div>
      )}
    </main>
  );
}
