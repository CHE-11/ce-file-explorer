import type { CommentSyntax } from "./highlight";

/** Compute one textarea replacement, keeping selection offsets in the original code. */
export function toggleComments(text: string, start: number, end: number, syntax: CommentSyntax) {
  const from = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  // Selecting up to column zero does not include that next line.
  const newline = text.indexOf("\n", end > start ? end - 1 : end);
  const to = newline < 0 ? text.length : newline;
  const lines = text.slice(from, to).split("\n");
  const [open, close] = syntax.line !== undefined ? [syntax.line, ""] : syntax.block;
  const rows = lines.map((line) => {
    const body = line.trimStart();
    const indent = line.length - body.length;
    const prefix = open === "REM" ? /^(@?rem(?=\s|$)|::)/i.exec(body)?.[0] : open;
    const commented = !!prefix && body.startsWith(prefix) && body.trimEnd().endsWith(close);
    return { line, body, indent, prefix: commented ? prefix : undefined };
  });
  const remove = rows.every((row) => row.prefix || (!row.body && rows.length > 1));
  // CSS and HTML comments cannot be nested.
  if (close && !remove && rows.some(({ body }) => body.includes(close) || body.includes(open))) return null;

  let offset = from;
  let selectionStart = start;
  let selectionEnd = end;
  function adjust(at: number, removed: number, added: number) {
    const delta = (pos: number) => pos < at ? 0 : added - Math.min(pos - at, removed);
    selectionStart += delta(start);
    selectionEnd += delta(end);
  }

  const replacement = rows.map(({ line, body, indent, prefix }) => {
    const at = offset + indent;
    offset += line.length + 1;
    if (!body && rows.length > 1) return line;
    if (!remove || !prefix) {
      adjust(at, 0, open.length + 1);
      // Keep a caret at end of line inside the closing delimiter.
      if (close) adjust(at + body.length + 1, 0, close.length + 1);
      return line.slice(0, indent) + open + " " + body + (close ? " " + close : "");
    }
    const left = prefix.length + Number(body[prefix.length] === " ");
    adjust(at, left, 0);
    const end = close ? body.trimEnd().length : body.length;
    let right = end - close.length;
    if (close && right > left && body[right - 1] === " ") right--;
    adjust(at + right, end - right, 0);
    return line.slice(0, indent) + body.slice(left, right) + body.slice(end);
  }).join("\n");
  return { from, to, replacement, selectionStart, selectionEnd };
}
