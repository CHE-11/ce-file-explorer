use std::path::{Path, PathBuf};
use std::process::Command;

use super::transfer::TransferManager;
mod compress;
mod output_parser;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Open,
    Extract,
    Here,
    Folder,
    Test,
    Add,
    SevenZip,
    Zip,
}

fn executable(name: &str) -> Result<PathBuf, String> {
    ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(|root| PathBuf::from(root).join("7-Zip").join(name))
        .find(|path| path.is_absolute() && path.is_file())
        .ok_or_else(|| format!("Cannot find {name}. Install 7-Zip in Program Files."))
}

fn stem(path: &Path) -> String {
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    let clean = name.trim_end_matches(['.', ' ']);
    if clean.is_empty() {
        "Archive".into()
    } else {
        clean.into()
    }
}

// 7-Zip's add command updates an existing archive. Always suggest a new one.
fn output(parent: &Path, base: &str, extension: &str) -> Result<PathBuf, String> {
    for index in 1..=10000 {
        let name = if index == 1 {
            format!("{base}{extension}")
        } else {
            format!("{base} ({index}){extension}")
        };
        let path = parent.join(name);
        if !path.try_exists().map_err(|e| e.to_string())? {
            return Ok(path);
        }
    }
    Err("Cannot find an unused 7-Zip output name.".into())
}

pub fn run(
    action: Action,
    paths: Vec<String>,
    app: Option<&tauri::AppHandle>,
    manager: &TransferManager,
) -> Result<(), String> {
    use Action::*;
    let paths: Vec<_> = paths.iter().map(Path::new).collect();
    let first = *paths.first().ok_or("Select at least one item.")?;
    let adding = matches!(action, Add | SevenZip | Zip);
    for path in &paths {
        if !path.is_absolute() || path.file_name().is_none() || !path.exists() {
            return Err(format!("Invalid or missing item: {}", path.display()));
        }
        if !adding && !path.is_file() {
            return Err("Select archive files only.".into());
        }
    }
    if matches!(action, Open) {
        if paths.len() != 1 {
            return Err("Select one archive to open.".into());
        }
        Command::new(executable("7zFM.exe")?)
            .arg(first)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    if adding {
        let parent = first.parent().ok_or("Missing destination folder.")?;
        let base = if paths.len() > 1 {
            parent
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("Archive")
                .to_owned()
        } else if first.is_dir() {
            first.file_name().unwrap().to_string_lossy().into_owned()
        } else {
            stem(first)
        };
        let extension = if matches!(action, Zip) { ".zip" } else { ".7z" };
        let dest = output(parent, &base, extension)?;
        if !matches!(action, Add) {
            return compress::run(app, manager, &dest, &paths);
        }
        let mut command = Command::new(executable("7zG.exe")?);
        command
            .current_dir(parent)
            .args(["a", "-ad", "--"])
            .arg(dest)
            .args(paths);
        finish(&mut command)?;
    } else {
        let gui = executable("7zG.exe")?;
        // Run sequentially so password and overwrite prompts never compete.
        for path in paths {
            let parent = path.parent().ok_or("Missing archive folder.")?;
            let mut command = Command::new(&gui);
            command.current_dir(parent);
            if matches!(action, Test) {
                command.arg("t");
            } else {
                command.arg("x");
                if matches!(action, Extract) {
                    command.arg("-ad");
                }
                let target = if matches!(action, Here) {
                    parent.to_owned()
                } else {
                    output(parent, &stem(path), "")?
                };
                command.arg(format!("-o{}", target.display()));
            }
            if !finish(command.arg("--").arg(path))? {
                break;
            }
        }
    }
    Ok(())
}

fn finish(command: &mut Command) -> Result<bool, String> {
    let status = command.status().map_err(|e| format!("7-Zip: {e}"))?;
    match status.code() {
        Some(0) => Ok(true),
        Some(255) => Ok(false), // User cancelled.
        Some(1) => Err("7-Zip finished with warnings. Check the output.".into()),
        _ => Err(format!("7-Zip failed ({status}).")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(action: Action, paths: Vec<String>) -> Result<(), String> {
        super::run(action, paths, None, &TransferManager::default())
    }

    #[test]
    fn rejects_invalid_selections_before_launch() {
        assert!(run(Action::Add, vec![]).is_err());
        assert!(run(Action::Here, vec!["-bad.zip".into()]).is_err());
        let folder = std::env::current_dir().unwrap();
        assert!(run(Action::Test, vec![folder.display().to_string()]).is_err());
    }

    #[test]
    #[ignore = "requires installed 7-Zip GUI"]
    fn round_trip_mixed_selection() {
        use std::fs;
        let root = std::env::current_dir()
            .unwrap()
            .join(format!("target/menu smoke {}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let dir = root.join("folder.zip");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("inside.txt"), "nested").unwrap();
        let file = root.join("one & two.txt");
        fs::write(&file, "plain").unwrap();
        for action in [Action::Zip, Action::SevenZip, Action::Zip] {
            run(
                action,
                vec![file.display().to_string(), dir.display().to_string()],
            )
            .unwrap();
        }
        let base = root.file_name().unwrap().to_string_lossy();
        assert!(root.join(format!("{base} (2).zip")).is_file());
        let archives =
            ["zip", "7z"].map(|ext| root.join(format!("{base}.{ext}")).display().to_string());
        run(Action::Folder, archives.into()).unwrap();
        for suffix in ["", " (2)"] {
            let out = root.join(format!("{base}{suffix}"));
            assert_eq!(
                fs::read_to_string(out.join("one & two.txt")).unwrap(),
                "plain"
            );
            assert_eq!(
                fs::read_to_string(out.join("folder.zip/inside.txt")).unwrap(),
                "nested"
            );
        }
    }
}
