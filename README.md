# ce-file-explorer

A Windows file explorer in the style of OneCommander. It is a Tauri 2 desktop app: a React interface in a webview, with file and shell work done in Rust through the Windows shell.

## What it does

- One, two, or three panes, each with its own tabs. Tabs can be shift-selected and closed as a range.
- Details and thumbnail views, with a file-view designer for columns, widths, and row height.
- A preview beside the single pane, or along the bottom of each pane when the window is split.
- A sidebar of drives and groups of folder aliases. This PC and the Recycle Bin are aliases you add to a group, not fixed rows.
- Drag and drop between panes, onto the sidebar, out to other apps, and in from other apps. Copy, move, and delete go through the Windows shell.
- Paste of files, screenshots, plain text, and addresses into the open folder.
- Path bar with breadcrumbs, segment menus, and `%NAME%` folders such as `%APPDATA%` and `%RecycleBin%`.
- New files and folders from the path bar, including file templates stored as real files.
- Deep Search in a pane tab, batch rename for the selection, a Recycle Bin view, and folder sizes.
- Custom right-click menus, and the option to register as the default explorer.

## Layout

| Path | Role |
| --- | --- |
| `frontend/` | React 19, TypeScript, Tailwind 4, Vite 8. The `@` alias is `frontend/src`. |
| `src-tauri/` | Rust 2024 and Tauri 2. Commands are registered in `src-tauri/src/lib.rs`. File system and shell commands live in `src-tauri/src/fs/`. |
| `types/` | Shared IPC types (`app`, `explorer`, `storage`, `deep-search`, `rename`). |
| `frontend/src/lib/*-client.ts` | The only frontend code that calls `invoke`. Components use these wrappers. |

## Settings

Two files share the settings folder:

- `ce-file-explorer.json` is the portable file: appearance, explorer options, alias groups, and context menus.
- `settings.json` is local to the machine. It also stores the explorer session (panes, tabs, and widths) under `explorerSession`.

A new build must open files the user already has. Missing keys take the current default. The next save writes the current shape.

## Run

Package manager is pnpm. From the repo root:

```bash
pnpm install
pnpm tauri dev
```

`pnpm tauri dev` is the **Run Dev** task. It starts Vite on `http://localhost:1427` and opens the native window. `pnpm dev` only starts Vite. The webview URL is not a usable app: Tauri APIs exist only inside the native window.

## Rust build storage

The Windows executable links `ce_file_explorer_lib` as an `rlib`. For other desktop
projects, check for mobile or native library consumers before removing `staticlib`
and `cdylib`. Restore those crate types if adding such consumers.

The dev profile in `src-tauri/Cargo.toml` keeps line numbers for application
backtraces, omits dependency debug symbols and leaves incremental builds enabled
by default. For full local variable inspection, set dev `debug = 2` temporarily.
Remove the package override too if you need to step through dependencies.

Before changing profiles, allow space for old and new artifacts to coexist.
From the repository root, check the paths and preview debug cleanup with

```powershell
cargo metadata --no-deps --format-version 1 --manifest-path src-tauri/Cargo.toml |
  ConvertFrom-Json | Select-Object target_directory, build_directory
cargo clean --dry-run --profile dev --manifest-path src-tauri/Cargo.toml
```

Only remove debug artifacts once the paths are confirmed private to the project,
all builds and dev sessions have stopped, and you accept a cold rebuild.
Keep the release bundle intact. Build and publish scripts expect installers in
`src-tauri/target/release/bundle/nsis`. Compare equivalent fresh builds using
allocated disk space because Cargo can hard-link outputs under multiple names.

In the Windows 1.0.31 development build, the executable, executable PDB and
Rust library together went from 801 MiB to 188 MiB compared with the existing
outputs. The two-job rebuild took 9m 02s. The old 1.33 GiB static library
remained on disk and was no longer rebuilt. These are logical output sizes,
not a measurement of free space recovered or incremental build speed.

## Build and update

```bash
pnpm version:bump
pnpm build:exe
pnpm publish:exe
```

`build:exe` produces an NSIS installer and a signed updater artifact. The private key stays outside the repo. The script uses `TAURI_SIGNING_PRIVATE_KEY` when that variable is unset. The matching public key is in `src-tauri/tauri.conf.json`.

`publish:exe` uploads the installer and `latest.json` to the GitHub release for the current version. Installed builds check that manifest on startup and from **Check for updates** in Settings.
