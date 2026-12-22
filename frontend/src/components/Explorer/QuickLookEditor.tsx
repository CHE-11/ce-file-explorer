import { useRef } from "react";
import type { FsEntry, TextEncoding } from "../../../../types/explorer";

export type EditorDocument = {
  entry: FsEntry;
  original: string;
  draft: string;
  encoding: TextEncoding;
};

export function normalized(text: string) {
  return text.replace(/\r\n?/g, "\n");
}

type Props = {
  draft: string;
  locked: boolean;
  onChange: (text: string) => void;
};

export function QuickLookEditor({ draft, locked, onChange }: Props) {
  const gutter = useRef<HTMLPreElement>(null);
  const count = draft.split("\n").length;
  return (
    <div id="quick-look-editor" className="flex h-full w-full font-mono text-xs leading-5 text-zinc-200">
      <pre id="quick-look-numbers" ref={gutter} aria-hidden="true"
        className="m-0 min-w-12 shrink-0 overflow-hidden border-r border-zinc-800 px-3 pt-4 pb-12 text-right text-zinc-600 select-none">
        {Array.from({ length: count }, (_, i) => i + 1).join("\n")}
      </pre>
      <textarea id="quick-look-input" aria-label="File contents" autoFocus spellCheck={false} autoCorrect="off"
        autoCapitalize="off" wrap="off" readOnly={locked} value={draft}
        className="h-full min-w-0 flex-1 resize-none overflow-auto bg-transparent p-4 font-mono text-xs leading-5 outline-none select-text [tab-size:4]"
        onScroll={(event) => {
          if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop;
        }}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Tab" && !event.shiftKey && !locked) {
            event.preventDefault();
            // WebView2 keeps insertText in the native undo history.
            document.execCommand("insertText", false, "\t");
          }
        }}
      />
    </div>
  );
}
