import assert from "node:assert/strict";
import test from "node:test";
import { toggleComments } from "../src/lib/code-comments.ts";
import { commentSyntax, createLineTokenizer } from "../src/lib/highlight.ts";

function toggle(ext, text, start, end = start) {
  const edit = toggleComments(text, start, end, commentSyntax(ext));
  return [
    text.slice(0, edit.from) + edit.replacement + text.slice(edit.to),
    edit.selectionStart,
    edit.selectionEnd,
  ];
}

test("Ctrl+/ toggles the current line with the language's own comment syntax", () => {
  for (const [ext, expected] of [
    ["SQL", "-- code"], ["pgsql", "-- code"], ["py", "# code"], ["pyw", "# code"],
    ["sh", "# code"], ["yaml", "# code"], ["ps1", "# code"], ["rb", "# code"],
    ["ts", "// code"], ["js", "// code"], ["cpp", "// code"], ["cs", "// code"],
    ["rs", "// code"], ["go", "// code"], ["java", "// code"], ["cmd", "REM code"],
    ["lua", "-- code"], ["css", "/* code */"], ["html", "<!-- code -->"],
  ]) {
    const original = ["first\n  code\nlast", 10, 10];
    const changed = toggle(ext, ...original);
    assert.equal(changed[0], "first\n  " + expected + "\nlast", ext);
    assert.deepEqual(toggle(ext, ...changed), original, ext);
    const spans = createLineTokenizer(ext)(expected);
    assert.equal(spans.length, 1, ext);
    assert.ok(spans[0].cls, ext);
  }
  for (const ext of ["json", "txt", "unknown"]) assert.equal(commentSyntax(ext), undefined);
});

test("partial selection skips blank lines and excludes a final column-zero endpoint", () => {
  const original = ["  x = 1\n\n    y = 2\nz = 3", 4, 19];
  const changed = toggle("py", ...original);
  assert.deepEqual(changed, ["  # x = 1\n\n    # y = 2\nz = 3", 6, 23]);
  assert.deepEqual(toggle("py", ...changed), original);
});

test("mixed lines, empty lines and unspaced comments are reversible", () => {
  const original = ["// old\nnew", 0, 10];
  const changed = toggle("ts", ...original);
  assert.equal(changed[0], "// // old\n// new");
  assert.deepEqual(toggle("ts", ...changed), original);
  assert.deepEqual(toggle("sql", "--query", 1), ["query", 0, 0]);
  assert.deepEqual(toggle("py", "x\n", 2), ["x\n# ", 4, 4]);
  assert.deepEqual(toggle("py", "# ", 2), ["", 0, 0]);
  assert.equal(toggleComments("/* old */\nx", 0, 11, commentSyntax("css")), null);
});
