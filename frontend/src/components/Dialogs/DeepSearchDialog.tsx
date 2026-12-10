import { ExternalLink } from "lucide-react";
import { useRef } from "react";
import { Dialog } from "./Dialog";
import { Button } from "../Button";
import { DeepSearch } from "../Modules/DeepSearch/DeepSearch";
import { openDeepSearchWindow } from "../../lib/app-client";
import { useExplorer } from "../../lib/explorer-store";
import { useExplorerActions } from "../../lib/explorer-actions";
import { messageOf } from "../../lib/message";

/** Computer-wide Deep Search. Ctrl+Shift+F opens it. */
export function DeepSearchDialog() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const query = useRef("");
  const open = state.deepSearchOpen;
  const close = () => {
    query.current = "";
    dispatch({ type: "deepSearch", open: false });
  };

  const popOut = () => {
    void openDeepSearchWindow(query.current)
      .then(close)
      .catch((caught) => actions.notify(messageOf(caught), "error"));
  };

  return (
    <Dialog
      id="deep-search-dialog"
      title="Deep Search"
      ariaLabel="Deep Search"
      open={open}
      onClose={close}
      panelClassName="h-[min(56rem,90vh)] max-w-[min(90rem,95vw)]"
      bodyClassName="flex flex-col overflow-hidden p-0"
      headerActions={
        <Button id="deep-search-dialog-pop-out" size="sm" variant="ghost" title="Open Deep Search in its own window" onClick={popOut}>
          <ExternalLink id="deep-search-dialog-pop-out-icon" className="size-4" aria-hidden="true" />
          Open as window
        </Button>
      }
    >
      <DeepSearch
        heading={false}
        autoFocusQuery
        onQueryChange={(next) => {
          query.current = next;
        }}
        onNavigate={(folder, select) => {
          const pane = state.session.activePane;
          close();
          actions.openFolder(pane, folder, select ?? null);
        }}
      />
    </Dialog>
  );
}
