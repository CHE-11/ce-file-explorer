import { WrapText } from "lucide-react";
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import type { FsEntry, TextEncoding } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { toggleComments } from "../../lib/code-comments";
import { commentSyntax, createLineTokenizer, supportsHighlight } from "../../lib/highlight";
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
  extension: string;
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

const HighlightedDraft = memo(function HighlightedDraft({ draft, extension }: { draft: string; extension: string }) {
  const lines = useMemo(() => draft.split("\n"), [draft]);
  const tokenize = createLineTokenizer(extension);
  return lines.map((line, idx) => (
    <span id={`quick-look-highlight-line-${idx}`} key={idx}>
      {tokenize(line || " ").map((span, sIdx) =>
        span.cls ? (
          <span id={`quick-look-highlight-${idx}-${sIdx}`} key={sIdx} className={span.cls}>
            {span.text === " " && !line ? "" : span.text}
          </span>
        ) : (
          span.text === " " && !line ? "" : span.text
        ),
      )}
      {idx < lines.length - 1 ? "\n" : ""}
    </span>
  ));
});

export function QuickLookEditor({ draft, locked, wrap, extension, onChange }: Props) {
  const gutter = useRef<HTMLPreElement>(null);
  const highlight = useRef<HTMLPreElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const colored = supportsHighlight(extension);
  const comments = !locked && commentSyntax(extension);

  const syncScroll = () => {
    if (!input.current) return;
    if (gutter.current) gutter.current.scrollTop = input.current.scrollTop;
    if (highlight.current) {
      highlight.current.scrollTop = input.current.scrollTop;
      highlight.current.scrollLeft = input.current.scrollLeft;
    }
  };

  useLayoutEffect(() => {
    syncScroll();
  }, [wrap, draft, colored]);

  return (
    <div id="quick-look-editor" className="relative flex h-full w-full font-mono text-xs leading-5 text-zinc-200">
      <pre id="quick-look-numbers" ref={gutter} aria-hidden="true"
        className={cn("pointer-events-none m-0 shrink-0 overflow-hidden pt-4 pb-12 font-mono text-zinc-600 select-none",
          wrap ? "absolute inset-0 border-l border-transparent pr-4 pl-20 whitespace-pre-wrap [overflow-wrap:anywhere] [scrollbar-gutter:stable]! [tab-size:4]" : "w-16 pr-3 text-right")}>
        <LineNumbers draft={draft} wrap={wrap} />
      </pre>
      <div id="quick-look-editor-pane" className={cn("relative min-w-0 flex-1", wrap && "ml-16")}>
        {colored && (
          <pre id="quick-look-highlight" ref={highlight} aria-hidden="true"
            className={cn("pointer-events-none absolute inset-0 m-0 overflow-hidden border-l border-transparent p-4 font-mono text-xs leading-5 text-zinc-200 [tab-size:4]",
              wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere] [scrollbar-gutter:stable]!" : "whitespace-pre")}>
            <HighlightedDraft draft={draft} extension={extension} />
          </pre>
        )}
        <textarea id="quick-look-input" ref={input} aria-label="File contents" spellCheck={false} autoCorrect="off"
          aria-keyshortcuts={comments ? "Control+/" : undefined}
          autoCapitalize="off" wrap={wrap ? "soft" : "off"} readOnly={locked} value={draft}
          className={cn("relative h-full w-full resize-none overflow-auto border-l border-zinc-800 bg-transparent p-4 font-mono text-xs leading-5 outline-none select-text [tab-size:4]",
            wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere] [scrollbar-gutter:stable]!" : "whitespace-pre",
            colored && "quick-look-highlighting text-transparent caret-zinc-100")}
          onScroll={syncScroll}
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (comments && event.ctrlKey && !event.altKey && !event.metaKey && !event.nativeEvent.isComposing &&
              (event.key === "/" || (event.code === "Slash" && !event.shiftKey))) {
              event.preventDefault();
              event.stopPropagation();
              if (event.repeat) return;
              const area = event.currentTarget;
              const { value, selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = area;
              const edit = toggleComments(value, selectionStart, selectionEnd, comments);
              if (!edit || edit.replacement === value.slice(edit.from, edit.to)) return;
              area.setSelectionRange(edit.from, edit.to);
              // Apply every line as one native undo step, just like Format.
              const applied = document.execCommand(edit.replacement ? "insertText" : "delete", false, edit.replacement);
              if (applied) area.setSelectionRange(edit.selectionStart, edit.selectionEnd, selectionDirection);
              else area.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
              area.scrollTop = scrollTop;
              area.scrollLeft = scrollLeft;
              return;
            }
            if (event.key === "Tab" && !event.shiftKey && !locked) {
              event.preventDefault();
              // WebView2 keeps insertText in the native undo history.
              document.execCommand("insertText", false, "\t");
            }
          }}
        />
      </div>
    </div>
  );
}
