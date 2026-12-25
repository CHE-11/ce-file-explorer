import { Square, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../Button";

export type TerminalLine = {
  id: number;
  stream: "stdout" | "stderr" | "system";
  text: string;
};

type Props = {
  command: string;
  running: boolean;
  exitCode: number | null;
  lines: TerminalLine[];
  onStop: () => void;
  onClose: () => void;
  onInput: (text: string) => void;
};

export function QuickLookTerminal({ command, running, exitCode, lines, onStop, onClose, onInput }: Props) {
  const scroller = useRef<HTMLPreElement>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [lines]);

  const status = running ? "Running" : exitCode === null ? "Stopped" : `Exit ${exitCode}`;

  return (
    <section id="quick-look-terminal" aria-label="Run output" className="flex h-52 shrink-0 flex-col border-t border-zinc-800 bg-zinc-950">
      <header id="quick-look-terminal-bar" className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
        <Terminal id="quick-look-terminal-icon" className="size-3.5 text-zinc-400" />
        <span id="quick-look-terminal-title" className="text-xs font-medium text-zinc-200">Terminal</span>
        <span id="quick-look-terminal-status" className="text-xs text-zinc-500">{status}</span>
        <span id="quick-look-terminal-command" title={command} className="min-w-0 flex-1 truncate font-mono text-xs text-zinc-500">{command}</span>
        {running ? (
          <Button id="quick-look-terminal-stop" size="xs" variant="outline" onClick={onStop}>
            <Square id="quick-look-terminal-stop-icon" className="size-3" />
            Stop
          </Button>
        ) : (
          <Button id="quick-look-terminal-close" size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        )}
      </header>
      <pre
        id="quick-look-terminal-output"
        ref={scroller}
        className="m-0 min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap text-zinc-200 select-text"
      >
        {lines.length === 0 ? (
          <span id="quick-look-terminal-empty" className="text-zinc-600">{running ? "Waiting for output…" : "No output."}</span>
        ) : (
          lines.map((line) => (
            <span
              id={`quick-look-terminal-line-${line.id}`}
              key={line.id}
              className={line.stream === "stderr" ? "text-red-300" : line.stream === "system" ? "text-zinc-500" : undefined}
            >
              {line.text}
            </span>
          ))
        )}
      </pre>
      <form
        id="quick-look-terminal-input-form"
        className="flex items-center gap-2 border-t border-zinc-800 px-3 py-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!running || !draft) {
            return;
          }
          onInput(`${draft}\n`);
          setDraft("");
        }}
      >
        <span id="quick-look-terminal-prompt" className="font-mono text-xs text-zinc-500">{">"}</span>
        <input
          id="quick-look-terminal-input"
          value={draft}
          disabled={!running}
          spellCheck={false}
          autoComplete="off"
          aria-label="Program input"
          placeholder={running ? "Type input and press Enter" : "The program has finished"}
          className="h-7 min-w-0 flex-1 bg-transparent font-mono text-xs text-zinc-100 outline-none placeholder:text-zinc-600 disabled:opacity-50"
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
      </form>
    </section>
  );
}
