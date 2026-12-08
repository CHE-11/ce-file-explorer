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

const CODE_EXTS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "go", "java", "kt", "c", "h", "cpp", "hpp", "cs",
  "css", "scss", "html", "htm", "json", "jsonc", "yaml", "yml", "toml", "sh", "bash", "ps1", "sql", "rb", "php", "swift",
]);

export function supportsHighlight(ext: string) {
  return CODE_EXTS.has(ext.toLowerCase());
}

/** Fast single-line syntax tokenizer returning safe React span descriptors. */
export function tokenizeLine(line: string, ext: string): TokenSpan[] {
  const lowerExt = ext.toLowerCase();
  if (!supportsHighlight(lowerExt) || !line) {
    return [{ text: line }];
  }

  const hashComment = lowerExt === "py" || lowerExt === "sh" || lowerExt === "bash" || lowerExt === "ps1" || lowerExt === "yaml" || lowerExt === "yml" || lowerExt === "toml" || lowerExt === "rb";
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
      if (KEYWORDS.has(word)) {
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
