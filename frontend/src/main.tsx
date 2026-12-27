import { applyFontWeights, readFontWeights } from "./lib/font-weight";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { applyAppearance, readAppearance } from "./lib/appearance";
import { applyDensity, applyExplorerDensity, applyExplorerRowHeight, applyGroupSpacing, applySidebarDensity, readDensity, readExplorerDensity, readExplorerRowHeight, readGroupSpacing, readSidebarDensity } from "./lib/density";
import { installDevConsole } from "./lib/dev-feedback";
import { applyFontFamily, readFontFamily } from "./lib/font-family";
import { applyExplorerZoom, applySidebarZoom, applyZoom, readExplorerZoom, readSidebarZoom, readZoom } from "./lib/zoom";
import { isDeepSearchWindow } from "./lib/app-client";
import { ExplorerPage } from "./pages/Explorer.page";
import "./index.css";

const DeepSearchPage = lazy(() => import("./pages/DeepSearch.page").then((module) => ({ default: module.DeepSearchPage })));

if (import.meta.env.DEV) {
  installDevConsole();
}

const appearance = readAppearance();
applyAppearance(appearance.theme, appearance.colorMode);
applyDensity(readDensity());
applyExplorerDensity(readExplorerDensity());
applyExplorerRowHeight(readExplorerRowHeight());
applySidebarDensity(readSidebarDensity());
applyGroupSpacing(readGroupSpacing());
applyZoom(readZoom());
applyExplorerZoom(readExplorerZoom());
applySidebarZoom(readSidebarZoom());
applyFontWeights(readFontWeights());
applyFontFamily(readFontFamily());
installNoInputSuggestions();
window.addEventListener("contextmenu", (event) => {
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) {
    event.preventDefault();
  }
});

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element is missing");
}

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={null}>{isDeepSearchWindow() ? <DeepSearchPage /> : <ExplorerPage />}</Suspense>
  </StrictMode>,
);

const SUGGESTION_SKIP = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

function installNoInputSuggestions() {
  const silence = (node: Node) => {
    if (!(node instanceof Element)) {
      return;
    }
    const fields: Element[] = [];
    if (node.matches("input, textarea, form")) {
      fields.push(node);
    }
    fields.push(...node.querySelectorAll("input, textarea, form"));
    for (const field of fields) {
      if (field instanceof HTMLFormElement) {
        field.autocomplete = "off";
        continue;
      }
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
        continue;
      }
      if (field instanceof HTMLInputElement && SUGGESTION_SKIP.has(field.type)) {
        continue;
      }
      field.autocomplete = "off";
      field.spellcheck = false;
      field.autocapitalize = "off";
      field.setAttribute("autocorrect", "off");
    }
  };

  silence(document.documentElement);
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach(silence);
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}
