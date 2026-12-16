import { useExplorer } from "../../lib/explorer-store";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

/** Escape dismisses the dialog without running either action. */
export function ConfirmDialog() {
  const { state, dispatch } = useExplorer();
  const request = state.confirm;
  const close = () => dispatch({ type: "confirm", request: null });
  const accept = () => {
    close();
    request?.onConfirm();
  };
  return (
    <Dialog
      id="confirm-dialog"
      title={request?.title ?? ""}
      open={request !== null}
      onClose={close}
      onEnter={request?.secondaryAction ? undefined : accept}
      panelClassName="max-w-md"
    >
      {request ? (
        <div id="confirm-content" className="flex flex-col gap-3">
          <p id="confirm-message" className="text-sm text-zinc-200">
            {request.message}
          </p>
          {request.detail && request.detail.length > 1 ? (
            <ul id="confirm-detail" className="max-h-40 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-400">
              {request.detail.map((line, index) => (
                <li id={`confirm-detail-${index}`} key={line} className="truncate" title={line}>
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          <div id="confirm-actions" className="flex justify-end gap-2">
            {request.secondaryAction ? (
              <Button
                id="confirm-secondary"
                onClick={() => {
                  close();
                  request.secondaryAction?.onClick();
                }}
              >
                {request.secondaryAction.label}
              </Button>
            ) : (
              <Button id="confirm-cancel" variant="ghost" onClick={close}>
                Cancel
              </Button>
            )}
            <Button id="confirm-accept" variant={request.destructive ? "destructive" : "primary"} autoFocus onClick={accept}>
              {request.confirmLabel}
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
