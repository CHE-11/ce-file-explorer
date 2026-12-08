import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const setupName = `${name}_${version}_x64-setup.exe`;
const output = join(root, "src-tauri", "target", "release", "bundle", "nsis", setupName);

const signingKey = process.env.TAURI_SIGNING_PRIVATE_KEY || "S:\\_keys_\\ce-file-explorer\\myapp.key";
if (!existsSync(signingKey) && !signingKey.includes("\n")) {
  console.error(`Updater private key was not found at ${signingKey}`);
  process.exit(1);
}
process.env.TAURI_SIGNING_PRIVATE_KEY = signingKey;

const child = spawn("pnpm tauri build --bundles nsis", {
  cwd: root,
  stdio: "inherit",
  shell: true,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  if (code !== 0) {
    process.exit(code ?? 1);
  }

  if (!existsSync(output)) {
    console.error(`Expected the installer at ${output}`);
    process.exit(1);
  }

  console.log(`\nBuilt ${output}`);
});
