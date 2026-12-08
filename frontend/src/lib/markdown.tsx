import type { ReactNode } from "react";
import { tokenizeLine } from "./highlight";

function renderInline(text: string, idPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^)]+)\))/g;
  let last = 0;
  let idx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      out.push(text.slice(last, match.index));
    }
    const token = match[0];
    const key = `${idPrefix}-in-${idx++}`;
    if (token.startsWith("`")) {
      out.push(
        <code id={key} key={key} className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[0.9em] text-amber-200">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**")) {
      out.push(
        <strong id={key} key={key} className="font-semibold text-zinc-100">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*")) {
      out.push(
        <em id={key} key={key} className="italic text-zinc-200">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (match[2] && match[3]) {
      out.push(
        <span id={key} key={key} title={match[3]} className="text-sky-400 underline decoration-sky-400/50">
          {match[2]}
        </span>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) {
    out.push(text.slice(last));
  }
  return out;
}

/** Safe, lightweight Markdown-to-React renderer for Quick Look and Preview Panel. */
export function MarkdownView({ idPrefix, source }: { idPrefix: string; source: string }) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const bid = `${idPrefix}-md-${blockIdx++}`;

    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre id={bid} key={bid} className="overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs leading-5 text-zinc-200">
          {codeLines.map((cl, lineNo) => (
            <div id={`${bid}-l-${lineNo}`} key={lineNo}>
              {tokenizeLine(cl, lang || "ts").map((span, sIdx) =>
                span.cls ? (
                  <span id={`${bid}-l-${lineNo}-s-${sIdx}`} key={sIdx} className={span.cls}>
                    {span.text}
                  </span>
                ) : (
                  span.text
                ),
              )}
            </div>
          ))}
        </pre>,
      );
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const cls =
        level === 1
          ? "text-lg font-bold text-zinc-100 border-b border-zinc-800 pb-1"
          : level === 2
            ? "text-base font-semibold text-zinc-100"
            : "text-sm font-semibold text-zinc-200";
      blocks.push(
        <div id={bid} key={bid} className={cls}>
          {renderInline(heading[2], bid)}
        </div>,
      );
      i += 1;
      continue;
    }

    if (/^[-*_]{3,}\s*$/.test(line.trim())) {
      blocks.push(<hr id={bid} key={bid} className="border-zinc-800" />);
      i += 1;
      continue;
    }

    if (line.trim().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote id={bid} key={bid} className="border-l-2 border-sky-500/60 pl-3 text-xs text-zinc-400 italic">
          {renderInline(quoteLines.join(" "), bid)}
        </blockquote>,
      );
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul id={bid} key={bid} className="list-disc space-y-1 pl-5 text-xs text-zinc-300">
          {items.map((item, idx) => (
            <li id={`${bid}-li-${idx}`} key={idx}>
              {renderInline(item, `${bid}-li-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].match(/^#{1,6}\s+/) &&
      !lines[i].trim().startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p id={bid} key={bid} className="text-xs leading-relaxed text-zinc-300">
        {renderInline(para.join(" "), bid)}
      </p>,
    );
  }

  return (
    <div id={`${idPrefix}-markdown`} className="flex flex-col gap-2.5 p-3 select-text">
      {blocks}
    </div>
  );
}
