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

const SQL_EXTS = new Set([
  "sql", "pgsql", "psql", "postgres", "postgresql", "plpgsql", "mysql", "mariadb", "tsql", "mssql",
  "plsql", "pls", "pks", "pkb", "sqlite", "sqlite3", "hql", "sparksql", "sqlplus",
]);

const BRACKET_IDENTIFIER_EXTS = new Set(["sql", "tsql", "mssql", "sqlite", "sqlite3"]);

const SQL_KEYWORDS = new Set(`
  add all alter analyze and any apply array as asc auto_increment begin between by cascade case cast check
  collate column comment commit conflict constraint copy create cross current current_date current_time
  current_timestamp cursor database declare default delete desc distinct do drop duplicate else elsif elseif
  end except exception exclude excluded exec execute exists explain extension false fetch filter first for
  foreign from full function generated go grant group having identity if ignore ilike immutable in include
  index inner insert intersect into is join key language last lateral left like limit loop matched materialized
  merge natural next not nothing null nulls of offset on only or order outer over partition perform pragma
  primary procedure query raise range recursive references replace restrict return returning returns revoke
  right rollback row rows schema select sequence set some stable table temp temporary then to top transaction
  trigger true truncate type union unique update use using vacuum values view when where while window with
`.trim().split(/\s+/));

const SQL_TYPES = new Set(`
  bigint bigserial binary bit blob bool boolean bytea char clob date datetime datetime2 decimal double float
  int int2 int4 int8 integer interval json jsonb money nchar number numeric nvarchar precision real serial
  smallint text time timestamp timestamptz tinyint uniqueidentifier uuid varbinary varchar varchar2 xml
`.trim().split(/\s+/));

const JS_EXTS = new Set(["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]);
const BATCH_EXTS = new Set(["bat", "cmd"]);

type Block = [string, string];
export type CommentSyntax = { line: string; block?: Block } | { line?: undefined; block: Block };

// The editor shortcut and the highlighter must agree on comment delimiters.
const comments = new Map<string, CommentSyntax>();
function registerComments(extensions: Iterable<string>, syntax: CommentSyntax) {
  for (const ext of extensions) comments.set(ext, syntax);
}

registerComments(SQL_EXTS, { line: "--", block: ["/*", "*/"] });
registerComments([...JS_EXTS, "rs", "go", "java", "kt", "kts", "c", "h", "cc", "cpp", "cxx", "hpp", "cs",
  "scss", "jsonc", "php", "swift", "dart", "scala"], { line: "//", block: ["/*", "*/"] });
registerComments(["py", "pyw", "sh", "bash", "zsh", "yaml", "yml", "toml", "rb", "r", "pl"], { line: "#" });
registerComments(["ps1", "psm1", "psd1"], { line: "#", block: ["<#", "#>"] });
registerComments(["lua"], { line: "--", block: ["--[[", "]]"] });
registerComments(["css"], { block: ["/*", "*/"] });
registerComments(["html", "htm", "xml", "svg"], { block: ["<!--", "-->"] });
registerComments(BATCH_EXTS, { line: "REM" });

export function commentSyntax(ext: string) {
  return comments.get(ext.toLowerCase());
}

export function supportsHighlight(ext: string) {
  return ext.toLowerCase() === "json" || !!commentSyntax(ext);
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

type TokenState = { blockComment?: boolean; stringDelimiter?: string };

/** Use one tokenizer per document, processing lines in source order. */
export function createLineTokenizer(ext: string) {
  const state: TokenState = {};
  return (line: string) => tokenizeLine(line, ext, state);
}

export function tokenizeLine(line: string, ext: string, state: TokenState = {}): TokenSpan[] {
  const lowerExt = ext.toLowerCase();
  if (!supportsHighlight(lowerExt) || !line) {
    return [{ text: line }];
  }

  const sql = SQL_EXTS.has(lowerExt);
  const mysql = lowerExt === "mysql" || lowerExt === "mariadb";
  const syntax = commentSyntax(lowerExt);
  const block = syntax?.block;
  const python = lowerExt === "py" || lowerExt === "pyw";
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

    // Python docstrings and JavaScript templates can contain comment markers.
    const triple = python && (ch === '"' || ch === "'") && line.startsWith(ch.repeat(3), i);
    const delimiter = state.stringDelimiter ?? (triple ? ch.repeat(3) : ch === "`" && JS_EXTS.has(lowerExt) ? ch : "");
    if (!state.blockComment && delimiter) {
      let j = state.stringDelimiter ? i : i + delimiter.length;
      while (j < line.length && !line.startsWith(delimiter, j)) j += line[j] === "\\" ? 2 : 1;
      state.stringDelimiter = j >= line.length ? delimiter : undefined;
      if (!state.stringDelimiter) j += delimiter.length;
      push(line.slice(i, j), "text-emerald-300");
      i = j;
      continue;
    }

    if (block && (state.blockComment || line.startsWith(block[0], i))) {
      const end = line.indexOf(block[1], state.blockComment ? i : i + block[0].length);
      state.blockComment = end === -1;
      const next = state.blockComment ? line.length : end + block[1].length;
      push(line.slice(i, next), "text-zinc-500 italic");
      i = next;
      continue;
    }
    if ((!batch && syntax?.line && line.startsWith(syntax.line, i)) || ((mysql || lowerExt === "php") && ch === "#")) {
      push(line.slice(i), "text-zinc-500 italic");
      break;
    }

    // Strings and quoted identifiers
    if (ch === '"' || ch === "'" || ch === "`" || (ch === "[" && BRACKET_IDENTIFIER_EXTS.has(lowerExt))) {
      const quote = ch === "[" ? "]" : ch;
      const backslashEscapes = !sql || mysql || (ch === "'" && line[i - 1]?.toLowerCase() === "e");
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\" && backslashEscapes && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          if (sql && line[j + 1] === quote) {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      push(line.slice(i, j), "text-emerald-300");
      i = j;
      continue;
    }

    // SQL parameters, excluding PostgreSQL's :: cast operator.
    if (sql && (ch === "$" || ch === "@" || (ch === ":" && line[i - 1] !== ":"))) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j += 1;
      if (j > i + 1) {
        push(line.slice(i, j), "text-violet-300");
        i = j;
        continue;
      }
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
      if (sql) {
        const name = word.toLowerCase();
        if (SQL_KEYWORDS.has(name)) push(word, "text-sky-400");
        else if (SQL_TYPES.has(name) || line[j] === "(") push(word, "text-violet-300");
        else push(word);
      } else if (isKeyword(word, lowerExt)) {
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
