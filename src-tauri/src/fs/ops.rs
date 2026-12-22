//! Copy and move go through `IFileOperation`, so Windows asks about name
//! conflicts and records the operation for undo. Progress is drawn in the app.

use serde::Serialize;

use super::list::{normalize_path, parent_of};
use crate::storage::walk;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Transfer {
    Copy,
    Move,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovedPair {
    pub from: String,
    pub to: String,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    /// Paths that exist after the operation, for selecting them in the pane.
    pub created: Vec<String>,
    /// True when the user cancelled part of the operation.
    pub aborted: bool,
    /// Exact source -> destination pairs for moves (used for accurate Undo).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub moved_pairs: Vec<MovedPair>,
}

fn name_of(path: &str) -> &str {
    path.trim_end_matches('\\')
        .rsplit('\\')
        .next()
        .unwrap_or(path)
}

fn same_path(left: &str, right: &str) -> bool {
    normalize_path(left).eq_ignore_ascii_case(&normalize_path(right))
}

/// Characters Windows does not allow in a file or folder name.
pub fn check_name(name: &str) -> Result<String, String> {
    let name = name.trim().trim_end_matches('.').to_string();
    if name.is_empty() {
        return Err("A name can't be empty.".into());
    }
    if let Some(bad) = name.chars().find(|c| {
        matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (*c as u32) < 32
    }) {
        return Err(format!("A name can't contain {bad:?}."));
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"];
    let numbered = ["COM", "LPT"];
    if reserved.contains(&stem.as_str())
        || (stem.len() == 4
            && numbered.contains(&&stem[..3])
            && stem.as_bytes()[3].is_ascii_digit())
    {
        return Err(format!("{name} is reserved by Windows."));
    }
    Ok(name)
}

/// The file stem and its extension. A leading dot, as in `.gitignore`, is part of the stem.
fn split_stem(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(index) if index > 0 => (&name[..index], &name[index..]),
        _ => (name, ""),
    }
}

fn path_taken(path: &str, reserved: &[String]) -> bool {
    reserved.iter().any(|item| item.eq_ignore_ascii_case(path)) || walk::stat(path).is_some()
}

/// Picks `name`, then `name (2)`, `name (3)` and so on until one is free.
pub fn free_name(folder: &str, name: &str) -> String {
    let candidate = walk::join(folder, name);
    if walk::stat(&candidate).is_none() {
        return candidate;
    }
    let (stem, extension) = split_stem(name);
    (2..)
        .map(|n| walk::join(folder, &format!("{stem} ({n}){extension}")))
        .find(|path| walk::stat(path).is_none())
        .unwrap_or(candidate)
}

/// Windows same-folder copy: `Report - Copy.txt`, then `Report - Copy (2).txt`.
///
/// `reserved` holds paths this batch already claimed but has not created yet.
pub fn copy_name(folder: &str, name: &str, reserved: &[String]) -> String {
    let (stem, extension) = split_stem(name);
    let candidate = |index: u32| {
        let suffix = if index <= 1 {
            " - Copy".to_string()
        } else {
            format!(" - Copy ({index})")
        };
        walk::join(folder, &format!("{stem}{suffix}{extension}"))
    };
    let first = candidate(1);
    if !path_taken(&first, reserved) {
        return first;
    }
    (2..)
        .map(candidate)
        .find(|path| !path_taken(path, reserved))
        .unwrap_or(first)
}

/// Destination of one queued item. With `rename_on_collision`, a taken name gets ` - Copy`.
pub(crate) fn destination_for(
    dest: &str,
    name: &str,
    rename_on_collision: bool,
    reserved: &[String],
) -> String {
    let direct = walk::join(dest, name);
    if rename_on_collision && path_taken(&direct, reserved) {
        copy_name(dest, name, reserved)
    } else {
        direct
    }
}

pub fn rename(path: &str, new_name: &str) -> Result<String, String> {
    let path = normalize_path(path);
    let name = check_name(new_name)?;
    let folder = parent_of(&path).ok_or("A drive can't be renamed here.")?;
    let target = walk::join(&folder, &name);
    if target == path {
        return Ok(target);
    }
    // A change of case only is allowed even though Windows sees the same file.
    if !target.eq_ignore_ascii_case(&path) && walk::stat(&target).is_some() {
        return Err(format!("{name} already exists in this folder."));
    }
    std::fs::rename(walk::long_path(&path), walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

pub fn create_folder(parent: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    std::fs::create_dir(walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

pub fn create_file(parent: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

/// Writes UTF-8 text into a new file. An existing name gets ` (2)`, ` (3)`, and so on.
pub fn write_text(parent: &str, name: &str, text: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    std::fs::write(walk::long_path(&target), text.as_bytes())
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

pub fn save_text(path: &str, text: &str, encoding: super::preview::TextEncoding, original: Option<&str>) -> Result<u64, String> {
    use std::{fs, io::Write, sync::atomic::{AtomicU64, Ordering}};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let target = std::path::PathBuf::from(walk::long_path(&normalize_path(path)));
    let temp = target.with_file_name(format!(".ce-edit-{}-{}.tmp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    let describe = |e| crate::storage::remove::describe(&e);
    let bytes = encoding.encode(text);
    let mut file = fs::File::create_new(&temp).map_err(describe)?;
    let result = (|| {
        file.write_all(&bytes).and_then(|_| file.sync_all()).map_err(describe)?;
        drop(file);
        if let Some(before) = original {
            let expected = encoding.encode(before);
            let conflict = "File changed or disappeared on disk. Use Save As to keep your edits.";
            if fs::metadata(&target).map_err(|_| conflict)?.len() != expected.len() as u64
                || fs::read(&target).map_err(describe)? != expected {
                return Err(conflict.to_owned());
            }
        }
        if let Ok(meta) = fs::symlink_metadata(&target) {
            if !meta.is_file() || meta.permissions().readonly() {
                return Err("Cannot replace this file. Use Save As.".to_owned());
            }
        }
        fs::rename(&temp, &target).map_err(describe)?;
        Ok(bytes.len() as u64)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

/// Copies one file into `parent` under `name`. An existing name gets ` (2)`, ` (3)`, and so on.
pub fn copy_as(source: &str, parent: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let source = normalize_path(source);
    let meta = std::fs::metadata(walk::long_path(&source))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    if meta.is_dir() {
        return Err("Pick a file to use as a template.".into());
    }
    let target = free_name(&normalize_path(parent), &name);
    std::fs::copy(walk::long_path(&source), walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

#[cfg(windows)]
fn http_url(url: &str) -> Result<&str, String> {
    let url = url.trim();
    if url.starts_with("https://") || url.starts_with("http://") {
        Ok(url)
    } else {
        Err("Only http and https addresses can be saved.".into())
    }
}

#[cfg(windows)]
fn ps_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

#[cfg(windows)]
fn process_message(output: &std::process::Output, fallback: &str) -> String {
    let err = String::from_utf8_lossy(&output.stderr);
    let out = String::from_utf8_lossy(&output.stdout);
    let line = err
        .lines()
        .chain(out.lines())
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('+'))
        .last();
    match line {
        Some(line) if line.len() <= 240 => line.to_string(),
        Some(line) => {
            let mut end = 240;
            while !line.is_char_boundary(end) {
                end -= 1;
            }
            format!("{}…", &line[..end])
        }
        None => fallback.to_string(),
    }
}

/// Downloads an http(s) address into `name` in `parent`.
#[cfg(windows)]
pub fn download_url(parent: &str, name: &str, url: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let url = http_url(url)?;
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    let script = format!(
        "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri {url} -OutFile {path} -UseBasicParsing",
        url = ps_quote(url),
        path = ps_quote(&target),
    );
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("Couldn't start the download. {error}"))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(walk::long_path(&target));
        return Err(process_message(&output, "The download failed."));
    }
    Ok(target)
}

#[cfg(windows)]
fn find_extractor() -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    for name in ["yt-dlp", "youtube-dl"] {
        let Ok(output) = std::process::Command::new("where.exe")
            .arg(name)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        else {
            continue;
        };
        if !output.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        if let Some(path) = text.lines().map(str::trim).find(|line| !line.is_empty()) {
            return Some(path.to_string());
        }
    }
    None
}

#[cfg(windows)]
fn saved_media_path(folder: &str, stdout: &str, stderr: &str) -> Option<String> {
    let mut found = None;
    for line in stdout.lines().chain(stderr.lines()) {
        let line = line.trim();
        if let Some(rest) = line.split("Destination:").nth(1) {
            found = Some(rest.trim().trim_matches('"').to_string());
        }
        if let Some(rest) = line.split("Merging formats into").nth(1) {
            found = Some(
                rest.trim()
                    .trim_matches('"')
                    .trim_end_matches('.')
                    .to_string(),
            );
        }
    }
    let name = found?;
    if name.is_empty() {
        return None;
    }
    if name.contains('\\') || name.contains('/') {
        Some(name)
    } else {
        Some(walk::join(folder, &name))
    }
}

/// Saves the video or audio from a page with yt-dlp. The file name comes from the title.
#[cfg(windows)]
pub fn extract_media(parent: &str, url: &str, audio: bool) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let url = http_url(url)?;
    let tool = find_extractor()
        .ok_or_else(|| "Install yt-dlp to extract video or audio from a page.".to_string())?;
    let folder = normalize_path(parent);
    let mut command = std::process::Command::new(&tool);
    command
        .current_dir(&folder)
        .creation_flags(CREATE_NO_WINDOW)
        .arg("--no-playlist")
        .arg("--windows-filenames")
        .arg("-o")
        .arg("%(title).80B.%(ext)s");
    if audio {
        command.arg("-x").arg("--audio-format").arg("mp3");
    }
    command.arg(url);
    let output = command
        .output()
        .map_err(|error| format!("Couldn't start yt-dlp. {error}"))?;
    if !output.status.success() {
        let fallback = if audio {
            "Couldn't extract the audio."
        } else {
            "Couldn't extract the video."
        };
        return Err(process_message(&output, fallback));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    Ok(saved_media_path(&folder, &stdout, &stderr).unwrap_or_default())
}

#[cfg(not(windows))]
pub fn download_url(_parent: &str, _name: &str, _url: &str) -> Result<String, String> {
    Err("Downloads only work on Windows.".into())
}

#[cfg(not(windows))]
pub fn extract_media(_parent: &str, _url: &str, _audio: bool) -> Result<String, String> {
    Err("Extracting media only works on Windows.".into())
}

/// Read the filesystem target without executing the shortcut or its arguments.
#[cfg(windows)]
pub fn shortcut_target(path: &str) -> Result<super::list::FsEntry, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if !path.to_ascii_lowercase().ends_with(".lnk") || !std::path::Path::new(path).is_file() {
        return Err("Select an existing Windows shortcut.".into());
    }
    let script = r#"
        $ErrorActionPreference = 'Stop'
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:CE_SHORTCUT_PATH)
        [Console]::Write($link.TargetPath)
    "#;
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("CE_SHORTCUT_PATH", path)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("Couldn't read the shortcut. {error}"))?;
    let target = String::from_utf8_lossy(&output.stdout);
    if !output.status.success() || !std::path::Path::new(target.as_ref()).is_absolute() {
        return Err("The shortcut has no readable filesystem target.".into());
    }
    super::list::stat(&target)
}

#[cfg(not(windows))]
pub fn shortcut_target(_path: &str) -> Result<super::list::FsEntry, String> {
    Err("Shortcuts only work on Windows.".into())
}

/// Creates a `.lnk` shortcut in `parent` that points at `target`.
#[cfg(windows)]
pub fn create_shortcut(parent: &str, name: &str, target: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let mut name = check_name(name)?;
    if !name.to_ascii_lowercase().ends_with(".lnk") {
        name = format!("{name}.lnk");
    }
    let target = normalize_path(target);
    if walk::stat(&target).is_none() {
        return Err("The shortcut target doesn't exist.".into());
    }
    let dest = free_name(&normalize_path(parent), &name);
    let script = format!(
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut({dest}); $s.TargetPath = {target}; $s.Save()",
        dest = ps_quote(&dest),
        target = ps_quote(&target),
    );
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("Couldn't create the shortcut. {error}"))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(walk::long_path(&dest));
        return Err(process_message(&output, "Couldn't create the shortcut."));
    }
    Ok(dest)
}

#[cfg(not(windows))]
pub fn create_shortcut(_parent: &str, _name: &str, _target: &str) -> Result<String, String> {
    Err("Shortcuts only work on Windows.".into())
}

/// Rejects moving a folder into itself and moving items onto their own folder.
pub(crate) fn plan(sources: &[String], dest: &str, kind: Transfer) -> Result<Vec<String>, String> {
    let dest = normalize_path(dest);
    let mut wanted = Vec::new();
    for source in sources {
        let source = normalize_path(source);
        let lower_source = source.to_ascii_lowercase();
        let lower_dest = dest.to_ascii_lowercase();
        if lower_dest == lower_source || lower_dest.starts_with(&format!("{lower_source}\\")) {
            return Err(format!("{} can't go inside itself.", name_of(&source)));
        }
        let same_folder = parent_of(&source).is_some_and(|parent| same_path(&parent, &dest));
        if kind == Transfer::Move && same_folder {
            continue;
        }
        wanted.push(source);
    }
    Ok(wanted)
}

#[cfg(windows)]
pub fn transfer(
    app: &tauri::AppHandle,
    sources: &[String],
    dest: &str,
    kind: Transfer,
    owner: Option<isize>,
) -> Result<OpResult, String> {
    let sources = plan(sources, dest, kind)?;
    let dest = normalize_path(dest);
    if sources.is_empty() {
        return Ok(OpResult::default());
    }
    // Copying into the folder an item already lives in makes "name - Copy".
    let rename_on_collision = sources
        .iter()
        .any(|source| parent_of(source).is_some_and(|parent| same_path(&parent, &dest)));
    super::progress::perform(
        app,
        &sources,
        &dest,
        kind == Transfer::Copy,
        rename_on_collision,
        owner,
    )
}

#[cfg(not(windows))]
pub fn transfer(
    _app: &tauri::AppHandle,
    _sources: &[String],
    _dest: &str,
    _kind: Transfer,
    _owner: Option<isize>,
) -> Result<OpResult, String> {
    Err("ce-file-explorer only works on Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::{Transfer, check_name, copy_name, plan};

    #[test]
    fn editor_saves_exact_path_and_rejects_stale_content() {
        use crate::fs::preview::TextEncoding::Utf16Be;
        let dir = std::env::temp_dir().join(format!("ce-edit-test-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("test.txt");
        let name = path.to_str().unwrap();
        super::save_text(name, "old", Utf16Be, None).unwrap();
        super::save_text(name, "new\r\n", Utf16Be, Some("old")).unwrap();
        assert!(super::save_text(name, "bad", Utf16Be, Some("old")).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), Utf16Be.encode("new\r\n"));
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn names_follow_windows_rules() {
        assert_eq!(check_name("  notes.txt ").unwrap(), "notes.txt");
        assert_eq!(check_name("trailing.").unwrap(), "trailing");
        assert!(check_name("a/b").is_err());
        assert!(check_name("what?").is_err());
        assert!(check_name("CON").is_err());
        assert!(check_name("com1.txt").is_err());
        assert!(check_name("COMPUTER").is_ok());
        assert!(check_name("   ").is_err());
    }

    #[test]
    fn folders_cannot_move_into_themselves() {
        let sources = vec![r"C:\Work".to_string()];
        assert!(plan(&sources, r"C:\Work\inner", Transfer::Move).is_err());
        assert!(plan(&sources, r"C:\Work", Transfer::Copy).is_err());
        assert_eq!(
            plan(&sources, r"C:\Other", Transfer::Move).unwrap(),
            vec![r"C:\Work".to_string()]
        );
    }

    #[test]
    fn moving_onto_the_same_folder_does_nothing() {
        let sources = vec![r"C:\Work\a.txt".to_string()];
        assert!(
            plan(&sources, r"c:\work", Transfer::Move)
                .unwrap()
                .is_empty()
        );
        assert_eq!(plan(&sources, r"C:\Work", Transfer::Copy).unwrap().len(), 1);
    }

    #[test]
    fn same_folder_names_use_copy_suffix() {
        let root = std::env::temp_dir().join(format!("ce-copy-name-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let folder = root.to_string_lossy().into_owned();
        std::fs::write(root.join("note.txt"), b"a").unwrap();
        std::fs::create_dir(root.join("Photos")).unwrap();

        let first = copy_name(&folder, "note.txt", &[]);
        assert!(first.ends_with(r"note - Copy.txt"), "{first}");
        std::fs::write(&first, b"b").unwrap();
        let second = copy_name(&folder, "note.txt", &[]);
        assert!(second.ends_with(r"note - Copy (2).txt"), "{second}");

        let pending = copy_name(&folder, "other.txt", &[]);
        let held_back = copy_name(&folder, "other.txt", &[pending]);
        assert!(held_back.ends_with(r"other - Copy (2).txt"), "{held_back}");

        let folder_copy = copy_name(&folder, "Photos", &[]);
        assert!(folder_copy.ends_with(r"Photos - Copy"), "{folder_copy}");
        let dotted = copy_name(&folder, ".gitignore", &[]);
        assert!(dotted.ends_with(r".gitignore - Copy"), "{dotted}");

        let _ = std::fs::remove_dir_all(&root);
    }
}
