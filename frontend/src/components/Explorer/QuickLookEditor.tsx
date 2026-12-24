import { WrapText } from "lucide-react";
import { memo, useLayoutEffect, useRef } from "react";
import type { FsEntry, TextEncoding } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { Button } from "../Button";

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
  wrap: boolean;
  onChange: (text: string) => void;
};

export function WordWrapToggle({ wrap, onToggle }: { wrap: boolean; onToggle: () => void }) {
  return (
    <Button id="quick-look-word-wrap" size="sm" variant={wrap ? "primary" : "outline"}
      className="size-7 p-0" aria-label="Word wrap" aria-pressed={wrap}
      title={wrap ? "Turn off word wrap" : "Turn on word wrap"} onClick={onToggle}>
      <WrapText id="quick-look-word-wrap-icon" className="size-4" />
    </Button>
  );
}

const LineNumbers = memo(function LineNumbers({ draft, wrap }: Pick<Props, "draft" | "wrap">) {
  const lines = draft.split("\n");
  if (!wrap) return lines.map((_, i) => i + 1).join("\n");

  // Mirror soft breaks at the textarea's width, numbering only logical lines.
  return lines.map((line, i) => (
    <div id={`quick-look-number-row-${i}`} key={i} className="invisible relative min-h-5">
      <span id={`quick-look-number-${i}`} className="visible absolute right-full mr-7 whitespace-nowrap">{i + 1}</span>
      {line}
    </div>
  ));
});

export function QuickLookEditor({ draft, locked, wrap, onChange }: Props) {
  const gutter = useRef<HTMLPreElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (gutter.current && input.current) gutter.current.scrollTop = input.current.scrollTop;
  }, [wrap, draft]);

  return (
    <div id="quick-look-editor" className="relative flex h-full w-full font-mono text-xs leading-5 text-zinc-200">
      <pre id="quick-look-numbers" ref={gutter} aria-hidden="true"
        className={cn("pointer-events-none m-0 shrink-0 overflow-hidden pt-4 pb-12 font-mono text-zinc-600 select-none",
          wrap ? "absolute inset-0 border-l border-transparent pr-4 pl-20 whitespace-pre-wrap [overflow-wrap:anywhere] [scrollbar-gutter:stable]! [tab-size:4]" : "w-16 pr-3 text-right")}>
        <LineNumbers draft={draft} wrap={wrap} />
      </pre>
      <textarea id="quick-look-input" ref={input} aria-label="File contents" spellCheck={false} autoCorrect="off"
        autoCapitalize="off" wrap={wrap ? "soft" : "off"} readOnly={locked} value={draft}
        className={cn("h-full min-w-0 flex-1 resize-none overflow-auto border-l border-zinc-800 bg-transparent p-4 font-mono text-xs leading-5 outline-none select-text [tab-size:4]",
          wrap ? "ml-16 whitespace-pre-wrap [overflow-wrap:anywhere] [scrollbar-gutter:stable]!" : "whitespace-pre")}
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
