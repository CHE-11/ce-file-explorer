import { CircleHelp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { downloadUrl, extractMedia, writeNewFile } from "../../lib/fs-client";
import { useExplorerActions } from "../../lib/explorer-actions";
import { useExplorer } from "../../lib/explorer-store";
import { messageOf } from "../../lib/message";
import { downloadName, urlFileStem, withExtension } from "../../lib/paste-text";
import { nameOf } from "../../lib/paths";
import { Dialog } from "./Dialog";

const HELP = {
  download: "Downloads the file or page at this address and saves it with the name above.",
  video: "Saves the video from the page. This uses yt-dlp when it is installed, and names the file from the video title.",
  audio: "Saves only the audio from the page. This uses yt-dlp when it is installed, and names the file from the title.",
} as const;

/** Options for saving a pasted address: a text file, a shortcut, a download, or media from the page. */
export function PasteUrlDialog() {
  const { state, dispatch } = useExplorer();
  const request = state.pasteUrl;
  const close = () => dispatch({ type: "pasteUrl", request: null });
  return request ? <PasteUrlBody key={`${request.folder}|${request.url}`} pane={request.pane} folder={request.folder} url={request.url} onClose={close} /> : null;
}

function PasteUrlBody({ pane, folder, url, onClose }: { pane: number; folder: string; url: string; onClose: () => void }) {
  const { dispatch } = useExplorer();
  const actions = useExplorerActions();
  const [name, setName] = useState(() => urlFileStem(url));
  const [help, setHelp] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    return () => {
      alive.current = false;
    };
  }, []);

  const finish = (created: string, notice: string) => {
    onClose();
    if (created) {
      actions.selectCreated(pane, folder, [created]);
    }
    dispatch({ type: "refresh", folders: [folder] });
    dispatch({ type: "notice", text: notice });
  };

  const run = async (label: string, task: () => Promise<string>, notice: (created: string) => string) => {
    if (status) {
      return;
    }
    setError(null);
    setStatus(label);
    try {
      const created = await task();
      finish(created, notice(created));
    } catch (caught) {
      if (alive.current) {
        setStatus(null);
        setError(messageOf(caught));
      } else {
        dispatch({ type: "notice", text: messageOf(caught), tone: "error" });
      }
    }
  };

  const named = name.trim();

  const saveText = () => {
    if (!named) {
      setError("Enter a file name.");
      return;
    }
    void run("Saving text file…", () => writeNewFile(folder, withExtension(named, ".txt"), url), (created) => `Saved ${nameOf(created)}`);
  };

  const saveShortcut = () => {
    if (!named) {
      setError("Enter a file name.");
      return;
    }
    const body = `[InternetShortcut]\r\nURL=${url}\r\n`;
    void run("Saving URL file…", () => writeNewFile(folder, withExtension(named, ".url"), body), (created) => `Saved ${nameOf(created)}`);
  };

  const saveDownload = () => {
    if (!named) {
      setError("Enter a file name.");
      return;
    }
    void run("Downloading…", () => downloadUrl(folder, downloadName(named, url), url), (created) => `Saved ${nameOf(created)}`);
  };

  const saveMedia = (audio: boolean) => {
    void run(
      audio ? "Extracting audio…" : "Extracting video…",
      () => extractMedia(folder, url, audio),
      (created) => (created ? `Saved ${nameOf(created)}` : audio ? "Saved the audio." : "Saved the video."),
    );
  };

  return (
    <Dialog
      id="paste-url-dialog"
      title="Paste address"
      open
      onClose={onClose}
      panelClassName="max-w-sm"
      bodyClassName="flex flex-col gap-3"
      headerActions={
        <button id="paste-url-close" type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
          <X id="paste-url-close-icon" className="size-4" />
        </button>
      }
    >
      <label id="paste-url-name-label" htmlFor="paste-url-name" className="flex flex-col gap-1 text-xs text-zinc-400">
        File name
        <span id="paste-url-name-wrap" className="relative block">
          <input
            id="paste-url-name"
            value={name}
            autoFocus
            spellCheck={false}
            disabled={status !== null}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            className="h-8 w-full rounded-md border border-sky-600 bg-black px-2 pr-8 font-mono text-sm text-zinc-100 outline-none focus:border-sky-400 disabled:opacity-60"
          />
          {name && status === null ? (
            <button id="paste-url-name-clear" type="button" aria-label="Clear file name" onClick={() => setName("")} className="absolute top-1 right-1 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
              <X id="paste-url-name-clear-icon" className="size-3.5" />
            </button>
          ) : null}
        </span>
      </label>
      <div id="paste-url-options" className="flex flex-col">
        <OptionRow id="paste-url-text" label="Text file (link as content)" disabled={status !== null} onPick={saveText} />
        <OptionRow id="paste-url-shortcut" label="URL file" disabled={status !== null} onPick={saveShortcut} />
        <OptionRow id="paste-url-download" label="Download as file" help={HELP.download} helpOpen={help === HELP.download} disabled={status !== null} onPick={saveDownload} onHelp={() => setHelp((current) => (current === HELP.download ? null : HELP.download))} />
      </div>
      <div id="paste-url-auto" className="flex flex-col gap-1">
        <p id="paste-url-auto-label" className="text-xs text-zinc-500">
          Automatic naming
        </p>
        <OptionRow id="paste-url-video" label="Extract Video from page" help={HELP.video} helpOpen={help === HELP.video} disabled={status !== null} onPick={() => saveMedia(false)} onHelp={() => setHelp((current) => (current === HELP.video ? null : HELP.video))} />
        <OptionRow id="paste-url-audio" label="Extract Audio from page" help={HELP.audio} helpOpen={help === HELP.audio} disabled={status !== null} onPick={() => saveMedia(true)} onHelp={() => setHelp((current) => (current === HELP.audio ? null : HELP.audio))} />
      </div>
      {help ? (
        <p id="paste-url-help" className="text-xs leading-5 text-zinc-400">
          {help}
        </p>
      ) : null}
      {status ? (
        <p id="paste-url-status" className="text-xs text-sky-300">
          {status}
        </p>
      ) : null}
      {error ? (
        <p id="paste-url-error" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}

function OptionRow({
  id,
  label,
  help,
  helpOpen,
  disabled,
  onPick,
  onHelp,
}: {
  id: string;
  label: string;
  help?: string;
  helpOpen?: boolean;
  disabled?: boolean;
  onPick: () => void;
  onHelp?: () => void;
}) {
  return (
    <div id={id} className="flex items-center rounded-md hover:bg-zinc-800">
      <button id={`${id}-pick`} type="button" disabled={disabled} onClick={onPick} className="min-w-0 flex-1 px-2 py-2 text-left text-sm text-zinc-100 disabled:opacity-50">
        {label}
      </button>
      {help && onHelp ? (
        <button
          id={`${id}-help`}
          type="button"
          aria-label={help}
          aria-expanded={helpOpen}
          disabled={disabled}
          onClick={onHelp}
          className="mr-1 rounded-full p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-50"
        >
          <CircleHelp id={`${id}-help-icon`} className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
