import { Dialog } from "./Dialog";
import { FolderRules } from "../Modules/FolderRules/FolderRules";
import { useExplorer } from "../../lib/explorer-store";

/** Watched folders and the rules that run when a file lands in one. */
export function FolderRulesDialog() {
  const { state, dispatch } = useExplorer();
  const open = state.folderRulesOpen;
  const close = () => dispatch({ type: "folderRules", open: false });

  return (
    <Dialog
      id="folder-rules-dialog"
      title="Folder Rules"
      ariaLabel="Folder Rules"
      open={open}
      onClose={close}
      panelClassName="h-[min(52rem,92vh)] w-[min(76rem,94vw)] max-w-none"
      bodyClassName="flex flex-col overflow-hidden p-0"
    >
      <FolderRules />
    </Dialog>
  );
}
