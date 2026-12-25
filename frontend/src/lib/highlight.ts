export type TokenSpan = {
  text: string;
  cls?: string;
};

const KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue", "crate", "def", "default",
  "delete", "do", "elif", "else", "enum", "export", "extends", "false", "finally", "fn", "for", "from", "fun",
  "function", "if", "impl", "import", "in", "interface", "is", "let", "loop", "match", "mod", "mut", "new",
  "none", "null", "or", "pub", "raise", "ref", "return", "self", "Self", "static", "struct", "super", "switch",
  "this", "throw", "trait", "true", "try", "type", "typeof", "undefined", "unsafe", "use", "var", "void",
  "where", "while", "with", "yield", "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "JOIN", "CREATE",
]);

const PYTHON_KEYWORDS = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except",
  "false", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "none", "nonlocal", "not",
  "or", "pass", "raise", "return", "true", "try", "while", "with", "yield",
]);

const JS_KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete",
  "do", "else", "enum", "export", "extends", "false", "finally", "for", "from", "function", "if", "implements",
  "import", "in", "instanceof", "interface", "let", "new", "null", "of", "package", "private", "protected",
  "public", "return", "static", "super", "switch", "this", "throw", "true", "try", "type", "typeof", "undefined",
  "var", "void", "while", "with", "yield",
]);

const PS_KEYWORDS = new Set([
  "begin", "break", "catch", "class", "continue", "data", "do", "dynamicparam", "else", "elseif", "end", "exit",
  "filter", "finally", "for", "foreach", "from", "function", "if", "in", "param", "process", "return", "switch",
  "throw", "trap", "try", "until", "while",
]);

const BATCH_KEYWORDS = new Set([
  "call", "cd", "cls", "copy", "defined", "del", "dir", "do", "echo", "else", "endlocal", "equ", "errorlevel",
  "exist", "exit", "for", "geq", "goto", "gtr", "if", "in", "leq", "lss", "md", "mkdir", "move", "neq", "not",
  "pause", "popd", "pushd", "rd", "rem", "ren", "rename", "rmdir", "set", "setlocal", "shift", "start", "title",
]);

const CODE_EXTS = new Set([
  "ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "rs", "py", "pyw", "go", "java", "kt", "c", "h", "cpp",
  "hpp", "cs", "css", "scss", "html", "htm", "json", "jsonc", "yaml", "yml", "toml", "sh", "bash", "ps1", "sql",
  "rb", "php", "swift", "bat", "cmd",
]);

const HASH_COMMENT_EXTS = new Set(["py", "pyw", "sh", "bash", "ps1", "yaml", "yml", "toml", "rb"]);
const JS_EXTS = new Set(["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]);
const BATCH_EXTS = new Set(["bat", "cmd"]);

export function supportsHighlight(ext: string) {
  return CODE_EXTS.has(ext.toLowerCase());
}

function keywordsFor(ext: string) {
  if (ext === "py" || ext === "pyw") return PYTHON_KEYWORDS;
  if (JS_EXTS.has(ext)) return JS_KEYWORDS;
  if (ext === "ps1") return PS_KEYWORDS;
  if (BATCH_EXTS.has(ext)) return BATCH_KEYWORDS;
  return KEYWORDS;
}

function isKeyword(word: string, ext: string) {
  const keywords = keywordsFor(ext);
  if (ext === "ps1" || BATCH_EXTS.has(ext) || ext === "py" || ext === "pyw") {
    return keywords.has(word.toLowerCase());
  }
  return keywords.has(word);
}

/** Fast single-line syntax tokenizer returning safe React span descriptors. */
export function tokenizeLine(line: string, ext: string): TokenSpan[] {
  const lowerExt = ext.toLowerCase();
  if (!supportsHighlight(lowerExt) || !line) {
    return [{ text: line }];
  }

  const hashComment = HASH_COMMENT_EXTS.has(lowerExt);
  const batch = BATCH_EXTS.has(lowerExt);
  const spans: TokenSpan[] = [];
  let i = 0;

  const push = (text: string, cls?: string) => {
    if (!text) {
      return;
    }
    const last = spans[spans.length - 1];
    if (last && last.cls === cls) {
      last.text += text;
    } else {
      spans.push({ text, cls });
    }
  };

  if (batch) {
    const trimmed = line.trimStart();
    const lead = line.length - trimmed.length;
    if (trimmed.startsWith("::") || /^rem(?:\s|$)/i.test(trimmed) || /^@rem(?:\s|$)/i.test(trimmed)) {
      push(line.slice(0, lead));
      push(line.slice(lead), "text-zinc-500 italic");
      return spans;
    }
  }

  while (i < line.length) {
    const ch = line[i];

    // Comments
    if ((ch === "/" && line[i + 1] === "/") || (hashComment && ch === "#") || (lowerExt === "sql" && ch === "-" && line[i + 1] === "-")) {
      push(line.slice(i), "text-zinc-500 italic");
      break;
    }

    // Strings
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\" && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      push(line.slice(i, j), "text-emerald-300");
      i = j;
      continue;
    }

    // PowerShell variables and batch expansions
    if ((lowerExt === "ps1" && ch === "$") || (batch && ch === "%")) {
      const closer = ch === "%" ? "%" : "";
      let j = i + 1;
      if (ch === "$" && line[j] === "{") {
        j += 1;
        while (j < line.length && line[j] !== "}") j += 1;
        if (line[j] === "}") j += 1;
      } else {
        while (j < line.length && /[A-Za-z0-9_?]/.test(line[j])) j += 1;
        if (closer && line[j] === closer) j += 1;
      }
      push(line.slice(i, j), "text-violet-300");
      i = j;
      continue;
    }

    // Numbers
    if (ch >= "0" && ch <= "9" && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9a-fA-FxXoObB._]/.test(line[j])) {
        j += 1;
      }
      push(line.slice(i, j), "text-amber-300");
      i = j;
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) {
        j += 1;
      }
      const word = line.slice(i, j);
      if (isKeyword(word, lowerExt)) {
        push(word, "text-sky-400");
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        push(word, "text-violet-300");
      } else {
        push(word);
      }
      i = j;
      continue;
    }

    push(ch);
    i += 1;
  }

  return spans;
}
