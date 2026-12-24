const scripts = new Set(["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "json", "jsonc"]);
const markup = new Set(["svg", "xml", "html", "htm", "xhtml"]);

export function canFormatCode(ext: string) {
  return scripts.has(ext) || markup.has(ext) || ext === "css";
}

export async function formatCode(source: string, ext: string) {
  if (!source.trim()) return source;
  if (scripts.has(ext)) return formatScript(source, ext);
  if (markup.has(ext)) return formatMarkup(source, ext === "html" || ext === "htm");
  if (ext === "css") return formatCss(source);
  throw new Error("Unsupported file type.");
}

async function formatScript(source: string, ext: string) {
  // Validate strict JSON without reserializing numbers, escapes or duplicate keys.
  if (ext === "json") JSON.parse(source);
  const ts = (await import("typescript")).default;
  const name = "draft." + (ext === "jsonc" ? "json" : ext);
  let text = source;
  // Give the formatter only the current buffer. Never resolve imports or load a project.
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ allowJs: true, jsx: ts.JsxEmit.Preserve, noLib: true, noResolve: true, types: [], resolveJsonModule: true }),
    getCurrentDirectory: () => "",
    getDefaultLibFileName: () => "",
    getScriptFileNames: () => [name],
    getScriptVersion: () => text === source ? "1" : "2",
    getScriptSnapshot: (file) => file === name ? ts.ScriptSnapshot.fromString(text) : undefined,
    fileExists: (file) => file === name,
    readFile: (file) => file === name ? text : undefined,
  });
  try {
    const error = service.getSyntacticDiagnostics(name)[0];
    if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, " "));
    const file = service.getProgram()!.getSourceFile(name)!;

    // TypeScript preserves single-line blocks. Expand compact code at parsed boundaries first.
    const breaks = new Set<number>();
    function visit(node: import("typescript").Node) {
      const items = ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node) ? node.statements
        : ts.isClassLike(node) || ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node) ? node.members
        : ts.isObjectLiteralExpression(node) ? node.properties
        : ts.isArrayLiteralExpression(node) && name.endsWith(".json") ? node.elements
        : undefined;
      if (items?.length) {
        for (const item of items) {
          const start = item.getStart(file);
          if (item.pos > 0 && !text.slice(item.pos, start).includes("\n")) breaks.add(start);
        }
        if (!ts.isSourceFile(node) && !text.slice(items.end, node.end).includes("\n")) breaks.add(node.end - 1);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    let offset = 0;
    const chunks = [];
    for (const at of [...breaks].sort((a, b) => a - b)) {
      chunks.push(text.slice(offset, at).trimEnd(), "\n");
      offset = at;
    }
    text = chunks.join("") + text.slice(offset);
    const edits = service.getFormattingEditsForDocument(name, {
      ...ts.getDefaultFormatCodeSettings("\n"), indentSize: 2, tabSize: 2, convertTabsToSpaces: true,
    });
    offset = 0;
    chunks.length = 0;
    for (const { span, newText } of edits) {
      chunks.push(text.slice(offset, span.start), newText);
      offset = span.start + span.length;
    }
    return chunks.join("") + text.slice(offset);
  } finally {
    service.dispose();
  }
}

const htmlVoid = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const htmlBlock = new Set(("html head body title meta link style script header footer nav main article section aside div p " +
  "h1 h2 h3 h4 h5 h6 ul ol li dl dt dd figure figcaption table thead tbody tfoot tr th td form fieldset " +
  "blockquote hr pre details summary template noscript svg").split(" "));

function indent(depth: number) {
  if (depth > 128) throw new Error("Too many nested blocks.");
  return "  ".repeat(depth);
}

function formatMarkup(source: string, html: boolean) {
  // Work on the original tags so attributes, namespaces, entities and quoting survive.
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>"'\[]|"[^"]*"|'[^']*')*>|<(\/?)([\w:.-]+)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/iy;
  let pos = 0;
  function children(parent: string, depth: number): string {
    const start = pos;
    const pad = indent(depth);
    const parts: string[] = [];
    let mixed = false;
    while (pos < source.length) {
      tag.lastIndex = pos;
      const match = tag.exec(source);
      if (!match) throw new Error("Invalid or unsupported markup near character " + (pos + 1) + ".");
      const [raw, close, name] = match;
      pos = tag.lastIndex;
      if (!name) {
        if (!raw.trim()) continue;
        if (!raw.startsWith("<") || raw.startsWith("<![CDATA[")) mixed = true;
        parts.push(raw);
        continue;
      }
      const key = html ? name.toLowerCase() : name;
      if (close) {
        if (key !== parent) throw new Error("Unexpected closing tag " + raw);
        if (mixed || !parts.length) return source.slice(start, pos);
        return "\n" + pad + parts.join("\n" + pad) + "\n" + indent(depth - 1) + raw;
      }
      if (html && !htmlBlock.has(key)) mixed = true;
      if (raw.endsWith("/>") || (html && htmlVoid.has(key))) {
        parts.push(raw);
      } else if (html && /^(script|style|textarea|title)$/.test(key)) {
        const end = new RegExp("</" + key + "\\s*>", "ig");
        end.lastIndex = pos;
        if (!end.exec(source)) throw new Error("Missing closing tag for " + key + ".");
        parts.push(source.slice(match.index, end.lastIndex));
        pos = end.lastIndex;
      } else {
        const content = children(key, depth + 1);
        const preserve = /^(pre|text|tspan|textPath)$/.test(key) || /\bxml:space\s*=\s*["']preserve["']/.test(raw);
        parts.push(preserve ? source.slice(match.index, pos) : raw + content);
      }
    }
    if (parent) throw new Error("Missing closing tag for " + parent + ".");
    return mixed ? source : parts.join("\n") + (source.endsWith("\n") ? "\n" : "");
  }
  return children("", 0);
}

function formatCss(source: string) {
  // Skip strings, comments and function arguments (including data URLs) when splitting declarations.
  const tokens = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|[^"'\\(){};\/]+|\/(?!\*)|[(){};]/gy;
  const lines: string[] = [];
  let depth = 0;
  let parens = 0;
  let start = 0;
  while (tokens.lastIndex < source.length) {
    const match = tokens.exec(source);
    if (!match) throw new Error("Unclosed CSS string or comment.");
    const token = match[0];
    if (token === "(") parens++;
    if (token === ")" && --parens < 0) throw new Error("Unexpected closing parenthesis.");
    if (parens || !["{", "}", ";"].includes(token)) continue;
    const part = source.slice(start, match.index).trim();
    start = tokens.lastIndex;
    if (token === "{") {
      lines.push(indent(depth++) + part + " {");
    } else {
      if (part) lines.push(indent(depth) + part.replace(/^([\w-]+):\s*/, "$1: ") + (token === ";" ? ";" : ""));
      if (token === "}") {
        if (!depth) throw new Error("Unexpected closing brace.");
        lines.push(indent(--depth) + "}");
      }
    }
  }
  if (depth || parens) throw new Error("Unclosed CSS block or function.");
  const tail = source.slice(start).trim();
  if (tail) lines.push(tail);
  return lines.join("\n") + (source.endsWith("\n") ? "\n" : "");
}
