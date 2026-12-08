import { X } from "lucide-react";
import { useExplorer } from "../../lib/explorer-store";
import { parentPath } from "../../lib/paths";
import { Button } from "../Button";
import { BatchRename } from "../Modules/BatchRename/BatchRename";
import { Dialog } from "./Dialog";

/** Batch Rename for the selected items. Closing it refreshes the folders they came from. */
export function BatchRenameDialog() {
  const { state, dispatch } = useExplorer();
  const paths = state.batchRename;
  const close = () => {
    if (paths) {
      const folders = Array.from(new Set(paths.map((path) => parentPath(path)).filter((folder): folder is string => !!folder)));
      dispatch({ type: "refresh", folders });
    }
    dispatch({ type: "batchRename", paths: null });
  };
  return (
    <Dialog
      id="batch-rename-dialog"
      title="Batch rename"
      open={paths !== null}
      onClose={close}
      panelClassName="h-[80vh] max-w-6xl"
      bodyClassName="flex flex-col p-0 overflow-hidden"
      headerActions={
        <Button id="batch-rename-close" variant="ghost" size="sm" aria-label="Close batch rename" title="Close" onClick={close}>
          <X id="batch-rename-close-icon" className="size-4" aria-hidden="true" />
        </Button>
      }
    >
      {paths ? <BatchRename key={paths.join("|")} initialPaths={paths} /> : null}
    </Dialog>
  );
}
