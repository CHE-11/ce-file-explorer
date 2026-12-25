import { tokenizeLine } from "../frontend/src/lib/highlight.ts";

const ps = tokenizeLine("function Get-Thing { $x = 1 }", "ps1");
const bat = tokenizeLine("echo %PATH%", "bat");
const py = tokenizeLine("def greet(name):", "py");
console.log(JSON.stringify({ ps, bat, py }));
if (!ps.some((span) => span.text === "$x" && span.cls === "text-violet-300")) {
  throw new Error("ps1 var missing");
}
if (!bat.some((span) => span.text === "%PATH%" && span.cls === "text-violet-300")) {
  throw new Error("bat var missing");
}
