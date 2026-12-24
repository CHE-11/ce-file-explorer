import assert from "node:assert/strict";
import test from "node:test";
import { canFormatCode, formatCode } from "../src/lib/code-format.ts";

async function formatted(ext, input) {
  assert.ok(canFormatCode(ext));
  const output = await formatCode(input, ext);
  assert.notEqual(output, input);
  assert.equal(await formatCode(output, ext), output, "Formatting twice should give the same result");
  return output;
}

test("JSON keeps duplicate keys, number precision and escaped text", async () => {
  const output = await formatted("json", '{"a":9007199254740993,"a":[1e+09,"a\\\"b"]}');
  assert.equal(output, '{\n  "a": 9007199254740993,\n  "a": [\n    1e+09,\n    "a\\\"b"\n  ]\n}');
  assert.match(await formatted("jsonc", '{"x":1,// note\n"y":2,}'), /\/\/ note\n  "y": 2,/);
});

test("Script formatting respects syntax inside strings, regular expressions and JSX", async () => {
  for (const ext of ["js", "mjs", "cjs", "ts", "mts", "cts"]) {
    const output = await formatted(ext, 'function test(s){return /a{2,3}/.test(s+";{}");}');
    assert.equal(output, 'function test(s) {\n  return /a{2,3}/.test(s + ";{}");\n}');
  }
  for (const ext of ["jsx", "tsx"]) {
    const output = await formatted(ext, "const A=()=>{return <b>Hello {name}!</b>}");
    assert.ok(output.includes("<b>Hello {name}!</b>"));
  }
});

test("SVG, XML and HTML preserve mixed content and whitespace-sensitive regions", async () => {
  const svg = await formatted("svg", '<svg><g><path d="a>b"/><text> a <tspan>b</tspan> </text></g></svg>');
  assert.ok(svg.includes('\n    <path d="a>b"/>\n    <text> a <tspan>b</tspan> </text>'));
  const xml = await formatted("xml", '<x><y xml:space="preserve"><a/><b/></y><z><![CDATA[<a>]]></z></x>');
  assert.ok(xml.includes('<y xml:space="preserve"><a/><b/></y>\n  <z><![CDATA[<a>]]></z>'));
  const html = await formatted("html", '<body><p>Hello <b>world</b>!</p><pre>  a\n b</pre><script>if(a<b){}</script></body>');
  assert.equal(html, '<body>\n  <p>Hello <b>world</b>!</p>\n  <pre>  a\n b</pre>\n  <script>if(a<b){}</script>\n</body>');
});

test("CSS keeps comments, strings, selectors and data URLs intact", async () => {
  const output = await formatted("css", 'a:hover{content:";}";background:url(data:image/png;base64,abc);/* ;} */}');
  assert.equal(output, 'a:hover {\n  content: ";}";\n  background: url(data:image/png;base64,abc);\n  /* ;} */\n}');
});

test("Unsupported and malformed drafts do not produce a replacement", async () => {
  assert.equal(canFormatCode("txt"), false);
  for (const [ext, draft] of [["txt", "test"], ["json", '{"a":}'], ["js", "const ="], ["svg", "<svg></g>"], ["css", ".a{"]]) {
    await assert.rejects(formatCode(draft, ext));
  }
});
