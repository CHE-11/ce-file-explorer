import assert from "node:assert/strict";
import test from "node:test";
import * as highlight from "../src/lib/highlight.ts";

function styles(line, tokenize) {
  const spans = tokenize(line);
  assert.equal(spans.map((span) => span.text).join(""), line);
  return new Map(spans.map(({ text, cls }) => [text, cls]));
}

test("SQL dialects recognize mixed-case keywords without changing the source", () => {
  for (const ext of ["sql", "PGSQL", "psql", "plpgsql", "mysql", "tsql", "mssql", "plsql", "sqlite"]) {
    assert.ok(highlight.supportsHighlight(ext), ext);
    const tokens = styles("SeLeCt count(*) from logs GROUP by id -- SELECT", (line) => highlight.tokenizeLine(line, ext));
    assert.ok(tokens.get("SeLeCt"), ext);
    assert.equal(tokens.get("GROUP"), tokens.get("SeLeCt"));
    assert.ok(tokens.get("count"));
    assert.ok(tokens.get("-- SELECT"));
  }
});

test("SQL quotes, parameters and casts keep their boundaries", () => {
  const tokens = styles(`select 'it''s -- ok', "from", $1::jsonb where id = 42`, (line) => highlight.tokenizeLine(line, "pgsql"));
  for (const token of ["'it''s -- ok'", '"from"', "$1", "jsonb", "where", "42"]) {
    assert.ok(tokens.get(token), token);
  }
  assert.ok(styles("SELECT ARRAY[1, 2]", (line) => highlight.tokenizeLine(line, "pgsql")).get("1"));
  assert.ok(styles("SELECT [order], @id", (line) => highlight.tokenizeLine(line, "tsql")).get("[order]"));
  assert.ok(styles("select 1 # comment", (line) => highlight.tokenizeLine(line, "mysql")).get("# comment"));
});

test("block comments span lines within one Quick Look document", () => {
  const tokenize = highlight.createLineTokenizer("pgsql");
  const comment = styles("/* start", tokenize).get("/* start");
  assert.ok(comment);
  assert.equal(styles("select", tokenize).get("select"), comment);
  const next = styles("end */ select", tokenize);
  assert.equal(next.get("end */"), comment);
  assert.equal(next.get("select"), highlight.tokenizeLine("SELECT", "sql")[0].cls);
});

test("SQL rules stay out of script and plain text files", () => {
  assert.deepEqual(highlight.tokenizeLine("select -- 1", "txt"), [{ text: "select -- 1" }]);
  const tokens = styles("select -- const // comment", (line) => highlight.tokenizeLine(line, "ts"));
  assert.ok(tokens.has("select -- "));
  assert.ok(tokens.get("const"));
  assert.ok(tokens.get("// comment"));
});

test("Python floor division and hashes in strings do not start comments", () => {
  const tokenize = highlight.createLineTokenizer("py");
  const comment = tokenize("# note")[0].cls;
  assert.ok(comment);
  const tokens = styles('value = 10 // 2 + len("#") # note', tokenize);
  assert.equal(tokens.get("# note"), comment);
  assert.ok(tokens.get("2"));
  assert.notEqual(tokens.get('"#"'), comment);
  const string = tokenize('"""doc')[0].cls;
  assert.notEqual(string, comment);
  assert.equal(tokenize("# inside")[0].cls, string);
  assert.equal(styles('end""" # note', tokenize).get("# note"), comment);
});

test("multiline comments end at the right delimiter and code resumes", () => {
  for (const [ext, open, close] of [
    ["ts", "/*", "*/"], ["rs", "/*", "*/"], ["css", "/*", "*/"], ["html", "<!--", "-->"],
    ["ps1", "<#", "#>"], ["lua", "--[[", "]]"],
  ]) {
    const tokenize = highlight.createLineTokenizer(ext);
    const comment = tokenize(open + " start")[0].cls;
    assert.ok(comment, ext);
    assert.equal(tokenize('inside "quotes"')[0].cls, comment, ext);
    const end = styles(close + " 42", tokenize);
    assert.equal(end.get(close), comment, ext);
    assert.notEqual(end.get("42"), comment, ext);
  }
});
