import { Dialog } from "./Dialog";
import { DeepSearch } from "../Modules/DeepSearch/DeepSearch";
import { useExplorer } from "../../lib/explorer-store";
import { useExplorerActions } from "../../lib/explorer-actions";

/** Computer-wide Deep Search. Ctrl+Shift+F opens it. */
export function DeepSearchDialog() {
  const { state, dispatch } = useExplorer();
  const actions = useExplorerActions();
  const open = state.deepSearchOpen;
  const close = () => dispatch({ type: "deepSearch", open: false });

  return (
    <Dialog
      id="deep-search-dialog"
      title="Deep Search"
      ariaLabel="Deep Search"
      open={open}
      onClose={close}
      panelClassName="h-[min(40rem,85vh)] max-w-5xl"
      bodyClassName="flex flex-col overflow-hidden p-0"
    >
      <DeepSearch
        heading={false}
        autoFocusQuery
        onNavigate={(folder, select) => {
          const pane = state.session.activePane;
          close();
          actions.openFolder(pane, folder, select ?? null);
        }}
      />
    </Dialog>
  );
}
